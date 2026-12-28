// 왼쪽 패널: 계정(로그인·반 참가), 내 비행 기록, 반 관리(교수), 회원 관리(관리자).
import { SCENARIOS } from "../scenario/scenarios";
import { Fragment, useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  classFlights,
  classMembers,
  createClass,
  decideMember,
  deleteFlight,
  finalizeFlight,
  getProfile,
  joinClass,
  myClasses,
  myFlights,
  myMemberships,
  onSession,
  signInWithGoogle,
  signOut,
  updateMyProfile,
  type ClassRow,
  type FinalScore,
  type FlightRow,
  type MemberRow,
  type Membership,
  type Profile,
} from "../data/api";
import { authRedirectError, configError, explainAuthError, supabase } from "../supabase";
import { ClassOverview } from "./ClassOverview";
import { classProgress } from "../data/progress";
import { classBuildAssessments, type BuildSummary } from "../data/assessments";
import { autoPassed } from "./classStats";
import { MembersTab, ROLE_LABEL } from "./MembersAdmin";
import { useAsync } from "./useAsync";

type Tab = "account" | "flights" | "classes" | "members";

export interface Account {
  session: Session | null;
  profile: Profile | null;
  /** 승인된 반(비행 기록에 붙는다). 여러 개면 첫 번째 */
  approvedClassId: string | null;
}

const STATUS_LABEL = { pending: "승인 대기", approved: "승인됨", rejected: "거절됨" } as const;

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 로그인 상태와 프로필·반 정보를 한곳에서 관리한다. */
export function useAccount(): Account & {
  reload: () => void;
  memberships: Membership[];
  /** 로그인·프로필 문제 안내(없으면 null). 로그인이 "아무 반응 없이" 끝나지 않게 화면에 보여 준다 */
  notice: string | null;
  /** 방금 로그인했을 때(Google에서 돌아옴) 새로 바뀐다(안내 알림용) */
  signedIn: { email: string } | null;
} {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(authRedirectError);
  const [signedIn, setSignedIn] = useState<{ email: string } | null>(null);

  useEffect(
    () =>
      onSession(
        setSession,
        (s) => {
          setNotice(null);
          setSignedIn({ email: s.user.email ?? "" });
        },
        (m) => setNotice(explainAuthError(null, m)),
      ),
    [],
  );
  const uid = session?.user.id;
  useEffect(() => {
    if (!uid) {
      setProfile(null);
      setMemberships([]);
      return;
    }
    let live = true;
    Promise.all([getProfile(uid), myMemberships(uid)])
      .then(([p, m]) => {
        if (!live) return;
        setProfile(p);
        setMemberships(m);
      })
      .catch((e: unknown) => {
        if (!live) return;
        const msg = e instanceof Error ? e.message : String(e);
        setNotice(
          /permission denied/i.test(msg)
            ? `로그인은 되었지만 DB 테이블 사용 권한이 없습니다. 관리자가 Supabase SQL Editor에서 supabase/migrations/0005_repair_and_grants.sql을 실행해야 합니다. (${msg})`
            : `로그인은 되었지만 프로필을 불러오지 못했습니다. 관리자가 DB 설정(supabase/migrations)을 확인해야 합니다. (${msg})`,
        );
      });
    return () => {
      live = false;
    };
  }, [uid, tick]);

  return {
    session,
    profile,
    memberships,
    approvedClassId: memberships.find((m) => m.status === "approved")?.class_id ?? null,
    reload: () => setTick((t) => t + 1),
    notice,
    signedIn,
  };
}

type OnReplay = (row: FlightRow) => Promise<void>;

