// Supabase 데이터 접근. 권한 검사는 DB의 RLS 정책이 하고, 여기는 호출만 모아 둔다.
import type { Session } from "@supabase/supabase-js";
import rules from "../../../rules/ts-1jong.json";
import { supabase } from "../supabase";
import type { ChecklistResult } from "../ui/Checklist";
import type { Comparison, DamageEvent, ExamScore, FlightSummary, LogMeta, WindSetting } from "../sim/protocol";

export type Role = "student" | "professor" | "admin";
export type MemberStatus = "pending" | "approved" | "rejected";

export interface Profile {
  id: string;
  display_name: string;
  student_no: string | null;
  role: Role;
}
export interface Membership {
  class_id: string;
  status: MemberStatus;
  classes: { name: string } | null;
}
export interface ClassRow {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
}
export interface MemberRow {
  class_id: string;
  user_id: string;
  status: MemberStatus;
  requested_at: string;
  profiles: { display_name: string; student_no: string | null } | null;
}
export interface FlightRow {
  id: string;
  user_id: string;
  kind: "practice" | "mock_exam";
  started_at: string;
  duration_s: number;
  log_path: string | null;
  auto_score:
    | (FlightSummary & {
        sample_hz?: number;
        fields?: string[];
        wind?: WindSetting;
        demo?: boolean;
        exam?: ExamSummary;
        damage?: DamageEvent[];
        crashed?: boolean;
      })
    | null;
  final_score: unknown;
  profiles?: { display_name: string } | null;
}

function db() {
  if (!supabase) throw new Error("Supabase 설정이 없습니다(오프라인 모드)");
  return supabase;
}

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

// ── 인증 ───────────────────────────────────────────

export function onSession(cb: (s: Session | null) => void): () => void {
  if (!supabase) {
    cb(null);
    return () => {};
  }
  supabase.auth.getSession().then(({ data }) => cb(data.session));
  const { data } = supabase.auth.onAuthStateChange((_e, s) => cb(s));
  return () => data.subscription.unsubscribe();
}

/** Google 로그인(D12). 돌아올 주소는 지금 페이지(GitHub Pages 하위 경로 포함). */
export async function signInWithGoogle() {
  const redirectTo = window.location.origin + import.meta.env.BASE_URL;
  const { error } = await db().auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
  if (error) throw new Error(error.message);
}

export async function signOut() {
  await db().auth.signOut();
}

export async function getProfile(userId: string): Promise<Profile | null> {
  return check(await db().from("profiles").select("id, display_name, student_no, role").eq("id", userId).maybeSingle());
}

export async function updateMyProfile(userId: string, patch: { display_name: string; student_no: string | null }) {
  check(await db().from("profiles").update(patch).eq("id", userId));
}

// ── 학생: 반 참가 ─────────────────────────────────────

export async function myMemberships(userId: string): Promise<Membership[]> {
  return check(
    await db().from("class_members").select("class_id, status, classes(name)").eq("user_id", userId),
  ) as unknown as Membership[];
}

export async function joinClass(code: string): Promise<{ class_name: string; status: MemberStatus }> {
  const rows = check(await db().rpc("join_class", { p_code: code })) as { class_name: string; status: MemberStatus }[];
  return rows[0];
}

// ── 교수: 반 관리 ─────────────────────────────────────

export async function myClasses(userId: string): Promise<ClassRow[]> {
  return check(
    await db()
      .from("classes")
      .select("id, name, invite_code, created_at")
      .eq("professor_id", userId)
      .order("created_at"),
  ) as ClassRow[];
}

export async function createClass(userId: string, name: string): Promise<ClassRow> {
  return check(
    await db()
      .from("classes")
      .insert({ name, professor_id: userId })
      .select("id, name, invite_code, created_at")
      .single(),
  ) as ClassRow;
}

export async function classMembers(classId: string): Promise<MemberRow[]> {
  return check(
    await db()
      .from("class_members")
      .select("class_id, user_id, status, requested_at, profiles(display_name, student_no)")
      .eq("class_id", classId)
      .order("requested_at"),
  ) as unknown as MemberRow[];
}

export async function decideMember(classId: string, userId: string, status: "approved" | "rejected") {
  check(
    await db()
      .from("class_members")
      .update({ status, decided_at: new Date().toISOString() })
      .eq("class_id", classId)
      .eq("user_id", userId),
  );
}

// ── 비행 기록 ────────────────────────────────────────

