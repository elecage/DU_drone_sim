// 빠른 정찰 측정(run.mts)이 web/src의 TS를 Node에서 그대로 불러오게: 확장자 없는 상대 경로 → .ts, Babylon 경로 → .js,
// JSON은 import 속성 없이도 JSON으로(Vite가 하던 일)
export async function resolve(spec, ctx, next) {
  if ((spec.startsWith("./") || spec.startsWith("../")) && !/\.(ts|js|mjs|json)$/.test(spec)) {
    try {
      return await next(spec + ".ts", ctx);
    } catch {
      // .ts가 없으면 원래 이름으로
    }
  }
  if (spec.startsWith("@babylonjs/") && !spec.endsWith(".js")) return next(spec + ".js", ctx);
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  if (url.endsWith(".json")) return next(url, { ...ctx, importAttributes: { ...ctx.importAttributes, type: "json" } });
  return next(url, ctx);
}
