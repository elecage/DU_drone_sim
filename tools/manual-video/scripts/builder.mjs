export default {
  id: "builder",
  title: "드론 조립",
  subtitle: "부품 고르기, 조립, 배선, 모터 시험",
  async run(v) {
    const p = v.page;
    await v.pick("1종 실기시험");
    await v.roll();
    await v.say(
      "드론을 직접 조립해 보는 방법입니다. 왼쪽 위의 드론 만들기를 누르세요.",
      () => v.click(v.btn("🛠 드론 만들기")),
    );
    const d = v.dlg("드론 만들기");
    const ok = d.locator(".builder-status");
    await v.cut();
    await ok.filter({ hasText: "비행할 수 있습니다" }).waitFor();
    await d.getByLabel("기체 이름").fill("실습기");
    await v.roll();
    await v.say(
      "먼저 만들 기체의 종류를 고르고, 모터와 변속기, 배터리 같은 부품을 정합니다.",
    );
    await v.point(
      ok,
      "부품이 서로 맞는지, 이 조합으로 비행할 수 있는지는 여기에 바로 나옵니다.",
    );
    await v.say("다 골랐으면 바로 조립하기를 누릅니다.", () =>
      v.click(d.getByRole("button", { name: "🔧 바로 조립하기" })),
    );
    const wb = v.dlg("조립 작업대");
    await v.say(
      "처음이라면 연습 모드로 시작하세요. 안내와 적정 범위를 보면서 조립합니다.",
      () => v.click(wb.getByRole("button", { name: /연습 모드/ })),
    );
    const tray = wb.getByRole("list", { name: "부품함" });
    const tools = wb.getByRole("toolbar", { name: "공구함" });
    await v.point(
      tray,
      "왼쪽은 부품함입니다. 부품을 끌어다 가운데 작업대에 놓습니다.",
    );
    await v.point(
      tools,
      "아래는 공구함입니다. 나사와 납땜에 맞는 공구를 골라 듭니다.",
    );
    const part = (re) => wb.getByRole("listitem", { name: re });
    const slot = (s) => wb.locator(`[data-slot*="${s}"]`).first();
    await v.say("아래판부터 놓습니다. 순서를 어기면 실수로 기록됩니다.", () =>
      v.drag(part(/^아래판/), slot("bench")),
    );
    await v.say(
      "나사를 조이려면 토크 드라이버를 들고, 나사산에 고정제를 바릅니다. 고정제가 없으면 진동에 풀립니다.",
      async () => {
        await v.click(tools.getByRole("button", { name: "토크 드라이버" }));
        await v.click(wb.getByLabel(/고정제/));
      },
    );
    const hold = wb.getByRole("button", { name: "꾹 눌러 조이기" });
    const turn = async () => {
      await v.click(hold, 1.45);
      await v.click(wb.getByRole("button", { name: /다음 나사로|공구 떼기/ }));
    };
    await v.say(
      "나사를 꾹 누르고 있으면 조여집니다. 바늘이 초록 범위에 들어왔을 때 손을 떼세요.",
      turn,
    );
    const rest = wb.getByRole("button", {
      name: /^나머지 \d+개도 같은 토크로/,
    });
    await v.say(
      "두 개를 제대로 조이면 나머지는 같은 토크로 한 번에 조일 수 있습니다.",
      async () => {
        await turn();
        if (await rest.isVisible()) await v.click(rest);
      },
    );
    await v.say(
      "이번에는 모터입니다. 회전 방향이 두 가지이니 너트 색을 보고, 화면에 표시된 자리에 놓습니다.",
      () => v.drag(part(/^모터 ↺/), slot("motor0")),
    );
    await v.say(
      "나사 길이도 맞아야 합니다. 너무 길면 모터 속 코일에 닿아 합선됩니다.",
      () => v.ring(wb.locator(".builder-report")),
    );
    await v.ring(null);
    await v.say("일부러 고정제를 바르지 않고 조여 보겠습니다.", async () => {
      await v.click(wb.getByRole("button", { name: "6 mm" }));
      await v.click(tools.getByRole("button", { name: "토크 드라이버" }));
    });
    await v.cut();
    const g = wb.getByLabel(/고정제/);
    if (await g.isChecked()) await g.uncheck();
    for (let i = 0; i < 6 && (await hold.isVisible().catch(() => false)); i++) {
      if (await rest.isVisible()) {
        await rest.click();
        break;
      }
      const b = await v.at(hold);
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await p.mouse.down();
      await v.wait(1.05);
      await p.mouse.up();
      await wb.getByRole("button", { name: /다음 나사로|공구 떼기/ }).click();
    }
    await v.wait(1);
    await v.roll();
    const more = wb.getByRole("button", { name: /실수 \d+.*목록 보기/ });
    await v.say(
      "위쪽에 실수가 표시됐습니다. 누르면 무엇을 잘못했는지 볼 수 있습니다.",
      () => v.click(more),
    );
    const list = wb.getByRole("region", { name: "지금까지 한 실수" });
    await v.point(
      list,
      "조립 결함은 이 작업 다시 하기를 눌러 수정할 수 있습니다. 제대로 다시 하면 목록에서 빠집니다.",
    );
    await v.say("다시 하기를 누르면 그 작업의 처음으로 돌아갑니다.", () =>
      v.click(list.getByRole("button", { name: /이 작업 다시 하기/ }).first()),
    );
    await v.cut();
    await wb.getByRole("button", { name: "닫기" }).click();
    const force = wb.getByRole("button", { name: "그래도 닫기" });
    if (await force.isVisible().catch(() => false)) await force.click();
    await d
      .getByRole("button", { name: /조립하기/ })
      .first()
      .click();
    await v.wait(1);
    await v.roll();
    await v.say(
      "배선만 따로 연습할 수도 있습니다. 배선만 연습을 누르면 기체 조립과 납땜이 끝난 기체가 나옵니다.",
      () => v.click(wb.getByRole("button", { name: /배선만 연습/ })),
    );
    await v.say("전원 모듈을 기체에 놓습니다.", () =>
      v.drag(part(/^전원 모듈/), slot("xt")),
    );
    await v.say(
      "커넥터를 끌어 포트에 꽂습니다. 모양이 다른 포트에는 들어가지 않습니다. 전원 모듈은 파워 1에 꽂으세요.",
      async () => {
        await v.drag(
          wb.locator('[data-end="pm"]'),
          wb.locator('[data-socket="port:POWER1"]'),
        );
        await v.wait(1);
      },
    );
    await v.say("꽂았으면 꽂은 대로 끝내기를 누릅니다.", () =>
      v.click(wb.getByRole("button", { name: "꽂은 대로 끝내기" })),
    );
    await v.say(
      "변속기 신호선은 모터 번호에 맞는 출력에 꽂습니다. 번호가 바뀌면 이륙하자마자 뒤집힙니다.",
      async () => {
        await v.click(tools.getByRole("button", { name: "손끝·눈" }));
        await v.click(slot("fcout"));
      },
    );
    await v.say(
      "앞 오른쪽 모터는 메인 1번입니다. 흰색 신호선이 위쪽 줄로 가야 합니다.",
      async () => {
        await v.drag(
          wb.locator('[data-end="esc0"]'),
          wb.locator('[data-socket="out:main:0"]'),
        );
        await v.wait(1);
      },
    );
    // 나머지 배선은 찍지 않고 마친다
    await v.cut();
    const lead = async (pos) => {
      const li = wb.locator("li", { hasText: `${pos}(` });
      if ((await li.textContent()).includes("뒤집힘"))
        await li.getByRole("button", { name: `${pos} 리드 뒤집기` }).click();
    };
    await lead("앞 오른쪽");
    for (const [pos, i, n] of [
      ["뒤 왼쪽", 2, 1],
      ["앞 왼쪽", 3, 2],
      ["뒤 오른쪽", 1, 3],
    ]) {
      await v.drag(
        wb.locator(`[data-end="esc${i}"]`),
        wb.locator(`[data-socket="out:main:${n}"]`),
      );
      await lead(pos);
    }
    await wb.getByRole("button", { name: "꽂은 대로 끝내기" }).click();
    await v.drag(part(/^수신기/), slot("rx"));
    await wb.getByRole("button", { name: /^SBUS/ }).click();
    await wb
      .getByRole("button", { name: "수신기 3핀 서보 케이블", exact: true })
      .press("Enter");
    await wb.getByRole("button", { name: "포트 RC IN" }).press("Enter");
    await wb.getByRole("button", { name: "배선 끝" }).click();
    await v.drag(part(/^GPS/), slot("gps"));
    await v.drag(
      wb.locator('[data-end="plug"]'),
      wb.locator('[data-socket="port:GPS1"]'),
    );
    await wb.getByRole("button", { name: "꽂은 대로 끝내기" }).click();
    await wb.locator(".builder-status").filter({ hasText: /합격/ }).waitFor();
    await v.roll();
    await v.point(
      wb.locator(".builder-report"),
      "작업을 모두 마치면 결과가 나옵니다. 남은 결함이 있으면 이유와 함께 알려 줍니다.",
    );
    await v.cut();
    await wb.getByRole("button", { name: /기체에 남기기/ }).click();
    await v.wait(1);
    const setup = v.dlg("비행제어기 설정");
    const motor = (n) =>
      setup.locator(".row", { hasText: `모터 ${n}(MAIN ${n})` });
    const openSetup = d.getByRole("button", { name: "⚙ 설정·시험" }).first();
    const spin = (n) => motor(n).getByRole("button", { name: "돌려 보기" });
    const flip = (n) => motor(n).getByRole("button", { name: "방향 뒤집기" });
    const right = async (n) =>
      /↻ 시계 방향으로 돎 \(맞는 방향 ↻|↺ 반시계 방향으로 돎 \(맞는 방향 ↺/.test(
        await motor(n).textContent(),
      );
    // 모터가 거꾸로 달리는지는 기체마다 다르다: 고치는 모습을 보이려고 1번은 늘 거꾸로 둔다
    await openSetup.click();
    await setup.getByRole("tab", { name: "모터 시험" }).click();
    await spin(1).click();
    if (await right(1)) await flip(1).click();
    if (await right(1)) throw new Error("모터 1번을 거꾸로 두지 못함");
    await setup.getByRole("button", { name: /설정 저장/ }).click();
    if (await setup.isVisible())
      await setup.getByRole("button", { name: "닫기" }).click();
    await setup.waitFor({ state: "hidden" });
    await v.roll();
    await v.say(
      "마지막으로 설정과 시험을 엽니다. 센서와 조종기를 맞추고 모터를 확인하는 곳입니다.",
      () => v.click(openSetup),
    );
    await v.say(
      "모터 시험에서 모터를 하나씩 돌려 순서와 방향이 맞는지 봅니다. 실제로 할 때는 프로펠러를 반드시 빼고 하세요.",
      async () => {
        await v.click(setup.getByRole("tab", { name: "모터 시험" }));
        await v.click(spin(1));
        await v.wait(1.5);
      },
    );
    await v.say(
      "지금처럼 맞는 방향과 반대로 돌면 방향 뒤집기를 누르고, 다시 돌려서 확인합니다.",
      async () => {
        await v.click(flip(1));
        await v.wait(0.6);
        await v.click(spin(1));
        if (!(await right(1))) throw new Error("모터 1번 방향이 고쳐지지 않음");
      },
    );
    await v.say(
      "연습 모드로 익숙해지면 평가 모드에 도전하세요. 안내 없이 조립하고, 끝나면 채점 결과가 나옵니다.",
    );
  },
};
