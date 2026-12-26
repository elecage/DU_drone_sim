import { banner, demo, menu, outro, tidy } from "./common.mjs";

export default {
  id: "forest",
  title: "산림 방제",
  subtitle: "산비탈 소나무림을 등고선 따라 방제하기",
  async run(v) {
    const p = v.page;
    const set = v.dlg("방제 설정");
    const hud = p.locator(".panel.hud");
    await v.pick("산림 방제");
    await v.roll();
    await v.say(
      "산림 방제 연습장입니다. 산비탈의 소나무림에 재선충병 약제를 살포하는 연습을 합니다.",
    );
    await v.say(
      "방제 설정에서 유량을 적용하고 약액을 채웁니다. 산림에서는 살포폭이 8미터입니다.",
      async () => {
        await v.click(set.getByRole("button", { name: "유량 적용" }));
        await v.click(set.getByRole("button", { name: /약액 채우기/ }));
        await v.click(set.getByRole("button", { name: "닫기" }));
      },
    );
    await v.point(
      p.getByLabel("연습장 미니맵"),
      "흰 네모가 방제할 숲이고, 주황색 점선은 마을과 양봉장처럼 약이 닿으면 안 되는 곳입니다.",
    );
    await v.say(
      "산에서는 나무에 가려 기체가 잘 안 보입니다. 연습할 때는 따라가기 시점으로 바꾸세요.",
      () => v.click(v.btn("따라가기", true)),
    );
    await v.cut();
    await tidy(v, { hud: false });
    await v.wait(1);
    await v.roll();
    await v.say(
      v.tx(
        "시동을 걸고 똑바로 올라갑니다. 앞으로 가기 전에 나무보다 높이 올라가야 합니다.",
        "두 스틱을 아래 안쪽으로 모아 시동을 걸고, 왼쪽 스틱을 올려 똑바로 올라갑니다. 앞으로 가기 전에 나무보다 높이 올라가야 합니다.",
      ),
      async () => {
        await v.key("KeyE", "E", 0.15, "시동");
        await v.wait(0.8);
        await v.fast(3); // 나무(20m쯤)보다 높이 올라가려면 오래 걸린다
        await v.key("KeyW", "W", 6, "나무보다 높이");
        await v.fast(1);
      },
    );
    await v.point(
      hud,
      "상태 정보의 수관 위 높이를 보세요. 수관은 나무 꼭대기를 말합니다. 여기에서 3에서 5미터 위를 지켜야 합니다.",
    );
    await v.cut();
    await menu(v);
    await v.roll();
    await v.say(
      "데모로 등고선 비행을 보겠습니다. 전면 방제 회차를 고르고 데모 보기를 누릅니다.",
      () => demo(v, "전면 방제: 등고선"),
    );
    await v.cut();
    await tidy(v, { hud: false });
    await v.until(
      async () => (await hud.textContent()).includes("살포 중"),
      400,
    );
    await v.roll();
    await v.say(
      v.tx(
        "비탈에서는 높이가 같은 선, 곧 등고선을 따라 옆으로 비행합니다. 그래야 고도가 거의 바뀌지 않습니다.",
        "비탈에서는 높이가 같은 선, 곧 등고선을 따라 옆으로 비행합니다. 오른쪽 스틱을 옆으로 밀고, 왼쪽 스틱은 높이를 수정할 때만 씁니다.",
      ),
    );
    await v.fast(4);
    await v.say(
      v.tx(
        "줄은 아래쪽부터 시작해 위로 올라갑니다. 다음 줄로 옮길 때는 땅이 높아진 만큼 함께 올라가세요.",
        "다음 줄로 옮길 때는 살포 스위치를 끄고, 오른쪽 스틱을 앞으로 밀면서 왼쪽 스틱을 함께 올립니다. 땅이 높아진 만큼 올라가야 합니다.",
      ),
      () => v.ring(banner(v)),
    );
    await v.ring(null);
    await v.cut();
    await menu(v);
    await v.btn("위에서", true).click();
    await tidy(v, { hud: false });
    await v.fast(6);
    await v.roll();
    await v.say(
      "위에서 보면 줄마다 약제가 고르게 살포되는 모습이 보입니다. 비탈을 위아래로 오르내리며 살포하면 이렇게 고르게 나오지 않습니다.",
      () => v.wait(12),
    );
    await v.cut();
    await v.fast(1);
    await v.until(
      async () =>
        !(await hud.textContent()).includes("살포 중") &&
        /착륙|이착륙장|돌아/.test(
          (await banner(v).textContent({ timeout: 2000 })) ?? "",
        ),
      900,
    );
    await menu(v);
    const stop = v.btn("■ 데모 중지").first();
    if (await stop.isVisible()) await stop.click();
    await v.wait(1);
    await v.roll();
    await v.say("끝나면 살포 결과를 엽니다.", () =>
      v.click(v.btn("📊 살포 결과")),
    );
    const r = v.dlg("살포 결과");
    await v.point(
      r,
      "적정 면적과 함께, 민감한 곳으로 날아간 양과 조종자와 기체 사이의 거리도 확인합니다.",
    );
    await v.cut();
    await r.getByRole("button", { name: /닫기/ }).first().click();
    await v.roll();
    await outro(
      v,
      "회차별 과정은 8회차입니다. 작업해도 되는 날인지 판단하는 문제와 약량 계산도 들어 있습니다.",
    );
  },
};