export function SidePanel({
  account,
  flightsVersion,
  onReplay,
  open,
  onOpenChange,
  onVideos,
}: {
  account: ReturnType<typeof useAccount>;
  /** 열림 상태는 App이 가진다(열리면 왼쪽 아래 상태 창을 숨기고, Esc로 닫는다) */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 사용법 영상 창 열기(모의 평가 중에는 없음) */
  onVideos?: () => void;
  /** 기록을 저장할 때마다 올라가 목록을 새로 읽게 한다 */
  flightsVersion: number;
  /** 저장된 기록 리플레이(시뮬레이터 준비 후에만) */
  onReplay?: OnReplay;
}) {
  const [tab, setTab] = useState<Tab>("account");
  const isProfessor = account.profile?.role === "professor" || account.profile?.role === "admin";
  const isAdmin = account.profile?.role === "admin";

  return (
    <div className={`panel side ${open ? "open" : ""}`} role={open ? "dialog" : undefined} aria-label="로그인 · 기록">
      <button className="side-toggle" onClick={() => onOpenChange(!open)}>
        {open
          ? "닫기"
          : account.profile
            ? `${account.profile.display_name} ▸`
            : account.session
              ? `${account.session.user.email ?? "로그인됨"} ▸`
              : account.notice
                ? "⚠ 로그인 · 기록 ▸"
                : "로그인 · 기록 ▸"}
      </button>
      {!open && (
        <button
          className="side-videos"
          disabled={!onVideos}
          onClick={onVideos}
          title="과정별 사용법 영상(유튜브)을 봅니다"
        >
          🎬 사용법 영상
        </button>
      )}
      {open && (
        <>
          <div className="group tabs">
            <button className={tab === "account" ? "on" : ""} onClick={() => setTab("account")}>
              계정
            </button>
            <button className={tab === "flights" ? "on" : ""} onClick={() => setTab("flights")}>
              내 기록
            </button>
            {isProfessor && (
              <button className={tab === "classes" ? "on" : ""} onClick={() => setTab("classes")}>
                반 관리
              </button>
            )}
            {isAdmin && (
              <button className={tab === "members" ? "on" : ""} onClick={() => setTab("members")}>
                회원 관리
              </button>
            )}
          </div>
          <div className="side-body">
            {tab === "account" && <AccountTab account={account} />}
            {tab === "flights" && <FlightsTab account={account} version={flightsVersion} onReplay={onReplay} />}
            {tab === "classes" && isProfessor && <ClassesTab account={account} onReplay={onReplay} />}
            {tab === "members" && isAdmin && account.session && (
              <MembersTab selfId={account.session.user.id} onSelfChanged={account.reload} />
            )}
          </div>
        </>
      )}
    </div>
  );
}

function AccountTab({ account }: { account: ReturnType<typeof useAccount> }) {
  const { busy, run, view } = useAsync();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [studentNo, setStudentNo] = useState("");
  const p = account.profile;
  useEffect(() => {
    setName(p?.display_name ?? "");
    setStudentNo(p?.student_no ?? "");
  }, [p?.id, p?.display_name, p?.student_no]);

  if (!supabase)
    return configError ? (
      <div className="error" role="alert">
        {configError}
      </div>
    ) : (
      <p className="muted">서버 설정이 없어 오프라인 연습만 할 수 있습니다.</p>
    );
  const notice = account.notice && (
    <div className="error" role="alert">
      {account.notice}
    </div>
  );
  if (!account.session)
    return (
      <>
        {notice}
        <p>로그인하면 비행 기록이 저장되고 교수님이 볼 수 있습니다.</p>
        <button disabled={busy} onClick={() => run(signInWithGoogle)}>
          Google로 로그인
        </button>
        {view}
      </>
    );

  return (
    <>
      {notice}
      <section>
        <h4>내 정보</h4>
        <div className="muted">{account.session.user.email}</div>
        <div className="muted">역할: {ROLE_LABEL[p?.role ?? "student"]}</div>
        <label>
          이름 <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          학번 <input value={studentNo} onChange={(e) => setStudentNo(e.target.value)} />
        </label>
        <button
          disabled={busy || !p || !name.trim()}
          onClick={() =>
            run(async () => {
              await updateMyProfile(p!.id, { display_name: name.trim(), student_no: studentNo.trim() || null });
              account.reload();
              return "저장했습니다";
            })
          }
        >
          저장
        </button>
      </section>
      <section>
        <h4>내 반</h4>
        {account.memberships.length === 0 && <div className="muted">참가한 반이 없습니다.</div>}
        <ul>
          {account.memberships.map((m) => (
            <li key={m.class_id}>
              {m.classes?.name ?? "(이름 없음)"} — {STATUS_LABEL[m.status]}
            </li>
          ))}
        </ul>
        <label>
          초대 코드 <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="교수님께 받은 코드" />
        </label>
        <button
          disabled={busy || !code.trim()}
          onClick={() =>
            run(async () => {
              const r = await joinClass(code);
              setCode("");
              account.reload();
              return `${r.class_name}: ${STATUS_LABEL[r.status]}`;
            })
          }
        >
          반 참가 신청
        </button>
      </section>
      <button disabled={busy} onClick={() => run(signOut)}>
        로그아웃
      </button>
      {view}
    </>
  );
}

