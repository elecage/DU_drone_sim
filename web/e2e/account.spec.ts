// 로그인·회원 관리: 앱은 가짜 Supabase 주소(supabase.e2e.test)로 떠 있고, 그 주소로 가는 요청은 여기서 대신 답한다.
// (실제 DB 권한 검사는 supabase/migrations의 SQL이 하고, 여기서는 화면 흐름과 보내는 값을 확인한다)
import type { Page, Request, Route } from "@playwright/test";
import { expect, test } from "./fixtures";

// 개발 서버(그때그때 번역) 위에 3D 앱까지 떠 있어 회원 관리 한 번이 혼자서도 20초 넘게 걸린다.
// CI에서 여러 작업과 함께 돌면 기본 60초를 넘기므로 시간을 넉넉히(3배) 준다
test.beforeEach(() => test.slow());

const API = "http://supabase.e2e.test";
const ADMIN = "00000000-0000-0000-0000-00000000000a";
const PROF = "00000000-0000-0000-0000-00000000000b";
const STU = "00000000-0000-0000-0000-00000000000c";

type Role = "student" | "professor" | "admin";
interface Member {
  id: string;
  email: string;
  display_name: string;
  student_no: string | null;
  role: Role;
  created_at: string;
  last_sign_in_at: string | null;
  classes: string | null;
}

/** 가짜 Supabase: 회원·미리 등록 목록을 메모리에 두고, 받은 RPC 호출을 기록한다 */
class FakeSupabase {
  members: Member[] = [
    member(ADMIN, "admin@ex.com", "관리자", null, "admin"),
    member(PROF, "prof@ex.com", "박교수", null, "professor", "1반"),
    member(STU, "stu@ex.com", "김학생", "2024001", "student", "1반"),
  ];
  invites: Record<string, unknown>[] = [];
  calls: { fn: string; args: Record<string, unknown> }[] = [];
  deletedInvites: string[] = [];
  /** 비행 기록(내 기록 탭) */
  flights: Record<string, unknown>[] = [];
  deletedFlights: string[] = [];
  /** 비행 기록 고치기(점수 확정) 요청: [기록 id, 보낸 값] */
  patchedFlights: [string, Record<string, unknown>][] = [];
  removedFiles: string[] = [];
  /** 반 참가(반 관리 탭) */
  classMembers: Record<string, unknown>[] = [];
  /** 회차 진도(lesson_progress) */
  progress: { user_id: string; course: string; week_id: string; done_at: string }[] = [];
  /** 회차 진도 올리기 요청 */
  progressUpserts: Record<string, unknown>[] = [];
  /** 조립 평가 결과(build_assessments) */
  assessments: { user_id: string; kind: string; mode: string; score: number; passed: boolean }[] = [];
  /** 조립 평가 결과 올리기 요청 */
  assessmentInserts: Record<string, unknown>[] = [];
  /** 0004_member_admin.sql을 아직 실행하지 않은 DB처럼 군다 */
  noMigration = false;

  constructor(readonly me: string) {}

