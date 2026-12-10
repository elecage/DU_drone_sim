-- 드론 조립 작업대·정비 작업대 결과(연습·평가). 평가 모드 채점표를 교수 반 현황에서 본다.
-- 학생은 자기 결과만 쓰고(고치거나 지울 수 없다), 교수는 자기 반 학생 결과를, 관리자는 모두 본다.
create table if not exists public.build_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- 조립(assembly) / 정비(maintenance)
  kind text not null default 'assembly' check (kind in ('assembly', 'maintenance')),
  -- 연습(practice) / 평가(eval)
  mode text not null check (mode in ('practice', 'eval')),
  -- 기체 급(fpv5·mid·agri)과 프레임 이름
  build_class text not null,
  frame text,
  score integer not null check (score between 0 and 100),
  passed boolean not null,
  minutes real not null default 0,
  -- 결함·실수(종류별 기록, 채점 근거)
  faults jsonb not null default '[]'::jsonb,
  mistakes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists build_assessments_user on public.build_assessments (user_id, kind, created_at desc);

alter table public.build_assessments enable row level security;

drop policy if exists build_read on public.build_assessments;
create policy build_read on public.build_assessments for select to authenticated
  using (user_id = auth.uid() or public.teaches_student(user_id) or public.my_role() = 'admin');

drop policy if exists build_insert_own on public.build_assessments;
create policy build_insert_own on public.build_assessments for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists build_delete_admin on public.build_assessments;
create policy build_delete_admin on public.build_assessments for delete to authenticated
  using (public.my_role() = 'admin');

grant select, insert, delete on public.build_assessments to authenticated;
