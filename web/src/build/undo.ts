// 조립 작업대: 끝낸 작업 되돌리기(그 작업을 다시 하려면 먼저 떼야 하는 뒤 작업)와 납 제거(솔더 윅·납 흡입기).
// 화면과 떼어 둔 판정이라 단위 시험(web/test)으로 확인한다.
import type { SolderQuality } from "../scene/builtdrone";

/** 작업 → 먼저 끝나 있어야 하는 작업(kit.ts Action.needs). 같은 작업이 여러 자리면 needs를 합친다 */
export function needsMap(actions: { step: string; needs: string[] }[]): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const a of actions) {
    const s = m.get(a.step) ?? new Set<string>();
    a.needs.forEach((n) => s.add(n));
    m.set(a.step, s);
  }
  // 비행제어기 방향은 놓는 자리가 없는 작업(스택을 올리면 바로) — 스택에 딸린다
  const o = m.get("orient") ?? new Set<string>();
  o.add("stack");
  m.set("orient", o);
  return m;
}

/**
 * 끝낸 작업 id를 다시 하려면 먼저 되돌려야 하는(그 작업 위에 얹힌·그 작업을 가리는) 끝낸 작업들.
 * 그 작업을 needs로 가진 작업과, 그 작업들을 needs로 가진 작업… (전이). 뒤에 한 작업부터(되돌릴 순서)
 */
export function blockersOf(needs: Map<string, Set<string>>, done: Set<string>, id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  const queue = [id];
  while (queue.length) {
    const x = queue.shift()!;
    for (const [step, ns] of needs)
      if (ns.has(x) && done.has(step) && !seen.has(step)) {
        seen.add(step);
        out.push(step);
        queue.push(step);
      }
  }
  // 가장 바깥(맨 나중) 작업부터 되돌린다: 다른 블로커가 needs로 가진 작업은 그 뒤에
  return out.reverse();
}

// ── 납 제거 ──

/** 이음에 남은 납의 양(1 = 알맞은 이음): 브릿지는 넘친 만큼 많고, 냉납은 조금 적다 */
export function solderLeft(q: SolderQuality | undefined): number {
  return q === "bridge" ? 1.6 : q === "cold" ? 0.8 : q === "lifted" ? 0.6 : q === "bare" ? 0 : 1;
}

/** 이 양보다 적게 남으면 패드가 드러난 것으로 본다(얇은 막은 새 납과 섞인다) */
export const BARE = 0.08;

/**
 * 솔더 윅: 납이 녹은(need 이상 데운) 뒤로 윅이 납을 빨아들인다(초당 양). 플럭스를 바르면 더 빨리.
 * 윅 구리가 열을 빼앗아 납땜보다 녹는 데 조금 더 걸린다(need × 1.3)
 */
export function wickStep(
  left: number,
  heat: number,
  need: number,
  flux: boolean,
  dt: number,
): { left: number; melted: boolean } {
  const melted = heat >= need * 1.3;
  if (!melted) return { left, melted };
  return { left: Math.max(0, left - (flux ? 1.1 : 0.6) * dt), melted };
}

/** 납 흡입기: 녹은 상태에서 버튼을 누르면 대부분이 한 번에 빨려 나간다(얇은 막은 남는다). 녹지 않았으면 그대로 */
export function suckOnce(left: number, melted: boolean): number {
  return melted ? left * 0.2 : left;
}

/** 너무 오래·뜨겁게 대면 패드가 들뜬다(납땜과 같은 기준: 가열 상한 × 1.6, 알맞은 온도 + 40°C) */
export function overheated(heat: number, temp: number, spec: { temp: [number, number]; heat: [number, number] }) {
  return heat > spec.heat[1] * 1.6 || temp > spec.temp[1] + 40;
}
