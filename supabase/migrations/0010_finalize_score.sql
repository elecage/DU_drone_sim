-- 교수의 모의 평가 점수 확정(D9).
-- 확정(final_score를 넣거나 바꿈)하면 확정한 사람·시각을 DB가 직접 적는다(브라우저가 보낸 값은 쓰지 않음).
-- 확정을 취소(final_score = null)하면 둘 다 지운다. 누가 바꿀 수 있는지는 기존 정책 flights_professor_finalize
-- (담당 반 학생의 기록만)가 정한다. 확정된 기록은 학생이 지울 수 없다(0006·0007).
create or replace function public.stamp_finalize() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.final_score is distinct from old.final_score then
    if new.final_score is null then
      new.finalized_by := null;
      new.finalized_at := null;
    else
      new.finalized_by := auth.uid();
      new.finalized_at := now();
    end if;
  else
    new.finalized_by := old.finalized_by;
    new.finalized_at := old.finalized_at;
  end if;
  return new;
end
$$;

drop trigger if exists flights_stamp_finalize on public.flights;
create trigger flights_stamp_finalize before update on public.flights
  for each row execute function public.stamp_finalize();
