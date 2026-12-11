// Supabase 데이터 접근. 권한 검사는 DB의 RLS 정책이 하고, 여기는 호출만 모아 둔다.
import type { Session } from "@supabase/supabase-js";
import rules from "../../../rules/ts-1jong.json";
import { supabase } from "../supabase";
import type { ChecklistResult } from "../ui/Checklist";
import { missionSummary, type CourseSummary } from "../replay/courseScore";
import type {
  Comparison,
  DamageEvent,
  ExamScore,
  FlightSummary,
  LogMeta,
  PreflightScore,
  WindSetting,
} from "../sim/protocol";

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
        /** 과정 비행이면 과정 id와 임무 장치 기록 파일(리플레이용) */
        scenario?: string;
        mission_path?: string;
        /** 과정 비행의 그 과정 기준 채점 요약(정찰 경로점·식별, 수색 발견, FPV 랩, 방제 살포) */
        course?: CourseSummary | null;
      })
    | null;
  /** 교수가 확정한 점수(모의 평가). 확정 전이면 null */
  final_score: FinalScore | null;
  finalized_at?: string | null;
  /** 서버가 원본 로그로 다시 채점한 결과(0009, 공식 채점 함수가 씀). 아직 안 됐으면 null */
  server_score?: ServerScore | null;
  profiles?: { display_name: string } | null;
}

/** 교수의 모의 평가 점수 확정(flights.final_score) */
export interface FinalScore {
  pass: boolean;
  /** 확정할 때 본 자동 채점(서버 채점이 있으면 그것) */
  hover_pass: number;
  hover_total: number;
  source: "server" | "browser";
  comment: string;
  /** 확정한 교수 이름(누가·언제는 DB가 finalized_by·finalized_at에 따로 적는다) */
  by: string;
}

/**
 * 모의 평가 점수를 확정하거나(score), 확정을 취소한다(null). 담당 반 학생 기록만 바뀐다(DB 정책).
 * 확정한 사람·시각은 DB 트리거(0010)가 적는다.
 */
export async function finalizeFlight(id: string, score: FinalScore | null): Promise<void> {
  const rows = check(await db().from("flights").update({ final_score: score }).eq("id", id).select("id")) as {
    id: string;
  }[];
  if (rows.length === 0) throw new Error("확정하지 못했습니다(담당 반 학생의 기록만 확정할 수 있습니다)");
}

