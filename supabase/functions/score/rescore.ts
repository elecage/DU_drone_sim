// 원본 로그 재채점. Edge Function(index.ts)과 deno 테스트가 같은 코드를 쓴다.
// 브라우저와 같은 sim-core WASM 채점 함수로 다시 계산하고, 브라우저가 올린 값과 다른 곳을 적는다.

/** sim-wasm(deno 대상)에서 쓰는 함수 */
export interface ScoreWasm {
  score_log(rulesJson: string, variantJson: string, data: Float32Array): string;
  compare_log(rulesJson: string, variantJson: string, data: Float32Array): string;
  summarize_log(data: Float32Array): string;
}

/** 브라우저가 올린 채점 요약(auto_score.exam) 중 비교할 칸 */
export interface ClientExam {
  hover_pass?: number;
  hover_total?: number;
  hesitations?: number;
  stops?: number;
  heading_faults?: number;
  mode_faults?: number;
  variant?: Record<string, boolean>;
}

interface Hover {
  segment: number;
  label: string;
  longest_hold_s: number;
  pass: boolean;
  faults: string[];
}
interface Move {
  segment: number;
  label: string;
  faults: string[];
}
interface ExamScore {
  hovers: Hover[];
  moves: Move[];
  hover_pass: number;
  hover_total: number;
  hesitations: number;
  stops: number;
  heading_faults: number;
  mode_faults?: number;
}

const COUNTS = ["hover_pass", "hover_total", "hesitations", "stops", "heading_faults", "mode_faults"] as const;

/** 서버 채점 결과(flights.server_score) */
export interface ServerScore {
  /** 다시 채점한 규정팩 */
  rules: { id: string; version: string };
  variant: Record<string, boolean>;
  summary: Record<string, number>;
  /** 웹 앱의 auto_score.exam 과 같은 모양 */
  exam: {
    hover_pass: number;
    hover_total: number;
    hesitations: number;
    stops: number;
    heading_faults: number;
    mode_faults: number;
    hovers: Hover[];
    moves: Move[];
  };
  comparison: unknown;
  /** 브라우저가 올린 값과 다른 칸(같으면 빈 배열) */
  mismatches: { field: string; client: number | null; server: number }[];
  /** 모의 평가이고 정지비행을 모두 통과했으며 모드·멈춤 위반이 없으면 true(자동 채점 기준, 최종은 교수 확정) */
  auto_pass: boolean;
}

export function rescore(
  w: ScoreWasm,
  rulesJson: string,
  data: Float32Array,
  client: ClientExam | null | undefined,
): ServerScore {
  const rules = JSON.parse(rulesJson) as { id: string; version: string };
  const variant = client?.variant ?? {};
  const v = JSON.stringify(variant);
  const e = JSON.parse(w.score_log(rulesJson, v, data)) as ExamScore;
  const exam = {
    hover_pass: e.hover_pass,
    hover_total: e.hover_total,
    hesitations: e.hesitations,
    stops: e.stops,
    heading_faults: e.heading_faults,
    mode_faults: e.mode_faults ?? 0,
    hovers: e.hovers.map((h) => ({ ...h, longest_hold_s: Math.round(h.longest_hold_s * 10) / 10 })),
    moves: e.moves.filter((m) => m.faults.length > 0),
  };
  const mismatches = client
    ? COUNTS.filter((k) => (client[k] ?? 0) !== exam[k]).map((k) => ({
        field: k,
        client: client[k] ?? null,
        server: exam[k],
      }))
    : [];
  return {
    rules: { id: rules.id, version: rules.version },
    variant,
    summary: JSON.parse(w.summarize_log(data)),
    exam,
    comparison: JSON.parse(w.compare_log(rulesJson, v, data)),
    mismatches,
    auto_pass: exam.hover_total > 0 && exam.hover_pass === exam.hover_total && exam.stops === 0 && exam.mode_faults === 0,
  };
}

/** gzip으로 압축된 로그(f32 배열)를 푼다 */
export async function gunzipLog(blob: Blob): Promise<Float32Array> {
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  return new Float32Array(await new Response(stream).arrayBuffer());
}
