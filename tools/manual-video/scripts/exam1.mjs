import { banner, menu, tidy } from "./common.mjs";

export default {
  id: "exam1",
  title: "1종 실기시험",
  subtitle: "실기시험 코스 익히기부터 모의 평가까지",
  async run(v) {
    const p = v.page;
    await v.pick("1종 실기시험");
    await v.roll();
    await v.say(
      "1종 실기시험 연습장입니다. 실제 시험장과 같은 자리에 이착륙장과 A부터 F까지 지점이 있습니다.",
    );
    await v.point(
      p.locator(".panel.hud"),
      "왼쪽 아래 상태 정보에서 고도와 속도, 바람, 비행 모드를 확인합니다.",
    );
    await v.point(
      v.btn("🎮 조종기"),
      v.tx(
        "조종기를 연결했다면 이 버튼에서 스틱을 맞춥니다. 조종기가 없어도 키보드로 연습할 수 있습니다.",
        "조종기를 연결하고 이 버튼에서 스틱이 맞게 움직이는지 봅니다. 비행 모드 같은 기능을 쓸 스위치도 여기에서 배정합니다.",
      ),
    );
    await v.say(
      "비행 전에는 기체부터 점검합니다. 기체 점검을 누르면 살펴볼 곳을 가까이 보여 줍니다.",
      () => v.click(v.btn("🔍 기체 점검")),
    );
    const ins = v.dlg("비행 전 기체 점검");
    await v.say(
      "문제가 없으면 이상 무를 누르고 구호를 외칩니다. 이상이 보이면 불량을 누르고, 조치한 다음 수리를 누르세요.",
      async () => {
        for (let i = 0; i < 3; i++) {
          await v.click(ins.getByRole("button", { name: "✓ 이상 무" }));
          await v.wait(1.1);
        }
      },
    );
    await v.cut();
    await ins
      .getByRole("button", { name: /닫기|그만/ })
      .first()
      .click();
    await v.btn("GPS", true).first().click();
    await v.wait(1);
    await tidy(v, { hud: false });
    await v.roll();
    await v.say(
      v.tx(
        "E 키를 눌러 시동을 겁니다. 조종기로는 두 스틱을 아래 안쪽으로 모아 0.5초 동안 유지합니다.",
        "두 스틱을 아래 안쪽으로 모아 0.5초 동안 유지하면 시동이 걸립니다. 걸리면 두 스틱을 가운데로 돌립니다.",
      ),
      () => v.key("KeyE", "E", 0.15, "시동"),
    );
    await v.say(
      v.tx(
        "W는 상승, S는 하강입니다. 시험의 기준고도인 4미터 근처까지 올려 보세요.",
        "왼쪽 스틱을 올리면 상승, 내리면 하강입니다. 시험의 기준고도인 4미터 근처까지 올리고 가운데에 두면 멈춥니다.",
      ),
      async () => {
        await v.key("KeyW", "W", 2.6, "상승");
      },
    );
    await v.say(
      v.tx(
        "방향키로 앞뒤와 좌우로 움직이고, A와 D로 기수를 돌립니다.",
        "오른쪽 스틱으로 앞뒤와 좌우로 움직이고, 왼쪽 스틱을 좌우로 밀어 기수를 돌립니다. 조금만 밀어도 충분합니다.",
      ),
      async () => {
        await v.key("ArrowUp", "↑", 1.2, "앞으로");
        await v.key("ArrowRight", "→", 1, "오른쪽으로");
        await v.key("ArrowLeft", "←", 1, "왼쪽으로");
        await v.key("KeyD", "D", 1, "기수 오른쪽");
        await v.key("KeyA", "A", 1, "기수 왼쪽");
      },
    );
    await v.say(
      v.tx(
        "G 키를 누르면 자세모드로 바뀝니다. 자세모드에서는 스틱을 놓아도 기체가 조금씩 흘러가니 위치를 계속 수정해야 합니다.",
        "비행 모드 스위치를 내리면 자세모드로 바뀝니다. 자세모드에서는 스틱을 놓아도 기체가 조금씩 흘러가니 위치를 계속 수정해야 합니다.",
      ),
      async () => {
        await v.key("KeyG", "G", 0.15, "GPS ↔ 자세모드");
        await v.key("ArrowDown", "↓", 0.5, "뒤로 살짝");
      },
    );
    await v.cut();
    await menu(v);
    await v.btn("이착륙장으로 리셋").click();
    await v.wait(1.5);
    await v.roll();
    await v.say(
      "코스가 낯설면 데모 비행을 보세요. 시험 순서대로 비행하면서 구호와 스틱 조작을 함께 보여 줍니다.",
      () => v.click(v.btn("▶ 데모 비행")),
    );
    await v.cut();
    await tidy(v, { hud: true });
    await v.until(async () =>
      /상승|정지|호버/.test(await banner(v).textContent()),
    );
    await v.roll();
    await v.point(
      banner(v),
      "안내 창에는 지금 하는 기동과 구호, 조종기 스틱의 움직임이 나옵니다.",
    );
    await v.fast(6);
    await v.say(
      "노란 선은 기준 경로이고, 둘레의 표시는 벗어나면 안 되는 허용 범위입니다. 어디에서 멈추고 도는지 눈으로 익히세요.",
    );
    await v.say(
      "데모는 공중 정지비행, 직진과 후진, 삼각비행, 원주비행 순서로 이어집니다.",
      () => v.wait(9),
    );
    await v.cut();
    await v.fast(1);
    await menu(v);
    await v.btn("■ 데모 중지").first().click();
    await v.wait(1);
    await v.roll();
    await v.say(
      "혼자 비행할 때는 가이드 비행이 좋습니다. 할 일을 한 단계씩 알려 주고, 벗어나면 바로잡아 줍니다.",
      () => v.click(v.btn("🧑‍🏫 가이드 비행")),
    );
    const g = v.dlg("가이드 비행 시작");
    await v.say("연습할 기동을 고르고 시작을 누르면 됩니다.", () => v.ring(g));
    await v.ring(null);
    await v.cut();
    await p.keyboard.press("Escape");
    if (await g.isVisible())
      await g
        .getByRole("button", { name: /취소|닫기/ })
        .first()
        .click();
    await v.roll();
    await v.say(
      "준비가 되면 모의 평가를 봅니다. 평가 중에는 도움 표시가 꺼지고, 끝나면 자동으로 채점됩니다.",
      () => v.click(v.btn("📝 모의 평가")),
    );
    await v.point(
      v.dlg("모의 평가 시작"),
      "비행 전 점검부터 비행 후 점검까지 실제 시험 순서대로 진행하세요. 추락하면 바로 실격입니다.",
    );
    await v.cut();
    await p.keyboard.press("Escape");
    const c = v.dlg("모의 평가 시작");
    if (await c.isVisible())
      await c
        .getByRole("button", { name: /취소|닫기/ })
        .first()
        .click();
    await v.roll();
    await v.say(
      "회차별 과정을 열면 15회차로 나눈 연습이 있습니다. 시동 걸기부터 시작해 기말 모의 평가로 끝납니다.",
      () => v.click(v.btn("📚 회차별 과정")),
    );
    await v.say(
      "데모를 먼저 보고, 단계별 연습을 눌러 차례로 따라 해 보세요.",
      () => v.ring(p.locator(".cur-actions")),
    );
    await v.ring(null);
  },
};
