import test from "node:test";
import assert from "node:assert/strict";
import { sayEmergency } from "../src/curriculum/emergency.ts";

test("긴급번호 112·119는 한 자리씩 읽고, 거리·개수·범위의 숫자는 그대로 둔다", () => {
  const same = (t: string) => assert.equal(sayEmergency(t), t);
  assert.equal(
    sayEmergency("112 신고 접수. 출발점에서 북쪽 약 350미터 부근."),
    "일일리 신고 접수. 출발점에서 북쪽 약 350미터 부근.",
  );
  assert.equal(sayEmergency("'112상황실, 여기는 드론1."), "'일일리상황실, 여기는 드론1.");
  assert.equal(sayEmergency("불이 나면 119에 알립니다."), "불이 나면 일일구에 알립니다.");
  assert.equal(sayEmergency("구급차, 119, 경찰 출동"), "구급차, 일일구, 경찰 출동");
  same("약 112미터 부근");
  same("112에서 120미터");
  same("고도 119.5미터");
  same("신고 112미터 앞");
  same("1112 신고");
  same("상황 112개");
});
