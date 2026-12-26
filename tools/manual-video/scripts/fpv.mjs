import { banner, menu, outro, tidy } from "./common.mjs";

export default {
  id: "fpv",
  title: "FPV 비행",
  subtitle: "카메라 화면만 보고 게이트 통과하기",
  async run(v) {
    const p = v.page;
    const osd = p.getByLabel("FPV 화면 정보");
    await v.pick("FPV 비행");
    await v.roll();
    await v.say(
      "FPV 비행 연습장입니다. 드론에 달린 카메라 화면만 보고 게이트를 차례로 통과합니다.",
    );
    await v.say(
      "M 키로 메뉴를 숨기고, 왼쪽 아래 상태 정보 창을 접으면 카메라 화면이 커집니다.",
      async () => {
        await v.key("KeyM", "M", 0.15, "메뉴 숨기기");
        await v.click(p.locator(".panel.hud button").first());
      },
    );
    await v.cut();
    await tidy(v);
    await v.wait(2);
    await v.roll();
    await v.point(
      p.locator(".fpv-bezel"),
      "이 화면이 고글에 보이는 모습입니다. 위에는 랩 시간과 다음 게이트, 아래에는 배터리와 속도, 높이가 나옵니다.",
    );
    await v.say(
      "E 키로 시동을 걸고, W 키를 1초쯤 눌러 게이트 가운데 높이까지 띄웁니다.",
      async () => {
        // GPS가 없어 떠 있으면 흘러가므로, 말이 끝날 즈음 띄워 바로 앞으로 간다
        await v.wait(4);
        await v.key("KeyE", "E", 0.15, "시동");
        await v.wait(0.6);
        await v.key("KeyW", "W", 1, "상승");
      },
    );
    await v.say(
      "위쪽 화살표로 앞으로 나아가면 출발 게이트를 지나면서 시간을 재기 시작합니다.",
      async () => {
        await v.key("ArrowUp", "↑", 1.3, "전진");
        await v.wait(0.8);
        await v.key("ArrowDown", "↓", 0.6, "감속");
      },
    );
    if (!(await osd.textContent()).includes("랩 1"))
      throw new Error("출발 게이트를 지나지 못함");
    await v.say(
      "다음 게이트는 초록색으로 보입니다. A와 D로 기수를 돌려 게이트를 화면 가운데에 두세요.",
      async () => {
        await v.key("KeyD", "D", 0.7, "오른쪽으로 돌기");
      },
    );
    await v.cut();
    await menu(v);
    await v.btn("출발점으로 리셋").click();
    await v.wait(2);
    await v.roll();
    await v.say("코스 데모를 켜면 어떤 길로 돌아야 하는지 보여 줍니다.", () =>
      v.click(v.btn("▶ 코스 데모")),
    );
    await v.cut();
    await tidy(v, { map: true });
    await v.until(async () => (await osd.textContent()).includes("랩 1"));
    await v.roll();
    await v.say(
      "게이트를 지난 뒤에 도는 것이 아니라, 지나기 전부터 다음 게이트를 보고 돌기 시작합니다.",
      () => v.wait(9),
    );
    await v.say(
      "게이트 앞에서 멈추지 말고 선을 그리듯 이어서 나는 것이 요령입니다.",
      () => v.wait(8),
    );
    await v.cut();
    await menu(v);
    const stop = v.btn(/데모 멈추기|데모 중지/).first();
    if (await stop.isVisible()) await stop.click();
    await v.wait(1);
    await v.roll();
    await v.say(
      "앵글 모드에서는 스틱을 놓으면 기체가 수평으로 돌아옵니다. 처음에는 앵글 모드로 연습하세요.",
      () => v.ring(v.btn("앵글", true)),
    );
    await v.ring(null);
    await v.say(
      "아크로 모드는 스틱을 놓아도 기울기가 그대로 남습니다. 높이를 넉넉히 두고, 위험하면 G 키를 눌러 앵글로 돌아오세요.",
      async () => {
        await v.click(v.btn("아크로", true));
        await v.wait(2.5);
        await v.key("KeyG", "G", 0.15, "앵글로");
      },
    );
    await v.say(
      "코스 버튼에서 입문부터 고급까지 고를 수 있고, 나만의 코스도 만들 수 있습니다.",
      () => v.click(v.btn(/🏁 코스/)),
    );
    await v.wait(1.2);
    await v.cut();
    await v
      .dlg("FPV 코스 고르기")
      .getByRole("button", { name: "닫기" })
      .click();
    await v.roll();
    await v.point(
      v.btn("👻 고스트"),
      "고스트를 켜 두면 내 최고 기록이 반투명한 드론으로 함께 납니다. 어디에서 늦는지 비교해 보세요.",
    );
    await outro(
      v,
      "회차별 과정은 10회차입니다. 처음에는 시간보다 부딪히지 않는 것을 목표로 하세요.",
    );
  },
};
