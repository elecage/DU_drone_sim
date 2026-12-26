import { banner, demo, menu, outro, tidy } from "./common.mjs";

export default {
  id: "inspect",
  title: "시설물 점검",
  subtitle: "카메라 화면으로 건물과 교량의 결함 찾기",
  async run(v) {
    const p = v.page;
    const bar = p.getByLabel("점검 상태", { exact: true });
    const pip = p.getByLabel("짐벌 카메라 화면");
    const card = v.dlg("결함 보고");
    // 데모가 처음 찾는 결함이 0.7mm 균열인 배치로 고정한다(폭 측정을 보여 준다)
    await p.evaluate(() =>
      history.replaceState(null, "", location.pathname + "?inspectSeed=28"),
    );
    await v.pick("시설물 점검");
    await v.roll();
    await v.say(
      "시설물 점검 과정입니다. 건물 외벽과 교량에 가까이 다가가 균열이나 부식 같은 결함을 찾습니다.",
    );
    await v.say(
      "현장 버튼에서 교량 세 곳과 건물 세 곳 가운데 하나를 고릅니다.",
      async () => {
        await v.click(v.btn(/🏗 현장/));
        await v.wait(1.5);
      },
    );
    await v.cut();
    await v
      .dlg("점검 현장 고르기")
      .getByRole("button", { name: "닫기" })
      .click();
    await v.roll();
    await v.say(
      "결함은 카메라 화면으로 찾습니다. FPV를 눌러 조종기 화면으로 바꾸세요.",
      () => v.click(v.btn("FPV", true)),
    );
    await v.cut();
    await tidy(v, { map: true });
    await v.wait(2);
    await v.roll();
    await v.point(
      p.locator(".fpv-bezel"),
      "가운데 화면은 앞쪽 카메라입니다. 벽과의 거리와 방향을 봅니다.",
    );
    await v.point(
      pip,
      "오른쪽 화면은 짐벌 카메라입니다. 결함은 이 화면으로 촬영합니다. 위쪽도 볼 수 있어 교량 아래에서 올려다볼 때도 씁니다.",
    );
    await v.say(
      v.tx(
        "시동을 걸고 6미터쯤 올라간 뒤, 위쪽 화살표를 살짝 눌러 벽 쪽으로 천천히 다가갑니다.",
        "두 스틱을 아래 안쪽으로 모아 시동을 걸고, 왼쪽 스틱으로 6미터쯤 올라갑니다. 그다음 오른쪽 스틱을 살짝 밀어 벽 쪽으로 천천히 다가갑니다.",
      ),
      async () => {
        await v.key("KeyE", "E", 0.15, "시동");
        await v.wait(0.8);
        await v.key("KeyW", "W", 3.5, "상승");
        await v.key("ArrowUp", "↑", 1.6, "천천히 전진");
      },
    );
    await v.point(
      bar,
      "왼쪽 위에 구조물까지의 거리가 나옵니다. 1.5미터보다 가까워지면 즉시 후퇴해야 합니다. 적정 거리는 1.5에서 3미터입니다.",
    );
    await v.cut();
    await menu(v);
    await v.roll();
    await v.say(
      "데모로 점검하는 순서를 보겠습니다. 정면 촬영과 결함 발견 보고 회차를 고릅니다.",
      () => demo(v, "정면 촬영과 결함 발견"),
    );
    await v.cut();
    await tidy(v);
    await v.until(
      async () =>
        /구조물까지/.test(await bar.textContent()) &&
        (await banner(v).isVisible()),
      200,
    );
    // 보고 카드가 열리는 순간 데모를 멈춘다: 밖에서 누르면 데모가 먼저 답해 버린다. 답은 아래에서 직접 한다.
    // 설명하는 동안 찾을 수도 있어 설명보다 먼저 걸어 둔다
    await p.evaluate(() => {
      const t = setInterval(() => {
        if (!document.querySelector('[role="dialog"][aria-label="결함 보고"]'))
          return;
        clearInterval(t);
        [...document.querySelectorAll("button")]
          .find((b) => b.textContent.includes("데모 중지"))
          ?.click();
      }, 50);
    });
    await v.wait(24); // 첫 줄에 붙어 기수를 벽으로 돌릴 때까지
    await v.fast(2);
    await v.roll();
    await v.say(
      v.tx(
        "기수를 벽과 직각으로 맞추고, 한 줄씩 위아래로 촬영합니다. 비스듬히 찍으면 균열의 폭을 측정할 수 없습니다.",
        "왼쪽 스틱을 좌우로 밀어 기수를 벽과 직각으로 맞추고, 위아래로 밀어 한 줄씩 촬영합니다. 비스듬히 찍으면 균열의 폭을 측정할 수 없습니다.",
      ),
      () => v.wait(9),
    );
    await v.cut();
    await v.until(() => card.isVisible(), 500);
    await v.fast(1);
    await v.roll();
    await v.point(
      pip,
      v.tx(
        "결함이 보이면 멈춰서 조준점을 맞추고 F 키를 누릅니다. 기체가 흔들리는 중에 누르면 오보가 되기 쉽습니다.",
        "결함이 보이면 스틱을 놓아 멈추고, 짐벌 다이얼로 조준점을 맞춘 뒤 발견 보고 버튼을 누릅니다. 다이얼과 버튼은 조종기 창에서 배정합니다.",
      ),
    );
    const pick = (name) => v.click(card.getByRole("radio", { name }));
    await v.ring(card);
    await v.say(
      "보고 카드에서 결함의 종류를 답합니다. 균열을 고르면 확대 사진이 나옵니다.",
      async () => {
        await v.wait(1);
        await pick(/균열/);
      },
    );
    await v.say(
      "노란 눈금을 균열 양쪽 가장자리에 맞추면 폭이 계산됩니다. 그 값에 맞는 등급을 고르세요.",
      async () => {
        const ruler = card.getByLabel("눈금 폭(픽셀)");
        const b = await v.at(ruler);
        await v.moveTo(b.x + b.width * 0.22, b.y + b.height / 2);
        for (let g = 7.6; g > 1.5; g -= 0.4) {
          // fill()은 느린 녹화 시계에서 시간 안에 끝나지 않는다
          await ruler.evaluate((el, x) => {
            Object.getOwnPropertyDescriptor(
              HTMLInputElement.prototype,
              "value",
            ).set.call(el, x);
            el.dispatchEvent(new Event("input", { bubbles: true }));
          }, g.toFixed(1));
          await v.wait(0.18);
        }
      },
    );
    await v.say(
      "등급을 답하면 실제 폭과 비교해 줍니다. 마지막으로 몇 층인지 답하면 보고가 끝납니다.",
      async () => {
        await pick(/D\(0\.5/);
        await v.wait(3);
        await pick(/6~10층/);
      },
    );
    await v.ring(null);
    await v.cut();
    await v.until(async () => !(await card.isVisible()), 120).catch(() => {});
    await menu(v);
    await v.roll();
    await v.say(
      "점검 결과를 열면 찾은 결함과 놓친 결함, 촬영 거리와 각도가 표로 나옵니다.",
      () => v.click(v.btn("📋 점검 결과")),
    );
    await v.wait(1.5);
    await v.cut();
    await v
      .dlg("점검 결과")
      .getByRole("button", { name: /닫기/ })
      .first()
      .click();
    await v.roll();
    await v.say(
      "교량 아래에서는 GPS가 끊겨 기체가 바람에 밀립니다. 들어가기 전에 높이와 방향을 맞추고 천천히 들어가세요.",
    );
    await outro(
      v,
      "회차별 과정은 8회차입니다. 거리 지키기부터 교량 전체 점검까지 이어집니다.",
    );
  },
};