  async attach(page: Page) {
    const m = this.members.find((x) => x.id === this.me)!;
    await page.addInitScript(
      ({ id, email }) => {
        const now = Math.floor(Date.now() / 1000);
        localStorage.setItem(
          "sb-supabase-auth-token",
          JSON.stringify({
            access_token: "e2e-access-token",
            refresh_token: "e2e-refresh-token",
            token_type: "bearer",
            expires_in: 3600,
            expires_at: now + 3600,
            user: { id, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} },
          }),
        );
      },
      { id: m.id, email: m.email },
    );
    await page.route(`${API}/**`, (route, req) => this.handle(route, req));
  }

  private async handle(route: Route, req: Request) {
    const url = new URL(req.url());
    const path = url.pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const fail = (message: string) => json({ message, code: "P0001", details: null, hint: null }, 400);

    if (path.startsWith("/auth/v1/")) {
      const m = this.members.find((x) => x.id === this.me)!;
      return json({ id: m.id, email: m.email, aud: "authenticated", role: "authenticated" });
    }
    if (path === "/rest/v1/profiles") {
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      const m = this.members.find((x) => x.id === id);
      const row = m && { id: m.id, display_name: m.display_name, student_no: m.student_no, role: m.role };
      // maybeSingle은 객체 하나를 달라고 할 수도, 배열을 받아 첫 행을 쓸 수도 있다
      return json((req.headers()["accept"] ?? "").includes("pgrst.object") ? (row ?? null) : row ? [row] : []);
    }
    if (path === "/rest/v1/classes")
      return json([{ id: "c1", name: "1반", invite_code: "ABC123", created_at: "2026-03-02T00:00:00Z" }]);
    if (path === "/rest/v1/flights") {
      if (req.method() === "PATCH") {
        const id = String(url.searchParams.get("id")?.replace(/^eq\./, ""));
        const body = req.postDataJSON() as Record<string, unknown>;
        const f = this.flights.find((x) => x.id === id);
        if (!f) return json([]);
        this.patchedFlights.push([id, body]);
        Object.assign(f, body);
        return json([{ id }]);
      }
      if (req.method() === "DELETE") {
        // DB 정책처럼: 점수가 확정된 기록은 본인이 지울 수 없다(0행)
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        const f = this.flights.find((x) => x.id === id);
        if (!f || f.final_score != null) return json([]);
        this.deletedFlights.push(String(id));
        this.flights = this.flights.filter((x) => x !== f);
        return json([{ id }]);
      }
      return json(this.flights);
    }
    if (path === "/rest/v1/class_members" && req.method() === "GET") return json(this.classMembers);
    if (path === "/rest/v1/lesson_progress") {
      if (req.method() === "POST") {
        const body = req.postDataJSON() as Record<string, unknown> | Record<string, unknown>[];
        this.progressUpserts.push(...(Array.isArray(body) ? body : [body]));
        return route.fulfill({ status: 201 });
      }
      const uid = url.searchParams.get("user_id") ?? "";
      const ids = uid.startsWith("eq.") ? [uid.slice(3)] : uid.replace(/^in\.\(|\)$/g, "").split(",");
      return json(this.progress.filter((p) => ids.includes(p.user_id)));
    }
    if (path === "/rest/v1/build_assessments") {
      if (req.method() === "POST") {
        const body = req.postDataJSON() as Record<string, unknown> | Record<string, unknown>[];
        this.assessmentInserts.push(...(Array.isArray(body) ? body : [body]));
        return route.fulfill({ status: 201 });
      }
      const uid = url.searchParams.get("user_id") ?? "";
      const ids = uid.startsWith("eq.") ? [uid.slice(3)] : uid.replace(/^in\.\(|\)$/g, "").split(",");
      const eq = (k: string) => url.searchParams.get(k)?.replace(/^eq\./, "");
      const mode = eq("mode");
      const kind = eq("kind");
      return json(
        this.assessments.filter(
          (a) => ids.includes(a.user_id) && (!mode || a.mode === mode) && (!kind || a.kind === kind),
        ),
      );
    }
    if (path === "/storage/v1/object/flight-logs" && req.method() === "DELETE") {
      const { prefixes } = req.postDataJSON() as { prefixes: string[] };
      this.removedFiles.push(...prefixes);
      return json(prefixes.map((name) => ({ name })));
    }
    if (path === "/rest/v1/member_invites") {
      if (req.method() === "DELETE") {
        const email = url.searchParams.get("email")?.replace(/^eq\./, "") ?? "";
        this.deletedInvites.push(email);
        this.invites = this.invites.filter((i) => i.email !== email);
        return route.fulfill({ status: 204 });
      }
      return json(this.invites);
    }
    if (path.startsWith("/rest/v1/rpc/")) {
      const fn = path.slice("/rest/v1/rpc/".length);
      const args = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      this.calls.push({ fn, args });
      if (this.noMigration && fn.startsWith("admin_"))
        return json(
          {
            code: "PGRST202",
            message: `Could not find the function public.${fn} without parameters in the schema cache`,
            details: null,
            hint: null,
          },
          404,
        );
      if (fn === "admin_list_members") return json(this.members);
      if (fn === "admin_update_member") {
        const m = this.members.find((x) => x.id === args.p_user)!;
        Object.assign(m, {
          display_name: args.p_display_name,
          student_no: (args.p_student_no as string) || null,
          role: args.p_role,
        });
        return route.fulfill({ status: 204 });
      }
      if (fn === "admin_delete_member") {
        if (args.p_user === PROF)
          return fail("담당 반이 있는 교수는 지울 수 없습니다. 반을 먼저 지우거나 다른 교수에게 넘기세요");
        this.members = this.members.filter((x) => x.id !== args.p_user);
        return route.fulfill({ status: 204 });
      }
      if (fn === "admin_add_member") {
        const email = String(args.p_email).trim().toLowerCase();
        this.invites.unshift({
          email,
          display_name: args.p_display_name || null,
          student_no: args.p_student_no || null,
          role: args.p_role,
          class_id: args.p_class,
          created_at: new Date().toISOString(),
          classes: args.p_class ? { name: "1반" } : null,
        });
        return json("invited");
      }
    }
    // 그 밖의 읽기(반 참가·비행 기록 등)는 빈 목록
    if (path.startsWith("/rest/v1/")) return json([]);
    return route.fulfill({ status: 404, body: "" });
  }
}

