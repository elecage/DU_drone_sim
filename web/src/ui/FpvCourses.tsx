// FPV 코스 고르기: 난이도별 기본 코스(입문·초급·중급·고급)와 편집기로 만든 내 코스. 파일로 불러오기·새로 만들기.
import { useRef, useState } from "react";
import type { FpvCourse } from "../scene/fpvfield";
import { BUILTIN_COURSES, checkCourse, loadCustomCourses, saveCustomCourses } from "../fpv/courses";
import { SAVE_FAILED } from "../store";
import { newCourse } from "./FpvEditor";
import { ChoiceDialog, type Choice } from "./ChoiceDialog";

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
      if (!saveCustomCourses(list)) return setErr(SAVE_FAILED);
      setCustom(list);
      setErr(null);
    } catch {
      setErr("불러올 수 없습니다: JSON 파일이 아닙니다");
    }
  };

  const choice = (c: FpvCourse, mine: boolean): Choice => ({
    id: c.id,
    tag: c.level || "내 코스",
    tagClass: LEVEL_CLASS[c.level ?? ""] ?? "lv0",
    name: c.title,
    meta: `게이트 ${c.gates.length} · 깃발 ${c.poles?.length ?? 0} · ${c.laps ?? 3}랩`,
    about: c.description,
    group: mine ? "내 코스" : undefined,
    extra: mine ? (
      <>
        <button onClick={() => onEdit(c)}>✏ 편집</button>
        <button onClick={() => remove(c.id)}>지우기</button>
      </>
    ) : (
      <button onClick={() => onEdit(copyOf(c))} title="이 코스를 복사해 내 코스로 수정합니다">
        ✏ 복사해서 편집
      </button>
    ),
  });
  const all = [...BUILTIN_COURSES, ...custom];

  return (
    <ChoiceDialog
      icon="🏁"
      title="FPV 코스"
      noun="코스"
      hint="난이도를 높여 가며 연습하세요"
      groups={[
        {
          name: "내 코스",
          note: "(이 브라우저에 저장)",
          empty: "아직 없습니다. 새로 만들거나 기본 코스를 복사해 수정하세요.",
        },
      ]}
      items={[...BUILTIN_COURSES.map((c) => choice(c, false)), ...custom.map((c) => choice(c, true))]}
      current={current.id}
      onChoose={(id) => {
        const c = all.find((q) => q.id === id);
        if (c) onChoose(c);
      }}
      onClose={onClose}
      footer={
        <>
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
        </>
      }
    />
  );
}
