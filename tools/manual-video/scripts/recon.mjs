import { banner, demo, menu, outro, tidy } from "./common.mjs";

export default {
  id: "recon",
  title: "순찰·감시",
  subtitle: "카메라 화면을 보며 도심을 순찰하기",
  storage: { "du-drone-sim.recon.random": "0" },
  async run(v) {
    const p = v.page;
    const bar = p.getByLabel("순찰 상태", { exact: true });
    const pip = p.getByLabel("짐벌 카메라 화면");
    const card = v.dlg("상황 보고");
    await v.pick("순찰·감시");
    await v.roll();
    await v.say(
      "순찰·감시 과정입니다. 드론으로 도심을 돌며 사고나 범죄처럼 경찰이 필요한 상황을 찾아 보고합니다.",
    );
    await v.say(
      "처음에는 드론을 뒤에서 본 모습이 나옵니다. 연습할 때는 편하지만, 실제 조종자는 이렇게 볼 수 없습니다.",
    );
    await v.say(
      "그래서 순찰은 카메라 화면을 보고 합니다. 위쪽 메뉴에서 FPV를 누르세요.",
      () => v.click(v.btn("FPV", true)),
    );
    await v.cut();
    await tidy(v, { map: true });
    await v.wait(2);
    await v.roll();
    await v.point(
      p.locator(".fpv-bezel").first(),
      "가운데 큰 화면은 드론 앞쪽을 비추는 카메라입니다. 이 화면을 보고 방향과 높이를 잡습니다.",
    );
    await v.point(
      pip,
      "옆의 화면은 아래를 살피는 짐벌 카메라입니다. 길 위의 차와 사람은 여기에서 찾습니다.",
    );
    await v.point(
      bar,
      "왼쪽 위에는 다음 경로점까지의 거리, 발견한 상황 수, 배터리가 나옵니다.",
    );
    await v.say(
      v.tx(
        "E 키로 시동을 걸고, W 키를 눌러 옥상 위로 올라갑니다.",
        "두 스틱을 아래 안쪽으로 모아 시동을 걸고, 왼쪽 스틱을 올려 옥상 위로 올라갑니다.",
      ),
      async () => {
        await v.key("KeyE", "E", 0.15, "시동");
        await v.wait(0.8);
        await v.key("KeyW", "W", 4, "상승");
      },
    );
    await v.say(
      v.tx(
        "위쪽 화살표로 앞으로 가고, A와 D로 기수를 돌립니다. 가려는 쪽이 화면 가운데에 오게 하세요.",
        "오른쪽 스틱을 밀어 앞으로 가고, 왼쪽 스틱을 좌우로 밀어 기수를 돌립니다. 가려는 쪽이 화면 가운데에 오게 하세요.",
      ),
      async () => {
        await v.key("ArrowUp", "↑", 2.5, "전진");
        await v.key("KeyD", "D", 1.2, "오른쪽으로 돌기");
        await v.key("KeyA", "A", 1.2, "왼쪽으로 돌기");
      },
    );
    await v.say(
      v.tx(
        "I와 K로 짐벌을 올리고 내립니다. 많이 숙이면 바로 아래, 적게 숙이면 먼 곳이 보입니다.",
        "짐벌은 다이얼을 돌려 올리고 내립니다. 많이 숙이면 바로 아래, 적게 숙이면 먼 곳이 보입니다.",
      ),
      async () => {
        await v.ring(pip);
        await v.key("KeyK", "K", 0.8, "짐벌 아래로");
        await v.key("KeyI", "I", 1.2, "짐벌 위로");
      },
    );
    await v.say(
      v.tx(
        "Z 키는 줌입니다. 멀리 있는 것을 크게 볼 때 씁니다.",
        "줌은 3단 스위치로 바꿉니다. 다이얼과 스위치는 조종기 창에서 배정합니다.",
      ),
      async () => {
        await v.key("KeyZ", "Z", 0.15, "줌 2배");
        await v.wait(1.5);
        await v.key("KeyZ", "Z", 0.15, "줌 4배");
        await v.wait(1.5);
        await v.key("KeyZ", "Z", 0.15, "줌 1배");
      },
    );
    await v.ring(null);
    await v.cut();
    await menu(v);
    await v.roll();
    await v.say(
      "이제 데모로 순찰하는 방법을 보겠습니다. 회차별 과정에서 3회차 데모를 켭니다.",
      () => demo(v, "짐벌로 상황 찾기"),
    );
    await v.cut();
    await tidy(v, { map: true });
    // 옥상에서 떠서 첫 경로점을 지난 뒤부터 보인다
    await v.until(
      async () => /순찰 경로점 ([2-9]|1\d)\//.test(await bar.textContent()),
      400,
    );
    await v.roll();
    await v.say(
      "앞 카메라로 길을 따라가면서, 교차로마다 짐벌 화면으로 네 방향을 살핍니다.",
    );
    await v.fast(4);
    await v.say(
      "어디에서 무슨 일이 일어날지는 알려 주지 않습니다. 차가 멈춰 있거나 사람이 모인 곳을 눈여겨보세요.",
    );
    // 발견할 때까지는 잘라 내고, 보고 카드가 뜨기 직전부터 다시 보인다
    await v.cut();
    await v.until(() => card.isVisible());
    // 데모가 설명보다 먼저 답을 끝내지 않게 데모만 천천히 돌린다
    await v.fast(0.35);
    await v.roll();
    await v.point(
      pip,
      v.tx(
        "이상한 점이 보이면 멈춰서, 노란 조준점을 그곳에 맞추고 F 키로 보고합니다.",
        "이상한 점이 보이면 스틱을 놓아 멈추고, 노란 조준점을 그곳에 맞춘 뒤 발견 보고 버튼을 누릅니다.",
      ),
    );
    await v.point(
      card,
      v.tx(
        "보고 카드가 열리면 짐벌 화면을 보며 답합니다. 무슨 상황인지, 몇 명인지, 무슨 색인지 숫자 키로 고릅니다.",
        "보고 카드가 열리면 짐벌 화면을 보며 답합니다. 무슨 상황인지, 몇 명인지, 무슨 색인지 화면에서 고릅니다.",
      ),
    );
    await v.say(
      "아무 일도 없는 곳을 보고하면 오보로 기록되니, 확실히 보고 나서 누르세요.",
    );
    await v.cut();
    await v.fast(1);
    await v.until(async () => !(await card.isVisible()));
    await menu(v);
    const stop = v.btn("■ 데모 중지").first();
    if (await stop.isVisible()) await stop.click();
    await v.wait(1);
    await v.roll();
    await v.say(
      v.tx(
        "밤에는 야간과 열화상을 켭니다. 일반 카메라로는 잘 안 보여도 사람과 엔진은 열로 밝게 나타납니다.",
        "밤에는 열화상 스위치를 켭니다. 일반 카메라로는 잘 안 보여도 사람과 엔진은 열로 밝게 나타납니다.",
      ),
      async () => {
        await v.click(v.btn("🌙 야간"));
        await v.thermal();
        await v.ring(pip);
      },
    );
    await v.ring(null);
    await v.point(
      bar,
      "배터리가 귀환 기준인 20퍼센트 아래로 내려가기 전에 옥상으로 돌아와 착륙해야 임무를 마칩니다.",
    );
    await outro(
      v,
      "회차별 과정에는 선회 감시, 도주 차량 추적, 야간 순찰까지 열한 회차가 있습니다.",
    );
  },
};
