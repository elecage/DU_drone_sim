// node record.mjs <대본 이름> <저장 폴더> [--rc 조종기 편] [--dry] [--slow=6] [--voices=voices.json]
import fs from "node:fs";
import path from "node:path";
import { record } from "./recorder.mjs";
const [id, dir, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(
  rest
    .map((x) => x.replace(/^--/, "").split("="))
    .map(([k, v]) => [k, v ?? true]),
);
const script = (await import(`./scripts/${id}.mjs`)).default;
const voices = opt.voices
  ? JSON.parse(fs.readFileSync(opt.voices, "utf8"))
  : {};
const t = Date.now();
const r = await record(script, {
  out: path.join(dir, id + (opt.rc ? "-rc" : "")),
  dry: !!opt.dry,
  rc: !!opt.rc,
  slow: Number(opt.slow ?? 6),
  voices,
});
console.log(
  id,
  JSON.stringify(r),
  `${Math.round((Date.now() - t) / 1000)}초 걸림`,
);