function member(
  id: string,
  email: string,
  name: string,
  no: string | null,
  role: Role,
  classes: string | null = null,
): Member {
  return {
    id,
    email,
    display_name: name,
    student_no: no,
    role,
    created_at: "2026-03-02T00:00:00Z",
    last_sign_in_at: "2026-12-01T09:00:00Z",
    classes,
  };
}

async function openPanel(page: Page, label: RegExp) {
  await page.goto("/");
  await page.locator(".side-toggle").filter({ hasText: label }).click();
  await expect(page.getByRole("dialog", { name: "로그인 · 기록" })).toBeVisible();
}

test("로그인 실패로 돌아오면 이유를 보여 주고 주소의 오류는 지운다", async ({ page, errors }) => {
  void errors;
  await page.route(`${API}/**`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.goto(
    "/#error=server_error&error_code=unexpected_failure&error_description=Database+error+saving+new+user",
  );
  const panel = page.getByRole("dialog", { name: "로그인 · 기록" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("alert")).toContainText("Database error saving new user");
  await expect(panel.getByRole("alert")).toContainText("migrations");
  expect(new URL(page.url()).hash).toBe("");
});

test("Google로 로그인을 누르면 Supabase 로그인 주소로 간다", async ({ page, errors }) => {
  void errors;
  let authorize: URL | null = null;
  await page.route(`${API}/auth/v1/authorize**`, (r) => {
    authorize = new URL(r.request().url());
    return r.fulfill({ status: 200, contentType: "text/html", body: "<p>google</p>" });
  });
  await page.route(`${API}/**`, (r) =>
    r.request().url().includes("/authorize") ? r.fallback() : r.fulfill({ status: 200, body: "[]" }),
  );
  await openPanel(page, /로그인 · 기록/);
  await page.getByRole("button", { name: "Google로 로그인" }).click();
  await expect.poll(() => authorize?.searchParams.get("provider")).toBe("google");
  expect(authorize!.searchParams.get("redirect_to")).toBe("http://localhost:4174/");
});

test("학생에게는 회원 관리 탭이 없다", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(STU);
  await fake.attach(page);
  await openPanel(page, /김학생/);
  await expect(page.getByRole("button", { name: "내 기록" })).toBeVisible();
  await expect(page.getByRole("button", { name: "회원 관리" })).toHaveCount(0);
  expect(fake.calls.filter((c) => c.fn.startsWith("admin_"))).toEqual([]);
});

test("관리자: 회원 검색·수정(역할 부여)", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(ADMIN);
  await fake.attach(page);
  await openPanel(page, /관리자/);
  await page.getByRole("button", { name: "회원 관리" }).click();
  const list = page.getByRole("region", { name: "회원 목록" });
  await expect(list.getByRole("heading")).toContainText("회원 3명");
  await expect(list.locator("li.member")).toHaveCount(3);

  // 검색
  await list.getByLabel("회원 검색").fill("2024001");
  await expect(list.locator("li.member")).toHaveCount(1);
  await list.getByLabel("회원 검색").fill("");
  await list.getByLabel("역할로 거르기").selectOption("professor");
  await expect(list.locator("li.member")).toHaveCount(1);
  await list.getByLabel("역할로 거르기").selectOption("all");

  // 내 카드: 삭제 없음, 역할 고정
  const me = list.getByRole("listitem", { name: /관리자 admin@ex.com/ });
  await expect(me.getByRole("button", { name: "삭제" })).toHaveCount(0);
  await me.getByRole("button", { name: "수정" }).click();
  await expect(me.getByRole("combobox")).toBeDisabled();
  await me.getByRole("button", { name: "취소" }).click();

  // 학생을 교수로, 이름·학번 수정
  const stu = list.getByRole("listitem", { name: /김학생/ });
  await stu.getByRole("button", { name: "수정" }).click();
  await stu.getByLabel("이름").fill("김조교");
  await stu.getByLabel("학번").fill("");
  await stu.getByLabel("역할").selectOption("professor");
  await stu.getByRole("button", { name: "저장" }).click();
  const edited = list.getByRole("listitem", { name: /김조교/ });
  await expect(edited.locator(".role-tag")).toHaveText("교수");
  await expect(edited.getByRole("status")).toHaveText("저장했습니다");
  expect(fake.calls.find((c) => c.fn === "admin_update_member")?.args).toEqual({
    p_user: STU,
    p_display_name: "김조교",
    p_student_no: "",
    p_role: "professor",
  });
});

