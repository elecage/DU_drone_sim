-- 초기 스키마: 사용자·반·규정팩·비행 기록.
-- 모든 테이블은 행 수준 보안(RLS)을 켠다. 공개 저장소이므로 보안은 키가 아니라 이 정책이 지킨다.

create extension if not exists pgcrypto with schema extensions;

create type public.user_role as enum ('student', 'professor', 'admin');
create type public.member_status as enum ('pending', 'approved', 'rejected');
create type public.flight_kind as enum ('practice', 'mock_exam');

-- 사용자 프로필. 소셜 로그인(D12) 후 첫 접속 때 생성한다. 역할 변경은 관리자만.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  student_no text,
  role public.user_role not null default 'student',
  created_at timestamptz not null default now()
);

-- 반. 학생은 초대 코드로 가입 신청하고 교수가 승인한다(D12).
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  professor_id uuid not null references public.profiles (id),
  invite_code text not null unique default encode(extensions.gen_random_bytes(6), 'hex'),
  created_at timestamptz not null default now()
);

create table public.class_members (
  class_id uuid not null references public.classes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status public.member_status not null default 'pending',
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (class_id, user_id)
);

-- 규정팩(D10). 관리자가 새 버전을 등록하고 교수가 검수한 뒤 active로 바꾼다.
create table public.rules_packs (
  id text not null,
  version text not null,
  body jsonb not null,
  status text not null default 'draft' check (status in ('draft', 'reviewed', 'active', 'retired')),
  reviewed_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (id, version)
);

-- 비행 기록. 원본 로그는 Storage(flight-logs 버킷)에, 요약·채점은 여기에.
-- 모의시험은 자동 채점 후 교수가 확정하고, 연습은 자동 확정한다(D9).
create table public.flights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  class_id uuid references public.classes (id),
  kind public.flight_kind not null,
  rules_id text not null,
  rules_version text not null,
  airframe jsonb not null,
  started_at timestamptz not null,
  duration_s real not null,
  log_path text,
  auto_score jsonb,
  final_score jsonb,
  finalized_by uuid references public.profiles (id),
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (rules_id, rules_version) references public.rules_packs (id, version)
);
create index flights_user_idx on public.flights (user_id, started_at desc);
create index flights_class_idx on public.flights (class_id, started_at desc);

-- 역할 확인 함수
create function public.my_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create function public.teaches(p_class uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.classes where id = p_class and professor_id = auth.uid())
$$;

create function public.teaches_student(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.class_members m join public.classes c on c.id = m.class_id
    where m.user_id = p_user and m.status = 'approved' and c.professor_id = auth.uid()
  )
$$;

alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.class_members enable row level security;
alter table public.rules_packs enable row level security;
alter table public.flights enable row level security;

-- profiles: 본인, 담당 교수, 관리자가 읽는다. 본인은 역할을 바꿀 수 없다.
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or public.teaches_student(id) or public.my_role() = 'admin');
create policy profiles_insert_self on public.profiles for insert
  with check (id = auth.uid() and role = 'student');
create policy profiles_update_self on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid() and role = public.my_role());
create policy profiles_admin on public.profiles for all
  using (public.my_role() = 'admin');

-- classes: 담당 교수와 관리자가 관리. 초대 코드 조회는 Edge Function이 처리한다.
create policy classes_professor on public.classes for all
  using (professor_id = auth.uid() or public.my_role() = 'admin')
  with check (professor_id = auth.uid() and public.my_role() in ('professor', 'admin'));
create policy classes_member_read on public.classes for select
  using (exists (select 1 from public.class_members m where m.class_id = classes.id and m.user_id = auth.uid()));

-- class_members: 학생은 본인 신청을 보고 만든다(pending만). 승인은 담당 교수.
create policy members_self_read on public.class_members for select
  using (user_id = auth.uid() or public.teaches(class_id));
create policy members_self_request on public.class_members for insert
  with check (user_id = auth.uid() and status = 'pending');
create policy members_professor_decide on public.class_members for update
  using (public.teaches(class_id));

-- rules_packs: 로그인 사용자는 읽기, 관리자는 등록, 교수는 검수 상태 변경
create policy rules_read on public.rules_packs for select using (auth.uid() is not null);
create policy rules_admin on public.rules_packs for all using (public.my_role() = 'admin');
create policy rules_review on public.rules_packs for update
  using (public.my_role() = 'professor');

-- flights: 학생은 본인 기록을 만들고 읽는다. 점수 확정은 교수만(update).
create policy flights_self_read on public.flights for select
  using (user_id = auth.uid() or public.teaches_student(user_id) or public.my_role() = 'admin');
create policy flights_self_insert on public.flights for insert
  with check (user_id = auth.uid() and final_score is null and finalized_by is null);
create policy flights_professor_finalize on public.flights for update
  using (public.teaches_student(user_id));
