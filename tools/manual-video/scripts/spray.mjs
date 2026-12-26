import { banner, menu, outro, tidy } from "./common.mjs";

export default {
  id: "spray",
  title: "방제 실무",
  subtitle: "논에 약제를 고르게 뿌리기",
  async run(v) {
    const p = v.page;
    const set = v.dlg("방제 설정");
    const hud = p.locator(".panel.hud");
    await v.pick("방제 실무");
    await v.roll();
    await v.say(
      "방제 실무 연습장입니다. 0.3헥타르 논에 약제를 고르게 살포하는 연습을 합니다.",
    );
    await v.point(
      set,
      "처음에 방제 설정 창이 열립니다. 목표 살포량과 비행 속도를 정하면 필요한 유량을 계산해 줍니다.",
    );
    await v.say(
      "유량 적용을 누르고, 약액을 10리터 채웁니다. 가득 채우면 기체가 10킬로그램 무거워집니다.",
      async () => {
        await v.click(set.getByRole("button", { name: "유량 적용" }));
        await v.click(set.getByRole("button", { name: /약액 채우기/ }));
      },
    );
    await v.say(
      "창을 닫고 상태 정보에서 약액과 유량, 작물 위 높이를 확인하세요.",
      async () => {
        await v.click(set.getByRole("button", { name: "닫기" }));
        await v.ring(hud);
      },
    );
    await v.ring(null);
    await v.cut();
    await v.btn("따라가기", true).click();
    await tidy(v, { hud: false });
    await v.wait(1);
    await v.roll();
    await v.say(
      v.tx(
        "시동을 걸고 작물 위 2에서 3미터까지 올라갑니다. 너무 높으면 약이 바람에 날립니다.",
        "두 스틱을 아래 안쪽으로 모아 시동을 걸고, 왼쪽 스틱을 올려 작물 위 2에서 3미터까지 올라갑니다. 너무 높으면 약이 바람에 날립니다.",
      ),
      async () => {
        await v.key("KeyE", "E", 0.15, "시동");
        await v.wait(0.8);
        await v.key("KeyW", "W", v.rc ? 2.1 : 2.6, "상승");
      },
    );
    await v.say(
      v.tx(
        "앞으로 가서 논 안으로 들어간 다음 F 키로 살포를 켭니다. 멈추거나 돌 때는 다시 눌러 끕니다.",
        "오른쪽 스틱을 앞으로 밉니다. 논 안으로 들어가면 살포 스위치를 켭니다. 멈추거나 돌 때는 스위치를 끕니다. 스위치는 조종기 창에서 배정합니다.",
      ),
      async () => {
        // 논은 이착륙장에서 8m 앞부터다. 멈추지 않고 지나며 켜고 끈다
        await v.forward(true, "논 안까지 전진");
        await v.wait(5);
        await v.key("KeyF", "F", 0.15, "살포 켜기");
        await v.forward(true, "일정한 속도로");
        await v.wait(1.5);
        if (/밖에서 뿌리고/.test(await hud.textContent()))
          throw new Error("논 밖에서 살포를 켬");
        const h = Number(/작물 위 ([\d.]+)/.exec(await hud.textContent())?.[1]);
        if (!(h >= 2 && h <= 3))
          throw new Error(`작물 위 높이가 기준 밖: ${h}m`);
        await v.wait(3.5);
        await v.key("KeyF", "F", 0.15, "살포 끄기");
        await v.forward(false);
      },
    );
    await v.point(
      p.getByLabel("연습장 미니맵"),
      "살포한 자리는 색으로 남습니다. 초록은 적정, 파랑은 부족, 노랑과 빨강은 과다 살포한 곳입니다.",
    );
    await v.cut();
    await menu(v);
    await v.roll();
    await v.say(
      "이번에는 논 전체를 왕복하는 데모를 보겠습니다. 회차별 과정에서 평행 왕복 살포를 고릅니다.",
      async () => {
        await v.week("평행 왕복 살포");
        await v.click(
          p.locator(".cur-actions button", { hasText: "데모 보기" }),
        );
      },
    );
    await v.cut();
    await tidy(v, { hud: false });
    await v.until(async () => (await hud.textContent()).includes("살포 중"));
    await v.roll();
    await v.say(
      v.tx(
        "한 줄을 살포하면 살포를 끄고, 살포폭인 5미터만큼 옆으로 옮겨 되돌아옵니다.",
        "한 줄을 살포하면 살포 스위치를 끄고, 오른쪽 스틱을 옆으로 밉니다. 살포폭인 5미터만큼 옮긴 뒤 되돌아옵니다.",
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
      "위에서 보기로 바꾸면 줄 간격이 잘 보입니다. 간격이 넓으면 누락된 줄이 생기고, 좁으면 겹쳐서 과다 살포됩니다.",
      () => v.wait(12),
    );
    await v.cut();
    await v.fast(1);
    await v.until(
      async () =>
        !(await hud.textContent()).includes("살포 중") &&
        /착륙|이착륙장/.test(
          (await banner(v).textContent({ timeout: 2000 })) ?? "",
        ),
      600,
    );
    await menu(v);
    const stop = v.btn("■ 데모 중지").first();
    if (await stop.isVisible()) await stop.click();
    await v.wait(1);
    await v.roll();
    await v.say("살포를 마치면 살포 결과를 엽니다.", () =>
      v.click(v.btn("📊 살포 결과")),
    );
    await v.point(
      v.dlg("살포 결과"),
      "적정하게 살포한 면적과 누락된 면적, 논 밖으로 날아간 양을 보고 다음 비행에서 개선할 점을 찾습니다.",
    );
    await v.cut();
    await v
      .dlg("살포 결과")
      .getByRole("button", { name: /닫기/ })
      .first()
      .click();
    await v.roll();
    await v.say(
      "작업 계획에서는 줄 방향과 간격, 속도를 정해 자동으로 방제할 수 있습니다. 자동 비행 중에도 기체에서 눈을 떼지 마세요.",
      async () => {
        await v.click(v.btn("🧭 작업 계획"));
        await v.ring(v.dlg("작업 계획"));
      },
    );
    await v.ring(null);
    await v.cut();
    await v.dlg("작업 계획").getByRole("button", { name: "닫기" }).click();
    await v.roll();
    await outro(
      v,
      "회차별 과정은 모두 18회차입니다. 약량 계산과 바람 판단, 자동 비행, 계단식 논까지 다룹니다.",
    );
  },
};
