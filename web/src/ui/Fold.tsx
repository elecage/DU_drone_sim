// 창 숨기기: 창 오른쪽 위의 작은 "숨기기" 버튼과, 숨긴 창 대신 같은 자리에 남는 "보이기" 버튼.
// 비행 화면을 가리는 창(안내·상태 줄·보조 화면)은 모두 이것으로 잠깐 치울 수 있게 한다.

/** 창 숨기기 버튼(오른쪽 위 작은 –) */
export function HideBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="hide-btn" onClick={onClick} title={`${label} 숨기기`} aria-label={`${label} 숨기기`}>
      –
    </button>
  );
}

/** 숨긴 창 대신 보이는 작은 버튼(누르면 다시 보임) */
export function ShowBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="show-btn" onClick={onClick} title={`${label} 다시 보이기`} aria-label={`${label} 보이기`}>
      ▸ {label}
    </button>
  );
}