test("관리자: 회원 삭제(확인 후), 실패하면 이유를 보여 준다", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(ADMIN);
  await fake.attach(page);
  await openPanel(page, /관리자/);
  await page.getByRole("button", { name: "회원 관리" }).click();
  const list = page.getByRole("region", { name: "회원 목록" });

  // 담당 반이 있는 교수: 서버가 거절한 이유가 그 카드에 뜬다
  const prof = list.getByRole("listitem", { name: /박교수/ });
  await prof.getByRole("button", { name: "삭제" }).click();
  await prof.getByRole("button", { name: "삭제 확인" }).click();
  await expect(prof.getByRole("alert").filter({ hasText: "담당 반" })).toBeVisible();
  await prof.getByRole("button", { name: "취소" }).click();

  // 학생: 확인 전에는 지우지 않고, 확인하면 목록에서 사라진다
  const stu = list.getByRole("listitem", { name: /김학생/ });
  await stu.getByRole("button", { name: "삭제" }).click();
  await expect(stu.getByRole("alert")).toContainText("되돌릴 수 없습니다");
  expect(fake.calls.filter((c) => c.fn === "admin_delete_member" && c.args.p_user === STU)).toEqual([]);
  await stu.getByRole("button", { name: "삭제 확인" }).click();
  await expect(list.locator("li.member")).toHaveCount(2);
  await expect(list.getByRole("status")).toHaveText("김학생을(를) 지웠습니다");
});