function FlightList({
  rows,
  showName,
  onReplay,
  canDelete,
  onDeleted,
  finalizer,
  onFinalized,
}: {
  rows: FlightRow[];
  showName?: boolean;
  onReplay?: OnReplay;
  /** 이 기록을 지울 수 있는지(최종 판단은 DB 정책). 없으면 삭제 버튼을 보이지 않는다 */
  canDelete?: (f: FlightRow) => boolean;
  /** 지운 뒤 목록에서 빼기 */
  onDeleted?: (id: string) => void;
  /** 교수: 모의 평가 점수를 확정할 수 있다(확정하는 사람 이름) */
  finalizer?: { name: string };
  /** 확정·취소한 뒤 목록 고치기 */
  onFinalized?: (id: string, score: FinalScore | null) => void;
}) {
  const { busy, run, view } = useAsync();
  /** 삭제 확인 중인 기록 */
  const [confirming, setConfirming] = useState<string | null>(null);
  /** 점수 확정 중인 기록 */
  const [finalizing, setFinalizing] = useState<string | null>(null);
  const cols = showName ? 8 : 7;
  if (rows.length === 0)
    return (
      <>
        {view}
        <div className="muted">기록이 없습니다.</div>
      </>
    );
  return (
    <>
      {view}
      <table className="list">
        <thead>
          <tr>
            {showName && <th>이름</th>}
            <th>시작</th>
            <th>시간</th>
            <th>최고 고도</th>
            <th>이동</th>
            <th>정지비행</th>
            <th>평가</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <Fragment key={f.id}>
              <tr className={confirming === f.id ? "confirming" : undefined}>
                {showName && <td>{f.profiles?.display_name ?? ""}</td>}
                <td>{fmtTime(f.started_at)}</td>
                <td>{f.duration_s.toFixed(0)}s</td>
                <td>{f.auto_score ? `${f.auto_score.max_skid_alt_m.toFixed(1)}m` : "-"}</td>
                <td>{f.auto_score ? `${f.auto_score.distance_m.toFixed(0)}m` : "-"}</td>
                <td title={examTitle(f)}>
                  {f.auto_score?.crashed ? (
                    <span className="bad">추락</span>
                  ) : f.auto_score?.scenario ? (
                    // 과정 비행(방제·FPV·수색·순찰): 시험 채점 대신 과정 이름
                    <>
                      <span className="muted">{courseLabel(f.auto_score.scenario)}</span>
                      {f.auto_score.course && (
                        <span className={f.auto_score.course.pass ? "ok" : "bad"}>
                          {" "}
                          {f.auto_score.course.pass ? "✓" : "✗"}
                        </span>
                      )}
                    </>
                  ) : f.server_score ? (
                    <>
                      {`${f.server_score.exam.hover_pass}/${f.server_score.exam.hover_total}`}{" "}
                      <span
                        className={f.server_score.mismatches.length ? "warn" : "ok"}
                        aria-label={f.server_score.mismatches.length ? "서버 채점이 화면과 다름" : "서버 채점 확인"}
                      >
                        {f.server_score.mismatches.length ? "≠" : "✓"}
                      </span>
                    </>
                  ) : f.auto_score?.exam ? (
                    `${f.auto_score.exam.hover_pass}/${f.auto_score.exam.hover_total}`
                  ) : (
                    "-"
                  )}
                </td>
                <td title={finalTitle(f)}>
                  {f.kind !== "mock_exam" ? (
                    <span className="muted">연습</span>
                  ) : f.final_score ? (
                    <span className={f.final_score.pass ? "ok" : "bad"}>
                      {f.final_score.pass ? "✓ 합격" : "✗ 불합격"}
                    </span>
                  ) : (
                    <span className="muted">확정 전</span>
                  )}
                </td>
                <td>
                  {finalizer && f.kind === "mock_exam" && (
                    <button
                      className="small-btn"
                      disabled={busy}
                      onClick={() => {
                        setConfirming(null);
                        setFinalizing(finalizing === f.id ? null : f.id);
                      }}
                      title={f.final_score ? "확정한 점수 수정·취소" : "모의 평가 점수 확정"}
                      aria-label={`${fmtTime(f.started_at)} 점수 확정`}
                    >
                      ✎
                    </button>
                  )}
                  {onReplay && f.log_path && (
                    <button
                      className="small-btn"
                      disabled={busy}
                      onClick={() => run(() => onReplay(f))}
                      title="다각도 리플레이"
                    >
                      ▶
                    </button>
                  )}
                  {canDelete?.(f) && (
                    <button
                      className="small-btn"
                      disabled={busy}
                      onClick={() => {
                        setFinalizing(null);
                        setConfirming(confirming === f.id ? null : f.id);
                      }}
                      title="기록 삭제"
                      aria-label={`${fmtTime(f.started_at)} 기록 삭제`}
                    >
                      🗑
                    </button>
                  )}
                </td>
              </tr>
              {confirming === f.id && (
                <tr className="confirm-row">
                  <td colSpan={cols}>
                    <div className="confirm" role="alert">
                      <div>
                        {fmtTime(f.started_at)} 기록({f.kind === "mock_exam" ? "모의 평가" : "연습"})을 지웁니다. 로그
                        파일도 함께 지워지며 되돌릴 수 없습니다.
                      </div>
                      <button
                        className="danger"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            const msg = await deleteFlight(f);
                            setConfirming(null);
                            onDeleted?.(f.id);
                            return msg;
                          })
                        }
                      >
                        삭제 확인
                      </button>
                      <button disabled={busy} onClick={() => setConfirming(null)}>
                        취소
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              {!finalizer && f.final_score?.comment && (
                <tr className="comment-row">
                  <td colSpan={cols}>
                    💬 {f.final_score.by} 교수님: {f.final_score.comment}
                  </td>
                </tr>
              )}
              {finalizer && finalizing === f.id && (
                <tr className="confirm-row">
                  <td colSpan={cols}>
                    <FinalizeForm
                      f={f}
                      by={finalizer.name}
                      busy={busy}
                      onSave={(score) =>
                        run(async () => {
                          await finalizeFlight(f.id, score);
                          setFinalizing(null);
                          onFinalized?.(f.id, score);
                          return score ? "점수를 확정했습니다" : "확정을 취소했습니다";
                        })
                      }
                      onClose={() => setFinalizing(null)}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** 모의 평가 점수 확정 입력: 자동 채점(서버 우선)을 보고 합격·불합격과 의견을 정한다 */
function FinalizeForm({
  f,
  by,
  busy,
  onSave,
  onClose,
}: {
  f: FlightRow;
  by: string;
  busy: boolean;
  onSave: (score: FinalScore | null) => void;
  onClose: () => void;
}) {
  const auto = f.server_score?.exam ?? f.auto_score?.exam;
  const source = f.server_score ? "server" : "browser";
  const autoPass = autoPassed(f);
  const [pass, setPass] = useState(f.final_score?.pass ?? autoPass);
  const [comment, setComment] = useState(f.final_score?.comment ?? "");
  return (
    <div className="confirm finalize" role="group" aria-label="점수 확정">
      <div>
        자동 채점({source === "server" ? "서버" : "화면, 서버 채점 전"}):{" "}
        {f.auto_score?.crashed
          ? "추락(실격)"
          : auto
            ? `정지비행 ${auto.hover_pass}/${auto.hover_total} · 머뭇거림 ${auto.hesitations} · 멈춤 ${auto.stops} · 모드 위반 ${auto.mode_faults ?? 0}`
            : "없음"}{" "}
        → <strong>{autoPass ? "합격 기준 충족" : "합격 기준 미달"}</strong>
      </div>
      <div className="muted small">
        리플레이(▶)로 비행을 본 뒤 확정하세요. 확정하면 학생은 이 기록을 지울 수 없습니다.
      </div>
      <div className="row">
        <label className="choice">
          <input type="radio" checked={pass} onChange={() => setPass(true)} /> 합격
        </label>
        <label className="choice">
          <input type="radio" checked={!pass} onChange={() => setPass(false)} /> 불합격
        </label>
      </div>
      <label>
        의견(학생에게 보임)
        <textarea
          rows={2}
          value={comment}
          maxLength={500}
          onChange={(e) => setComment(e.target.value)}
          placeholder="예: 원주비행 기수 유지 좋음. 비상착륙 속도가 느림."
        />
      </label>
      <div className="row">
        <button
          className="on"
          disabled={busy}
          onClick={() =>
            onSave({
              pass,
              hover_pass: auto?.hover_pass ?? 0,
              hover_total: auto?.hover_total ?? 0,
              source,
              comment: comment.trim(),
              by,
            })
          }
        >
          {f.final_score ? "다시 확정" : "점수 확정"}
        </button>
        {f.final_score && (
          <button className="danger" disabled={busy} onClick={() => onSave(null)}>
            확정 취소
          </button>
        )}
        <button disabled={busy} onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}

function finalTitle(f: FlightRow) {
  const s = f.final_score;
  if (f.kind !== "mock_exam") return "";
  if (!s) return "교수님이 아직 점수를 확정하지 않았습니다(자동 채점은 참고용)";
  const when = f.finalized_at ? ` · ${fmtTime(f.finalized_at)}` : "";
  return `${s.pass ? "합격" : "불합격"} 확정 — ${s.by}${when}${s.comment ? ` · 의견: ${s.comment}` : ""}`;
}

function examTitle(f: FlightRow) {
  const e = f.auto_score?.exam;
  // 과정 비행(방제·FPV·수색·순찰)은 시험 코스를 날지 않으니 정지비행 대신 그 과정 기준 요약
  if (f.auto_score?.scenario) return f.auto_score.course?.text ?? "";
  if (!e) return "";
  const sv = f.server_score;
  const server = !sv
    ? " · 서버 채점 전(화면 채점 결과)"
    : sv.mismatches.length
      ? ` · 서버 채점(공식)이 화면과 다름: ${sv.mismatches.map((m) => `${MISMATCH_NAME[m.field] ?? m.field} 화면 ${m.client ?? "-"} → 서버 ${m.server}`).join(", ")}`
      : " · 서버 채점 확인 ✓";
  const pre = e.preflight
    ? ` · 비행 전 점검 ${e.preflight.total - e.preflight.skipped.length}/${e.preflight.total}${e.preflight.armed_before_done ? "(마치기 전 시동)" : ""}${!e.preflight.defect ? "" : !e.preflight.defect.found ? " · 이상 놓침" : e.preflight.defect.repaired ? " · 이상 발견·수리" : " · 이상 발견(수리 안 함)"}`
    : "";
  const po = e.postflight
    ? ` · 비행 후 점검 ${e.postflight.total - e.postflight.skipped.length}/${e.postflight.total}${e.postflight.ended_airborne ? "(착륙 전 종료)" : e.postflight.ended_armed ? "(시동 끄기 전 종료)" : ""}`
    : "";
  const x = sv?.exam ?? e;
  return `정지비행 ${x.hover_pass}/${x.hover_total} 통과 · 머뭇거림 ${x.hesitations} · 멈춤 ${x.stops} · 기수 이탈 ${x.heading_faults}${pre}${po}${server}`;
}

const MISMATCH_NAME: Record<string, string> = {
  hover_pass: "정지비행 통과",
  hover_total: "정지비행 수",
  hesitations: "머뭇거림",
  stops: "멈춤",
  heading_faults: "기수 이탈",
  mode_faults: "모드 위반",
};

function FlightsTab({
  account,
  version,
  onReplay,
}: {
  account: ReturnType<typeof useAccount>;
  version: number;
  onReplay?: OnReplay;
}) {
  const [rows, setRows] = useState<FlightRow[]>([]);
  const { run, view } = useAsync();
  const uid = account.session?.user.id;
  useEffect(() => {
    if (uid) run(async () => setRows(await myFlights(uid)));
  }, [uid, version, run]);
  if (!uid) return <p className="muted">로그인하면 저장된 기록을 볼 수 있습니다.</p>;
  return (
    <>
      <FlightList
        rows={rows}
        onReplay={onReplay}
        // 점수가 확정된 기록은 학생이 지울 수 없다(관리자는 가능)
        canDelete={(f) => f.final_score == null || account.profile?.role === "admin"}
        onDeleted={(id) => setRows((rs) => rs.filter((r) => r.id !== id))}
      />
      {view}
    </>
  );
}

function ClassesTab({ account, onReplay }: { account: ReturnType<typeof useAccount>; onReplay?: OnReplay }) {
  const uid = account.session!.user.id;
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [flights, setFlights] = useState<FlightRow[]>([]);
  /** 학생별 마친 회차 수 */
  const [progress, setProgress] = useState<Map<string, number>>(new Map());
  const [builds, setBuilds] = useState<Map<string, BuildSummary>>(new Map());
  const [maint, setMaint] = useState<Map<string, BuildSummary>>(new Map());
  const [newName, setNewName] = useState("");
  const { busy, run, view } = useAsync();

  const loadClasses = useCallback(
    () =>
      run(async () => {
        const c = await myClasses(uid);
        setClasses(c);
        setSelected((s) => s ?? c[0]?.id ?? null);
      }),
    [uid, run],
  );
  const loadClass = useCallback(
    (id: string) =>
      run(async () => {
        const [m, f] = await Promise.all([classMembers(id), classFlights(id, 1000)]);
        setMembers(m);
        setFlights(f);
        const ids = m.filter((x) => x.status === "approved").map((x) => x.user_id);
        const [p, b, mt] = await Promise.all([
          classProgress(ids),
          classBuildAssessments(ids, "assembly"),
          classBuildAssessments(ids, "maintenance"),
        ]);
        setProgress(p);
        setBuilds(b);
        setMaint(mt);
      }),
    [run],
  );
  useEffect(() => void loadClasses(), [loadClasses]);
  useEffect(() => {
    if (selected) void loadClass(selected);
  }, [selected, loadClass]);

  const cls = classes.find((c) => c.id === selected);
  return (
    <>
      <section>
        <h4>반 만들기</h4>
        <label>
          이름 <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="예: 2027-1 1종 A반" />
        </label>
        <button
          disabled={busy || !newName.trim()}
          onClick={() =>
            run(async () => {
              const c = await createClass(uid, newName.trim());
              setNewName("");
              setClasses((cs) => [...cs, c]);
              setSelected(c.id);
              return `만들었습니다. 초대 코드: ${c.invite_code}`;
            })
          }
        >
          만들기
        </button>
      </section>
      {classes.length > 0 && (
        <section>
          <select value={selected ?? ""} onChange={(e) => setSelected(e.target.value)}>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {cls && (
            <div>
              초대 코드: <code>{cls.invite_code}</code>
            </div>
          )}
          <h4>학생</h4>
          {members.length === 0 && <div className="muted">아직 신청한 학생이 없습니다.</div>}
          <ul>
            {members.map((m) => (
              <li key={m.user_id}>
                {m.profiles?.display_name ?? "?"} {m.profiles?.student_no && `(${m.profiles.student_no})`} —{" "}
                {STATUS_LABEL[m.status]}
                {m.status !== "approved" && (
                  <button
                    className="small"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await decideMember(m.class_id, m.user_id, "approved");
                        await loadClass(m.class_id);
                      })
                    }
                  >
                    승인
                  </button>
                )}
                {m.status === "pending" && (
                  <button
                    className="small"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await decideMember(m.class_id, m.user_id, "rejected");
                        await loadClass(m.class_id);
                      })
                    }
                  >
                    거절
                  </button>
                )}
              </li>
            ))}
          </ul>
          <h4>반 현황</h4>
          <ClassOverview members={members} flights={flights} progress={progress} builds={builds} maint={maint} />
          <h4>최근 비행</h4>
          <FlightList
            rows={flights.slice(0, 50)}
            showName
            onReplay={onReplay}
            canDelete={() => true}
            onDeleted={(id) => setFlights((fs) => fs.filter((x) => x.id !== id))}
            finalizer={{ name: account.profile?.display_name || "교수" }}
            onFinalized={(id, score) =>
              setFlights((fs) =>
                fs.map((x) =>
                  x.id === id ? { ...x, final_score: score, finalized_at: score ? new Date().toISOString() : null } : x,
                ),
              )
            }
          />
        </section>
      )}
      {view}
    </>
  );
}

/** 과정 비행의 과정 이름(아이콘 + 짧은 이름) */
function courseLabel(id: string) {
  const sc = SCENARIOS.find((x) => x.id === id);
  return sc ? `${sc.icon} ${sc.name}` : id;
}