/** supabase/functions/score/rescore.ts 의 ServerScore(화면에 쓰는 칸만) */
export interface ServerScore {
  exam: {
    hover_pass: number;
    hover_total: number;
    hesitations: number;
    stops: number;
    heading_faults: number;
    mode_faults: number;
  };
  mismatches: { field: string; client: number | null; server: number }[];
  auto_pass: boolean;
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

/**
 * 로그인 상태를 지켜본다. `onSignedIn`: 방금 로그인했을 때(Google에서 돌아옴), `onError`: 세션을 읽다가 난 오류
 */
export function onSession(
  cb: (s: Session | null) => void,
  onSignedIn?: (s: Session) => void,
  onError?: (message: string) => void,
): () => void {
  if (!supabase) {
    cb(null);
    return () => {};
  }
  supabase.auth
    .getSession()
    .then(({ data, error }) => {
      if (error) onError?.(error.message);
      cb(data.session);
    })
    .catch((e: unknown) => onError?.(e instanceof Error ? e.message : String(e)));
  // 로그인하고 돌아온 주소에서 세션을 만들다 실패하면 supabase-js는 조용히 넘어간다. 그 오류를 꺼내 보여 준다
  supabase.auth
    .initialize()
    .then(({ error }) => {
      if (error) onError?.(error.message);
    })
    .catch((e: unknown) => onError?.(e instanceof Error ? e.message : String(e)));
  const { data } = supabase.auth.onAuthStateChange((event, s) => {
    cb(s);
    if (event === "SIGNED_IN" && s) onSignedIn?.(s);
  });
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
  /** 과정 비행(방제·산림·FPV·수색·정찰)이면 임무 장치 기록(리플레이용) */
  mission?: import("../replay/mission").MissionLog;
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
  // 과정 비행: 임무 장치 기록을 비행 로그 옆에(서버 채점용 비행 로그 형식은 그대로)
  let missionPath: string | undefined;
  if (f.mission) {
    missionPath = `${userId}/${id}.mission.json.gz`;
    const mbody = await gzip(new TextEncoder().encode(JSON.stringify(f.mission)));
    const mu = await db().storage.from("flight-logs").upload(missionPath, mbody, { contentType: "application/gzip" });
    if (mu.error) throw new Error(`임무 기록 업로드 실패: ${mu.error.message}`);
  }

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
          scenario: f.mission?.scenario,
          mission_path: missionPath,
          course: missionSummary(f.mission),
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
  /** 이륙 후 조종면 점검(참고): 축 이름과 양쪽으로 움직여 봤는지 */
  stick_checks?: { name: string; done: boolean }[];
  hovers: { segment: number; label: string; longest_hold_s: number; pass: boolean; faults: string[] }[];
  moves: { segment: number; label: string; faults: string[] }[];
  preflight?: PreflightScore;
  postflight?: PreflightScore;
  /** 이 비행의 코스 방향(없으면 기본: 삼각 B부터·원주 시계·비상 우) */
  variant?: import("../sim/variant").ExamVariant;
}

function examSummary(e: ExamScore): ExamSummary {
  return {
    hover_pass: e.hover_pass,
    hover_total: e.hover_total,
    hesitations: e.hesitations,
    stops: e.stops,
    heading_faults: e.heading_faults,
    mode_faults: e.mode_faults ?? 0,
    ...(e.stick_checks?.length ? { stick_checks: e.stick_checks.map((c) => ({ name: c.name, done: c.done })) } : {}),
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
    preflight: e.preflight,
    postflight: e.postflight,
    variant: e.variant,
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

/**
 * 비행 기록 삭제: 표의 행을 먼저 지우고(권한은 DB 정책이 확인), 지워졌으면 원본 로그 파일도 지운다.
 * 돌려주는 문구는 화면 안내용이다.
 */
/** 과정 비행의 임무 장치 기록(리플레이용) */
export async function downloadMission(path: string): Promise<import("../replay/mission").MissionLog> {
  const r = await db().storage.from("flight-logs").download(path);
  if (r.error || !r.data) throw new Error(`임무 기록을 받지 못했습니다: ${r.error?.message ?? ""}`);
  const stream = r.data.stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

export async function deleteFlight(f: Pick<FlightRow, "id" | "log_path" | "auto_score">): Promise<string> {
  const rows = check(await db().from("flights").delete().eq("id", f.id).select("id")) as { id: string }[];
  if (rows.length === 0)
    throw new Error("이 기록은 지울 수 없습니다(교수님이 점수를 확정한 기록이거나 지울 권한이 없습니다)");
  if (f.log_path) {
    const files = [f.log_path, ...(f.auto_score?.mission_path ? [f.auto_score.mission_path] : [])];
    const r = await db().storage.from("flight-logs").remove(files);
    if (r.error) return `기록은 지웠지만 로그 파일은 남았습니다: ${r.error.message}`;
  }
  return "기록을 지웠습니다";
}

const FLIGHT_COLS = "id, user_id, kind, started_at, duration_s, log_path, auto_score, final_score, finalized_at";

type Res = { data: unknown; error: { message: string; code?: string } | null };
/** server_score 칸(0009)이 아직 없는 DB면 그 칸 없이 다시 읽는다 */
const noServerCol = (r: Res) => !!r.error && (r.error.code === "42703" || /server_score/.test(r.error.message));

export async function myFlights(userId: string, limit = 20): Promise<FlightRow[]> {
  const q = (cols: string) =>
    db().from("flights").select(cols).eq("user_id", userId).order("started_at", { ascending: false }).limit(limit);
  let r: Res = await q(`${FLIGHT_COLS}, server_score`);
  if (noServerCol(r)) r = await q(FLIGHT_COLS);
  return check(r) as FlightRow[];
}

export async function classFlights(classId: string, limit = 50): Promise<FlightRow[]> {
  const q = (cols: string) =>
    db()
      .from("flights")
      .select(`${cols}, profiles(display_name)`)
      .eq("class_id", classId)
      .order("started_at", { ascending: false })
      .limit(limit);
  let r: Res = await q(`${FLIGHT_COLS}, server_score`);
  if (noServerCol(r)) r = await q(FLIGHT_COLS);
  return check(r) as FlightRow[];
}

/**
 * 공식 채점 함수(supabase/functions/score)에 다시 채점을 맡긴다. 함수가 아직 배포되지 않았거나
 * 실패하면 null(저장은 이미 끝났으므로 조용히 넘어간다).
 */
export async function requestServerScore(flightId: string): Promise<ServerScore | null> {
  try {
    const r = await db().functions.invoke("score", { body: { flight_id: flightId } });
    if (r.error || !r.data || typeof r.data !== "object" || !("exam" in r.data)) return null;
    return r.data as ServerScore;
  } catch {
    return null;
  }
}

// ── 관리자: 회원 관리 ─────────────────────────────────
// 모두 DB 함수(0004_member_admin.sql)가 호출한 사람이 관리자인지 확인한다.

export interface AdminMember {
  id: string;
  email: string | null;
  display_name: string;
  student_no: string | null;
  role: Role;
  created_at: string;
  last_sign_in_at: string | null;
  /** 소속 반 이름(쉼표로 구분, 승인 대기·거절은 괄호로 표시) */
  classes: string | null;
}
/** 아직 로그인하지 않은, 미리 등록한 회원 */
export interface Invite {
  email: string;
  display_name: string | null;
  student_no: string | null;
  role: Role;
  class_id: string | null;
  created_at: string;
  classes: { name: string } | null;
}
export interface MemberInput {
  email: string;
  display_name: string;
  student_no: string;
  role: Role;
  class_id: string | null;
}

export async function adminListMembers(): Promise<AdminMember[]> {
  return check(await db().rpc("admin_list_members")) as AdminMember[];
}

export async function adminUpdateMember(
  userId: string,
  patch: { display_name: string; student_no: string; role: Role },
) {
  check(
    await db().rpc("admin_update_member", {
      p_user: userId,
      p_display_name: patch.display_name,
      p_student_no: patch.student_no,
      p_role: patch.role,
    }),
  );
}

export async function adminDeleteMember(userId: string) {
  check(await db().rpc("admin_delete_member", { p_user: userId }));
}

/** 이미 가입한 이메일이면 그 회원을 고치고("updated"), 아니면 미리 등록한다("invited") */
export async function adminAddMember(m: MemberInput): Promise<"updated" | "invited"> {
  return check(
    await db().rpc("admin_add_member", {
      p_email: m.email,
      p_display_name: m.display_name,
      p_student_no: m.student_no,
      p_role: m.role,
      p_class: m.class_id,
    }),
  ) as "updated" | "invited";
}

export async function listInvites(): Promise<Invite[]> {
  return check(
    await db()
      .from("member_invites")
      .select("email, display_name, student_no, role, class_id, created_at, classes(name)")
      .order("created_at", { ascending: false }),
  ) as unknown as Invite[];
}

export async function cancelInvite(email: string) {
  check(await db().from("member_invites").delete().eq("email", email));
}

/** 모든 반(관리자는 RLS로 전부 볼 수 있다) */
export async function allClasses(): Promise<{ id: string; name: string }[]> {
  return check(await db().from("classes").select("id, name").order("name")) as { id: string; name: string }[];
}