export interface RecordedFlight {
  data: Float32Array;
  summary: FlightSummary;
  meta: LogMeta;
  startedAt: Date;
  comparison: Comparison;
  perSample: Float32Array;
  exam: ExamScore;
  wind: WindSetting;
  /** 데모 비행을 기록한 것인지 */
  demo: boolean;
  /** 연습 비행인지 모의 평가인지 */
  kind: "practice" | "mock_exam";
  /** 기록 시작 시점의 기체 점검표 */
  checklist: ChecklistResult;
  /** 기록 중에 일어난 충돌·파손 사건 */
  damage: DamageEvent[];
}

/** gzip 압축. ArrayBuffer로 돌려줘야 업로드가 multipart가 아닌 원본 그대로 전송된다. */
async function gzip(bytes: Uint8Array): Promise<ArrayBuffer> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

/**
 * 비행 기록 저장: 원본 로그를 Storage에 올린 뒤 flights 행을 만든다.
 * 학생은 flights 행을 고칠 수 없으므로 id와 경로를 먼저 정하고 한 번에 넣는다.
 */
export async function saveFlight(userId: string, classId: string | null, f: RecordedFlight): Promise<string> {
  const id = crypto.randomUUID();
  const path = `${userId}/${id}.f32.gz`;
  const body = await gzip(new Uint8Array(f.data.buffer, f.data.byteOffset, f.data.byteLength));
  const up = await db().storage.from("flight-logs").upload(path, body, { contentType: "application/gzip" });
  if (up.error) throw new Error(`로그 업로드 실패: ${up.error.message}`);

  check(
    await db()
      .from("flights")
      .insert({
        id,
        user_id: userId,
        class_id: classId,
        kind: f.kind,
        rules_id: rules.id,
        rules_version: rules.version,
        airframe: f.meta.airframe,
        started_at: f.startedAt.toISOString(),
        duration_s: f.summary.duration_s,
        log_path: path,
        auto_score: {
          ...f.summary,
          sample_hz: f.meta.sampleHz,
          fields: f.meta.fields,
          wind: f.wind,
          demo: f.demo,
          comparison: f.comparison,
          exam: examSummary(f.exam),
          checklist: f.checklist,
          damage: f.damage,
          crashed: f.damage.some((e) => e.kind === "crash"),
        },
      }),
  );
  return id;
}

/** DB에 남길 채점 요약(타임라인용 사건 목록은 다시 분석하면 나오므로 개수만) */
export interface ExamSummary {
  hover_pass: number;
  hover_total: number;
  hesitations: number;
  stops: number;
  heading_faults: number;
  mode_faults: number;
  hovers: { segment: number; label: string; longest_hold_s: number; pass: boolean; faults: string[] }[];
  moves: { segment: number; label: string; faults: string[] }[];
}

function examSummary(e: ExamScore): ExamSummary {
  return {
    hover_pass: e.hover_pass,
    hover_total: e.hover_total,
    hesitations: e.hesitations,
    stops: e.stops,
    heading_faults: e.heading_faults,
    mode_faults: e.mode_faults ?? 0,
    hovers: e.hovers.map((h) => ({
      segment: h.segment,
      label: h.label,
      longest_hold_s: Math.round(h.longest_hold_s * 10) / 10,
      pass: h.pass,
      faults: h.faults,
    })),
    moves: e.moves
      .filter((m) => m.faults.length > 0)
      .map((m) => ({ segment: m.segment, label: m.label, faults: m.faults })),
  };
}

/** 저장된 원본 로그를 내려받아 압축을 푼다(본인 기록, 교수는 반 학생 기록) */
export async function downloadFlightLog(path: string): Promise<Float32Array> {
  const r = await db().storage.from("flight-logs").download(path);
  if (r.error || !r.data) throw new Error(`로그를 받지 못했습니다: ${r.error?.message ?? ""}`);
  const stream = r.data.stream().pipeThrough(new DecompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  return new Float32Array(buf);
}

export async function myFlights(userId: string, limit = 20): Promise<FlightRow[]> {
  return check(
    await db()
      .from("flights")
      .select("id, user_id, kind, started_at, duration_s, log_path, auto_score, final_score")
      .eq("user_id", userId)
      .order("started_at", { ascending: false })
      .limit(limit),
  ) as FlightRow[];
}

export async function classFlights(classId: string, limit = 50): Promise<FlightRow[]> {
  return check(
    await db()
      .from("flights")
      .select("id, user_id, kind, started_at, duration_s, log_path, auto_score, final_score, profiles(display_name)")
      .eq("class_id", classId)
      .order("started_at", { ascending: false })
      .limit(limit),
  ) as unknown as FlightRow[];
}
