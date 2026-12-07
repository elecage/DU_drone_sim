-- 회차 진도(회차 연습을 끝까지 마친 날짜). 학생 브라우저(localStorage)에만 있던 것을 DB에도 둔다:
-- 다른 PC에서 로그인해도 이어지고, 교수 반 현황에 회차 진도가 보인다.
create table if not exists public.lesson_progress (
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- 과정(규정팩) id: 지금은 ts-1jong 하나. 방제 과정이 생기면 따로 센다
  course text not null default 'ts-1jong',
  week_id text not null,
  done_at timestamptz not null default now(),
  primary key (user_id, course, week_id)
);

alter table public.lesson_progress enable row level security;

drop policy if exists progress_read on public.lesson_progress;
create policy progress_read on public.lesson_progress for select to authenticated
  using (user_id = auth.uid() or public.teaches_student(user_id) or public.my_role() = 'admin');

drop policy if exists progress_write_own on public.lesson_progress;
create policy progress_write_own on public.lesson_progress for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists progress_update_own on public.lesson_progress;
create policy progress_update_own on public.lesson_progress for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists progress_delete_own on public.lesson_progress;
create policy progress_delete_own on public.lesson_progress for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.lesson_progress to authenticated;