test("관리자: 이메일로 회원 미리 등록과 등록 취소", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(ADMIN);
  await fake.attach(page);
  await openPanel(page, /관리자/);
  await page.getByRole("button", { name: "회원 관리" }).click();

  await page.getByText("＋ 회원 추가").click();
  const form = page.locator(".member-add form");
  await expect(form.getByRole("button", { name: "등록" })).toBeDisabled();
  await form.getByLabel("이메일").fill(" New@Ex.com ");
  await form.getByLabel("이름").fill("신입");
  await form.getByLabel("학번").fill("2024002");
  await form.getByLabel("역할").selectOption("student");
  await form.getByLabel("반").selectOption({ label: "1반" });
  await form.getByRole("button", { name: "등록" }).click();
  await expect(form.getByRole("status")).toContainText("미리 등록했습니다");
  expect(fake.calls.find((c) => c.fn === "admin_add_member")?.args).toEqual({
    p_email: "New@Ex.com",
    p_display_name: "신입",
    p_student_no: "2024002",
    p_role: "student",
    p_class: "c1",
  });
  await expect(form.getByLabel("이메일")).toHaveValue("");

  const invites = page.getByRole("region", { name: "미리 등록" });
  const inv = invites.getByRole("listitem", { name: "new@ex.com" });
  await expect(inv).toContainText("신입");
  await expect(inv).toContainText("반: 1반");
  await inv.getByRole("button", { name: "등록 취소" }).click();
  await expect(invites.getByRole("listitem")).toHaveCount(0);
  expect(fake.deletedInvites).toEqual(["new@ex.com"]);
});

test("관리자: DB에 회원 관리 SQL이 없으면 실행할 파일을 알려 준다", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(ADMIN);
  fake.noMigration = true;
  await fake.attach(page);
  await openPanel(page, /관리자/);
  await page.getByRole("button", { name: "회원 관리" }).click();
  await expect(page.getByRole("region", { name: "회원 목록" }).getByRole("alert")).toContainText(
    "0004_member_admin.sql",
  );
});

test("Google에서 돌아온 뒤 세션 확인이 거부되면 이유를 보여 준다(조용히 끝나지 않게)", async ({ page, errors }) => {
  void errors;
  await page.route(`${API}/**`, (r) =>
    new URL(r.request().url()).pathname === "/auth/v1/user"
      ? r.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ message: "Forbidden use of secret API key in browser" }),
        })
      : r.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  const now = Math.floor(Date.now() / 1000);
  await page.goto(
    `/#access_token=e2e&refresh_token=e2e&expires_in=3600&expires_at=${now + 3600}&token_type=bearer&type=signup`,
  );
  const panel = page.getByRole("dialog", { name: "로그인 · 기록" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("alert")).toContainText("공개 키");
  await expect(panel.getByRole("alert")).toContainText("secret API key");
});

test("내 기록 삭제: 확인 후 지우고 로그 파일도 지운다, 점수 확정된 기록은 지울 수 없다", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(STU);
  const flight = (id: string, started: string, final: unknown) => ({
    id,
    user_id: STU,
    kind: "practice",
    started_at: started,
    duration_s: 42,
    log_path: `${STU}/${id}.f32.gz`,
    auto_score: null,
    final_score: final,
  });
  fake.flights = [flight("f1", "2026-12-05T01:00:00Z", null), flight("f2", "2026-12-04T01:00:00Z", { pass: true })];
  await fake.attach(page);
  await openPanel(page, /김학생/);
  await page.getByRole("button", { name: "내 기록" }).click();
  const rows = page.locator("table.list tbody tr");
  await expect(rows).toHaveCount(2);
  // 확정된 기록(f2)에는 삭제 버튼이 없다
  await expect(page.getByRole("button", { name: /기록 삭제/ })).toHaveCount(1);

  await page.getByRole("button", { name: /기록 삭제/ }).click();
  const confirm = page.locator("tr.confirm-row");
  await expect(confirm).toContainText("되돌릴 수 없습니다");
  // 취소하면 아무것도 지우지 않는다
  await confirm.getByRole("button", { name: "취소" }).click();
  await expect(confirm).toHaveCount(0);
  expect(fake.deletedFlights).toEqual([]);

  await page.getByRole("button", { name: /기록 삭제/ }).click();
  await page.locator("tr.confirm-row").getByRole("button", { name: "삭제 확인" }).click();
  await expect(page.getByRole("status")).toHaveText("기록을 지웠습니다");
  await expect(rows).toHaveCount(1);
  expect(fake.deletedFlights).toEqual(["f1"]);
  expect(fake.removedFiles).toEqual([`${STU}/f1.f32.gz`]);
});

