// 버튼 작업 실행 도우미: 진행 중 표시와 결과·오류 문구를 한곳에서 다룬다.
import { useCallback, useState } from "react";

export function useAsync() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** 작업을 실행한다. 성공하면 true(돌려준 문구는 안내로 보여 준다), 실패하면 오류를 보여 주고 false */
  const run = useCallback(async (fn: () => Promise<string | void>): Promise<boolean> => {
    setBusy(true);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ ok: true, text });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const view = msg && (
    <div className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>
      {msg.text}
    </div>
  );
  /** 지난 결과 문구를 지운다(다른 항목으로 옮겨 갈 때) */
  const clear = useCallback(() => setMsg(null), []);
  return { busy, run, view, clear };
}
