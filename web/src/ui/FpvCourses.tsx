// FPV 코스 고르기: 난이도별 기본 코스(입문·초급·중급·고급)와 편집기로 만든 내 코스. 파일로 불러오기·새로 만들기.
import { useRef, useState } from "react";
import type { FpvCourse } from "../scene/fpvfield";
import { BUILTIN_COURSES, checkCourse, loadCustomCourses, saveCustomCourses } from "../fpv/courses";
import { newCourse } from "./FpvEditor";

const LEVEL_CLASS: Record<string, string> = { 입문: "lv1", 초급: "lv2", 중급: "lv3", 고급: "lv4" };

export function FpvCourses({
  current,
  onChoose,
  onEdit,
  onDeleted,
  onClose,
}: {
  current: FpvCourse;
  onChoose: (c: FpvCourse) => void;
  /** 편집기 열기(기본 코스는 복사본으로) */
  onEdit: (c: FpvCourse) => void;
  onDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState(loadCustomCourses);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const copyOf = (c: FpvCourse): FpvCourse => ({
    ...structuredClone(c),
    id: `my-${Date.now().toString(36)}`,
    title: `${c.title} (복사)`,
    level: "내 코스",
  });
  const remove = (id: string) => {
    const list = custom.filter((c) => c.id !== id);
    saveCustomCourses(list);
    setCustom(list);
    onDeleted(id);
  };
  const importFile = async (f: File) => {
    try {
      const c = JSON.parse(await f.text()) as FpvCourse;
      const why = checkCourse(c);
      if (why) return setErr(`불러올 수 없습니다: ${why}`);
      const mine: FpvCourse = { ...c, id: `my-${Date.now().toString(36)}`, level: "내 코스" };
      const list = [...custom, mine];
      saveCustomCourses(list);
      setCustom(list);
      setErr(null);
    } catch {
      setErr("불러올 수 없습니다: JSON 파일이 아닙니다");
    }
  };

  const card = (c: FpvCourse, mine: boolean) => (
    <li key={c.id} className={c.id === current.id ? "fpv-course on" : "fpv-course"}>
      <div className="row">
        <span className={`lv ${LEVEL_CLASS[c.level ?? ""] ?? "lv0"}`}>{c.level || "내 코스"}</span>
        <strong>{c.title}</strong>
        <span className="muted small">
          게이트 {c.gates.length} · 깃발 {c.poles?.length ?? 0} · {c.laps ?? 3}랩
        </span>
      </div>
      {c.description && <div className="small">{c.description}</div>}
      <div className="row">
        <button className={c.id === current.id ? "on" : ""} onClick={() => onChoose(c)}>
          {c.id === current.id ? "✓ 지금 코스" : "이 코스로"}
        </button>
        {mine ? (
          <>
            <button onClick={() => onEdit(c)}>✏ 편집</button>
            <button onClick={() => remove(c.id)}>지우기</button>
          </>
        ) : (
          <button onClick={() => onEdit(copyOf(c))} title="이 코스를 복사해 내 코스로 고칩니다">
            ✏ 복사해서 편집
          </button>
        )}
      </div>
    </li>
  );

  return (
    <div className="panel result fpv-courses" role="dialog" aria-label="FPV 코스 고르기">
      <div className="row">
        <strong>🏁 FPV 코스</strong>
        <span className="muted small">난이도를 높여 가며 연습하세요</span>
        <button onClick={onClose}>닫기</button>
      </div>
      <ul className="fpv-course-list">{BUILTIN_COURSES.map((c) => card(c, false))}</ul>
      <div className="small">
        <strong>내 코스</strong> <span className="muted">(이 브라우저에 저장)</span>
      </div>
      {custom.length === 0 && (
        <div className="muted small">아직 없습니다. 새로 만들거나 기본 코스를 복사해 고치세요.</div>
      )}
      <ul className="fpv-course-list">{custom.map((c) => card(c, true))}</ul>
      <div className="row">
        <button className="on" onClick={() => onEdit(newCourse())}>
          ＋ 새 코스 만들기
        </button>
        <button onClick={() => file.current?.click()}>📂 파일에서 불러오기</button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = "";
          }}
        />
      </div>
      {err && <div className="bad small">{err}</div>}
    </div>
  );
}