const mockFlight = (id: string, final: unknown) => ({
  id,
  user_id: STU,
  kind: "mock_exam",
  started_at: "2026-12-05T01:00:00Z",
  duration_s: 300,
  log_path: `${STU}/${id}.f32.gz`,
  auto_score: {
    max_skid_alt_m: 5.2,
    distance_m: 180,
    crashed: false,
    exam: {
      hover_pass: 8,
      hover_total: 8,
      hesitations: 1,
      stops: 0,
      heading_faults: 0,
      mode_faults: 0,
      hovers: [],
      moves: [],
    },
  },
  final_score: final,
  profiles: { display_name: "김학생" },
});

test("교수: 모의 평가 점수를 확정하고(합격·불합격·의견), 확정을 취소한다", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(PROF);
  fake.flights = [mockFlight("m1", null)];
  await fake.attach(page);
  await openPanel(page, /박교수/);
  await page.getByRole("button", { name: "반 관리" }).click();
  const row = page.locator("table.list tbody tr").first();
  await expect(row).toContainText("확정 전");
  await page.getByRole("button", { name: /점수 확정/ }).click();
  const form = page.getByRole("group", { name: "점수 확정" });
  // 자동 채점(서버 채점 전이면 화면 채점)을 보여 주고 합격을 기본으로 고른다
  await expect(form).toContainText("정지비행 8/8");
  await expect(form).toContainText("합격 기준 충족");
  await expect(form.getByRole("radio", { name: "합격", exact: true })).toBeChecked();
  await form.getByRole("radio", { name: "불합격" }).check();
  await form.getByRole("textbox", { name: /의견/ }).fill("비상착륙 속도가 느림");
  await form.getByRole("button", { name: "점수 확정" }).click();
  await expect(page.getByRole("status")).toHaveText("점수를 확정했습니다");
  await expect(row).toContainText("✗ 불합격");
  expect(fake.patchedFlights).toHaveLength(1);
  const [id, body] = fake.patchedFlights[0];
  expect(id).toBe("m1");
  // 누가·언제는 DB 트리거가 적으므로 보내지 않는다
  expect(Object.keys(body)).toEqual(["final_score"]);
  expect(body.final_score).toMatchObject({
    pass: false,
    hover_pass: 8,
    hover_total: 8,
    source: "browser",
    comment: "비상착륙 속도가 느림",
    by: "박교수",
  });

  // 다시 열면 확정한 값이 들어 있고, 확정을 취소할 수 있다
  await page.getByRole("button", { name: /점수 확정/ }).click();
  await expect(form.getByRole("radio", { name: "불합격" })).toBeChecked();
  await expect(form.getByRole("textbox", { name: /의견/ })).toHaveValue("비상착륙 속도가 느림");
  await form.getByRole("button", { name: "확정 취소" }).click();
  await expect(page.getByRole("status")).toHaveText("확정을 취소했습니다");
  await expect(row).toContainText("확정 전");
  expect(fake.patchedFlights[1][1]).toEqual({ final_score: null });
});

