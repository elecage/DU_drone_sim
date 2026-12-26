import { banner, demo, menu, outro, tidy } from "./common.mjs";

export default {
  id: "search",
  title: "수색·구조",
  subtitle: "카메라 화면으로 실종자를 찾아 보고하기",
  storage: { "du-drone-sim.search.random": "0" },
  async run(v) {
    const p = v.page;
    const bar = p.getByLabel("수색 상태", { exact: true });
    const pip = p.getByLabel("짐벌 카메라 화면");
    await v.pick("수색·구조");
    await v.roll();
    await v.say(
      "수색·구조 과정입니다. 강이나 산, 갯벌에서 실종자를 찾아 위치를 보고하고 구조 물품을 전달합니다.",
    );
    await v.say(
      "수색도 드론을 밖에서 보며 하지 않습니다. 카메라에 비친 화면으로 찾습니다. 위쪽 메뉴에서 FPV를 누르세요.",
      () => v.click(v.btn("FPV", true)),
    );
    await v.cut();
    await tidy(v, { map: true });
    await v.wait(2);
    await v.roll();
    await v.point(
      p.locator(".fpv-bezel"),
      "가운데 화면은 드론 앞쪽 카메라입니다. 나무와 비탈을 피해 비행할 길을 봅니다.",
    );
    await v.point(
      pip,
      "옆의 짐벌 카메라는 지면을 살피는 화면입니다. 실종자는 이 화면으로 찾습니다.",
    );
    await v.point(
      bar,
      "왼쪽 위에는 본 면적과 찾은 사람 수, 지면 위 높이, 배터리가 나옵니다.",
    );
    await v.say(
      v.tx(
        "시동을 걸고 나무보다 높이 올라갑니다. 강 둔치의 나무는 16미터쯤 됩니다.",
        "두 스틱을 아래 안쪽으로 모아 시동을 걸고, 왼쪽 스틱을 올려 나무보다 높이 올라갑니다. 강 둔치의 나무는 16미터쯤 됩니다.",
      ),
      async () => {
        await v.key("KeyE", "E", 0.15, "시동");
        await v.wait(0.8);
        await v.fast(2);
        await v.key("KeyW", "W", 5.5, "나무보다 높이");
        await v.fast(1);
      },
    );
    await v.say(
      v.tx(
        "K 키로 짐벌을 숙이고 I 키로 올립니다. 숲에서는 많이 숙여야 나뭇잎 사이로 바닥이 보입니다.",
        "짐벌은 다이얼을 돌려 숙이고 올립니다. 숲에서는 많이 숙여야 나뭇잎 사이로 바닥이 보입니다.",
      ),
      async () => {
        await v.ring(pip);
        await v.key("KeyK", "K", 1, "짐벌 아래로");
        await v.key("KeyI", "I", 0.8, "짐벌 위로");
      },
    );
    await v.say(
      v.tx(
        "Z 키로 줌을 당기면 크게 보이는 대신 보이는 폭이 좁아집니다.",
        "줌 스위치로 당기면 크게 보이는 대신 보이는 폭이 좁아집니다. 다이얼과 스위치는 조종기 창에서 배정합니다.",
      ),
      async () => {
        await v.key("KeyZ", "Z", 0.15, "줌 2배");
        await v.wait(2);
        await v.key("KeyZ", "Z", 0.15, "줌 4배");
        await v.wait(1);
        await v.key("KeyZ", "Z", 0.15, "줌 1배");
      },
    );
    await v.ring(null);
    await v.cut();
    await menu(v);
    await v.roll();
    await v.say(
      "넓은 곳은 일정한 간격으로 왕복하며 빠짐없이 수색합니다. 평행 탐색 데모를 켜 보겠습니다.",
      () => demo(v, "평행 탐색"),
    );
    await v.cut();
    await tidy(v);
    const mapBtn = v.btn("🗺 미니맵");
    if (await mapBtn.count()) await mapBtn.click();
    await v.until(async () => !/본 면적 0%/.test(await bar.textContent()), 300);
    await v.fast(4);
    await v.roll();
    await v.say(
      "앞 카메라로 줄을 똑바로 유지하고, 짐벌 화면으로 지면을 살핍니다. 멈추지 말고 고른 속도로 비행하세요.",
      () => v.wait(9),
    );
    // 훑은 자리가 지도에서 눈에 띌 만큼 쌓일 때까지는 잘라 낸다
    await v.cut();
    await v.until(
      async () =>
        Number(/본 면적 (\d+)%/.exec(await bar.textContent())?.[1] ?? 0) >= 15,
      600,
    );
    await v.roll();
    await v.point(
      p.getByLabel("연습장 미니맵"),
      "카메라로 본 곳은 미니맵에 파랗게 칠해집니다. 구불구불한 줄은 물길이니 헷갈리지 마세요. 줄 사이에 빈틈이 남지 않았는지 확인합니다.",
    );
    await v.cut();
    await v.fast(1);
    await menu(v);
    await v.btn("■ 데모 중지").first().click();
    await v.wait(1);
    await v.week("발견 보고");
    await p.locator(".cur-actions button", { hasText: "데모 보기" }).click();
    await tidy(v, { map: true });
    const st = v.dlg("현장지휘소 보고");
    // 데모가 사람을 조준하면 멈추고, 그 자리에서 직접 보고한다(사람이 계속 화면에 있다)
    const says = (t) => async () =>
      ((await banner(v).textContent()) ?? "").includes(t);
    await v.until(says("조준선을 사람에게"), 400);
    await v.fast(0.3); // 데모가 먼저 보고하기 전에 멈출 틈을 둔다
    await v.until(says("조준선에 실종자를 맞춤"), 60);
    await v.btn("■ 데모 중지").first().click();
    await v.fast(1);
    await v.wait(1);
    if (!/찾음 0/.test(await bar.textContent()))
      throw new Error("데모가 먼저 보고함");
    await v.roll();
    await v.point(
      pip,
      v.tx(
        "사람이 보이면 다가가서 멈춥니다. 짐벌 화면의 노란 조준점을 사람에게 맞추고 F 키로 보고합니다.",
        "사람이 보이면 다가가서 스틱을 놓아 멈춥니다. 짐벌 화면의 노란 조준점을 사람에게 맞추고 발견 보고 버튼을 누릅니다.",
      ),
    );
    await v.key("KeyF", "F", 0.15, "발견 보고");
    await v.until(() => st.isVisible(), 10);
    await v.point(
      st,
      "이어서 현장지휘소에 상태를 알립니다. 누워 있는지, 손을 흔드는지 짐벌 화면을 보고 고르세요.",
    );
    await v.click(st.locator("button", { hasText: "앉아 있음" }));
    await v.wait(1.5);
    await v.cut();
    await menu(v);
    await v.roll();
    await v.say(
      v.tx(
        "밤이나 안개 속에서는 열화상을 켭니다. 사람의 체온이 밝게 보여 훨씬 찾기 쉽습니다.",
        "밤이나 안개 속에서는 열화상 스위치를 켭니다. 사람의 체온이 밝게 보여 훨씬 찾기 쉽습니다.",
      ),
      async () => {
        await v.thermal();
        await v.click(v.btn("줌 4×"));
        await v.ring(pip);
      },
    );
    await v.ring(null);
    await v.say(
      v.tx(
        "구조 물품은 P 키로 투하합니다. 두 개뿐이니 낮은 높이에서 멈춘 다음, 사람 바로 위를 조금 벗어난 곳에 투하하세요.",
        "구조 물품은 화면의 투하 버튼으로 투하합니다. 두 개뿐이니 낮은 높이에서 멈춘 다음, 사람 바로 위를 조금 벗어난 곳에 투하하세요.",
      ),
      () => v.ring(v.btn(/📦 투하/)),
    );
    await v.ring(null);
    await v.point(
      v.btn(/🗺 지형/),
      "수색할 곳은 강, 해안가, 갯벌, 산림, 산악 계곡, 저수지 가운데에서 고릅니다.",
    );
    await outro(
      v,
      "회차별 과정은 11회차입니다. 탐색 방법과 야간 수색, 소방헬기가 들어올 때 회피하는 연습이 있습니다.",
    );
  },
};
