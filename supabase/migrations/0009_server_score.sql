-- 공식 채점(서버 재채점) 결과 칸.
-- Edge Function `score`가 원본 로그를 sim-core WASM으로 다시 채점해 server_score에 쓴다.
-- 학생·교수(브라우저)는 이 칸을 쓸 수 없다: 서버 권한(service_role)이 아니면 넣거나 바꿔도 원래 값으로 돌린다.
alter table public.flights add column if not exists server_score jsonb;
alter table public.flights add column if not exists server_scored_at timestamptz;

create or replace function public.guard_server_score() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if tg_op = 'INSERT' then
      new.server_score := null;
      new.server_scored_at := null;
    else
      new.server_score := old.server_score;
      new.server_scored_at := old.server_scored_at;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists flights_guard_server_score on public.flights;
create trigger flights_guard_server_score before insert or update on public.flights
  for each row execute function public.guard_server_score();