test("학생: 확정된 모의 평가의 결과와 교수 의견을 본다", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(STU);
  fake.flights = [
    mockFlight("m1", {
      pass: true,
      hover_pass: 8,
      hover_total: 8,
      source: "server",
      comment: "기수 유지 좋음",
      by: "박교수",
    }),
    mockFlight("m2", null),
  ];
  await fake.attach(page);
  await openPanel(page, /김학생/);
  await page.getByRole("button", { name: "내 기록" }).click();
  await expect(page.locator("table.list")).toContainText("✓ 합격");
  await expect(page.locator("table.list")).toContainText("확정 전");
  await expect(page.locator("tr.comment-row")).toHaveText("💬 박교수 교수님: 기수 유지 좋음");
  // 학생에게는 확정 버튼이 없고, 확정된 기록은 지울 수 없다
  await expect(page.getByRole("button", { name: /점수 확정/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /기록 삭제/ })).toHaveCount(1);
});

test("회차 진도: 로그인하면 이 PC와 DB의 진도를 합치고, 교수 반 현황에 회차 수가 보인다", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(STU);
  fake.progress = [{ user_id: STU, course: "ts-1jong", week_id: "w02", done_at: "2026-11-02T00:00:00.000Z" }];
  await page.addInitScript(() =>
    localStorage.setItem("du-drone-sim.curriculum.done", JSON.stringify({ w01: "2026-11-01T00:00:00.000Z" })),
  );
  await fake.attach(page);
  await page.goto("/");
  // 이 PC에만 있던 1회차를 DB에 올리고, DB에만 있던 2회차를 이 PC에 받는다
  await expect.poll(() => fake.progressUpserts.map((x) => x.week_id)).toEqual(["w01"]);
  expect(fake.progressUpserts[0]).toMatchObject({
    user_id: STU,
    course: "ts-1jong",
    done_at: "2026-11-01T00:00:00.000Z",
  });
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem("du-drone-sim.curriculum.done") ?? "{}"));
  expect(Object.keys(local).sort()).toEqual(["w01", "w02"]);
});

test("교수 반 현황: 학생별 마친 회차 수", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(PROF);
  fake.classMembers = [
    {
      class_id: "c1",
      user_id: STU,
      status: "approved",
      requested_at: "2026-03-02T00:00:00Z",
      profiles: { display_name: "김학생", student_no: "2024001" },
    },
  ];
  fake.progress = ["w01", "w02", "w03"].map((week_id) => ({
    user_id: STU,
    course: "ts-1jong",
    week_id,
    done_at: "2026-11-01T00:00:00Z",
  }));
  await fake.attach(page);
  await openPanel(page, /박교수/);
  await page.getByRole("button", { name: "반 관리" }).click();
  const overview = page.locator("table.class-overview");
  await expect(overview.locator("thead")).toContainText("회차");
  await expect(overview.locator("tbody tr").first()).toContainText("3/15");
});

test("교수 반 현황: 학생별 조립·정비 평가 결과", async ({ page, errors }) => {
  void errors;
  const fake = new FakeSupabase(PROF);
  fake.classMembers = [
    {
      class_id: "c1",
      user_id: STU,
      status: "approved",
      requested_at: "2026-03-02T00:00:00Z",
      profiles: { display_name: "김학생", student_no: "2024001" },
    },
  ];
  fake.assessments = [
    { user_id: STU, kind: "assembly", mode: "eval", score: 62, passed: false },
    { user_id: STU, kind: "assembly", mode: "eval", score: 85, passed: true },
    { user_id: STU, kind: "assembly", mode: "practice", score: 99, passed: true },
    { user_id: STU, kind: "maintenance", mode: "eval", score: 95, passed: true },
  ];
  await fake.attach(page);
  await openPanel(page, /박교수/);
  await page.getByRole("button", { name: "반 관리" }).click();
  const overview = page.locator("table.class-overview");
  await expect(overview.locator("thead")).toContainText("조립 평가");
  await expect(overview.locator("tbody tr").first()).toContainText("1/2 · 85점");
  await expect(overview.locator("thead")).toContainText("정비 평가");
  await expect(overview.locator("tbody tr").first()).toContainText("1/1 · 95점");
});
