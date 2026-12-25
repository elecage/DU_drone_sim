// 회원 관리(관리자 전용): 검색·목록, 이름·학번·역할 수정, 삭제, 이메일로 미리 등록, 등록 취소.
// 로그인은 Google로만 하므로 "추가"는 이메일을 미리 등록해 두는 방식이다(처음 로그인할 때 적용).
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  adminAddMember,
  adminDeleteMember,
  adminListMembers,
  adminUpdateMember,
  allClasses,
  cancelInvite,
  listInvites,
  type AdminMember,
  type Invite,
  type Role,
} from "../data/api";
import { josa } from "../build/maintbench";
import { useAsync } from "./useAsync";

export const ROLE_LABEL: Record<Role, string> = { student: "학생", professor: "교수", admin: "관리자" };
const ROLES: Role[] = ["student", "professor", "admin"];

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("ko-KR", { year: "2-digit", month: "numeric", day: "numeric" }) : "없음";

type ClassOption = { id: string; name: string };

export function MembersTab({ selfId, onSelfChanged }: { selfId: string; onSelfChanged: () => void }) {
  const [members, setMembers] = useState<AdminMember[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "all">("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  /** 마지막으로 작업한 회원(그 카드 아래에 결과·오류를 보여 준다). null이면 목록 위 */
  const [target, setTarget] = useState<string | null>(null);
  const list = useAsync();

  const load = useCallback(async () => {
    const [m, i, c] = await Promise.all([adminListMembers(), listInvites(), allClasses()]).catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      // DB에 회원 관리 함수·표가 아직 없으면(0004를 실행하지 않음) 무엇을 하면 되는지 알려 준다
      if (/admin_list_members|member_invites|schema cache|does not exist/i.test(msg))
        throw new Error(
          `Supabase SQL Editor에서 supabase/migrations/0004_member_admin.sql을 실행해야 합니다. (${msg})`,
        );
      throw e;
    });
    setMembers(m);
    setInvites(i);
    setClasses(c);
  }, []);
  const { run } = list;
  useEffect(() => {
    void run(load);
  }, [run, load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter(
      (m) =>
        (roleFilter === "all" || m.role === roleFilter) &&
        (!q || [m.display_name, m.email, m.student_no].some((s) => s?.toLowerCase().includes(q))),
    );
  }, [members, query, roleFilter]);
  const count = (r: Role) => members.filter((m) => m.role === r).length;

  const act = (id: string | null, fn: () => Promise<string | void>) => {
    setTarget(id);
    return run(fn);
  };
  /** 다른 회원 카드로 옮겨 가면 지난 결과 문구는 지운다(다른 사람의 오류가 따라오지 않게) */
  const pick = (id: string) => {
    if (target !== id) list.clear();
    setTarget(id);
  };

  return (
    <>
      <AddMember classes={classes} onAdded={load} />

      <section aria-label="회원 목록">
        <h4>
          회원 {members.length}명{" "}
          <span className="muted">
            (학생 {count("student")} · 교수 {count("professor")} · 관리자 {count("admin")})
          </span>
        </h4>
        <div className="member-filter">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="이름·이메일·학번 검색"
            aria-label="회원 검색"
          />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as Role | "all")}
            aria-label="역할로 거르기"
          >
            <option value="all">전체</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <button className="small-btn" disabled={list.busy} onClick={() => act(null, load)} title="새로 읽기">
            ↻
          </button>
        </div>
        {target === null && list.view}
        {members.length > 0 && shown.length === 0 && <div className="muted">찾는 회원이 없습니다.</div>}
        <ul className="members">
          {shown.map((m) => {
            const self = m.id === selfId;
            return (
              <li key={m.id} className="member" aria-label={`${m.display_name} ${m.email ?? ""}`}>
                {editing === m.id ? (
                  <EditMember
                    member={m}
                    self={self}
                    busy={list.busy}
                    onCancel={() => setEditing(null)}
                    onSave={(patch) =>
                      act(m.id, async () => {
                        await adminUpdateMember(m.id, patch);
                        await load();
                        if (self) onSelfChanged();
                        return "저장했습니다";
                      }).then((ok) => ok && setEditing(null))
                    }
                  />
                ) : (
                  <>
                    <div className="member-head">
                      <b>{m.display_name}</b>
                      {m.student_no && <span className="muted"> ({m.student_no})</span>}
                      {self && <span className="muted"> · 나</span>}
                      <span className={`role-tag ${m.role}`}>{ROLE_LABEL[m.role]}</span>
                    </div>
                    <div className="muted">{m.email ?? "(이메일 없음)"}</div>
                    <div className="muted small-text">
                      반: {m.classes ?? "-"} · 마지막 로그인 {fmtDate(m.last_sign_in_at)}
                    </div>
                    {deleting === m.id ? (
                      <div className="confirm" role="alert">
                        <div>{m.display_name}의 계정·반 참가·비행 기록을 모두 지웁니다. 되돌릴 수 없습니다.</div>
                        <button
                          className="danger"
                          disabled={list.busy}
                          onClick={() =>
                            act(m.id, async () => {
                              await adminDeleteMember(m.id);
                              setDeleting(null);
                              setTarget(null); // 카드가 사라지므로 결과는 목록 위에
                              await load();
                              return `${josa(m.display_name, "을를")} 지웠습니다`;
                            })
                          }
                        >
                          삭제 확인
                        </button>
                        <button disabled={list.busy} onClick={() => setDeleting(null)}>
                          취소
                        </button>
                      </div>
                    ) : (
                      <div className="member-actions">
                        <button
                          className="small-btn"
                          disabled={list.busy}
                          onClick={() => {
                            pick(m.id);
                            setDeleting(null);
                            setEditing(m.id);
                          }}
                        >
                          수정
                        </button>
                        {!self && (
                          <button
                            className="small-btn"
                            disabled={list.busy}
                            onClick={() => {
                              pick(m.id);
                              setEditing(null);
                              setDeleting(m.id);
                            }}
                          >
                            삭제
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
                {target === m.id && list.view}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-label="미리 등록">
        <h4>
          미리 등록 {invites.length}명 <span className="muted">(아직 로그인 안 함)</span>
        </h4>
        {invites.length === 0 && <div className="muted">없습니다.</div>}
        <ul className="members">
          {invites.map((i) => (
            <li key={i.email} className="member" aria-label={i.email}>
              <div className="member-head">
                <b>{i.display_name || "(이름은 Google 계정에서)"}</b>
                {i.student_no && <span className="muted"> ({i.student_no})</span>}
                <span className={`role-tag ${i.role}`}>{ROLE_LABEL[i.role]}</span>
              </div>
              <div className="muted">{i.email}</div>
              <div className="muted small-text">
                반: {i.classes?.name ?? "-"} · 등록 {fmtDate(i.created_at)}
              </div>
              <div className="member-actions">
                <button
                  className="small-btn"
                  disabled={list.busy}
                  onClick={() =>
                    act(null, async () => {
                      await cancelInvite(i.email);
                      await load();
                      return `${i.email} 등록을 취소했습니다`;
                    })
                  }
                >
                  등록 취소
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function EditMember({
  member,
  self,
  busy,
  onSave,
  onCancel,
}: {
  member: AdminMember;
  self: boolean;
  busy: boolean;
  onSave: (patch: { display_name: string; student_no: string; role: Role }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(member.display_name);
  const [no, setNo] = useState(member.student_no ?? "");
  const [role, setRole] = useState<Role>(member.role);
  return (
    <form
      className="member-edit"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ display_name: name.trim(), student_no: no.trim(), role });
      }}
    >
      <div className="muted">{member.email}</div>
      <label>
        이름 <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        학번 <input value={no} onChange={(e) => setNo(e.target.value)} />
      </label>
      <label title={self ? "자기 역할은 다른 관리자가 바꿔야 합니다" : undefined}>
        역할{" "}
        <select value={role} disabled={self} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </label>
      <div className="member-actions">
        <button type="submit" disabled={busy || !name.trim()}>
          저장
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  );
}

function AddMember({ classes, onAdded }: { classes: ClassOption[]; onAdded: () => Promise<void> }) {
  const { busy, run, view } = useAsync();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [no, setNo] = useState("");
  const [role, setRole] = useState<Role>("student");
  const [classId, setClassId] = useState("");
  const emailOk = /^[^\s@]+@[^\s@]+$/.test(email.trim());

  return (
    <details className="member-add">
      <summary>＋ 회원 추가</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!emailOk) return;
          const input = {
            email: email.trim(),
            display_name: name.trim(),
            student_no: no.trim(),
            role,
            class_id: classId || null,
          };
          void run(async () => {
            const r = await adminAddMember(input);
            setEmail("");
            setName("");
            setNo("");
            await onAdded();
            return r === "updated"
              ? `${input.email}은(는) 이미 가입한 회원이라 정보를 바꿨습니다`
              : `${input.email}을(를) 미리 등록했습니다. 이 Google 계정으로 처음 로그인하면 적용됩니다`;
          });
        }}
      >
        <p className="muted small-text">
          로그인은 Google로만 합니다. 이메일을 미리 등록해 두면 그 계정으로 처음 로그인할 때 아래 정보가 적용됩니다.
          이미 가입한 이메일이면 바로 바뀝니다.
        </p>
        <label>
          이메일{" "}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Google 계정 이메일"
            required
          />
        </label>
        <label>
          이름 <input value={name} onChange={(e) => setName(e.target.value)} placeholder="비우면 Google 이름" />
        </label>
        <label>
          학번 <input value={no} onChange={(e) => setNo(e.target.value)} />
        </label>
        <label>
          역할{" "}
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          반{" "}
          <select value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">없음</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy || !emailOk}>
          등록
        </button>
        {view}
      </form>
    </details>
  );
}
