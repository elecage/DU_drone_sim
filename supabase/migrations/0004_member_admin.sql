-- 회원 관리(관리자 전용): 회원 목록(이메일 포함), 이름·학번·역할 수정, 삭제, 미리 등록.
-- Supabase SQL Editor에서 0003 다음에 한 번 실행한다.
--
-- 로그인은 Google로만 하므로 아직 로그인한 적 없는 사람에게는 계정이 없다. 그래서 "회원 추가"는
-- 이메일로 미리 등록해 두는 방식이다: 그 이메일로 처음 로그인하면 등록해 둔 이름·학번·역할·반이 그대로 적용된다.
-- 모든 관리 작업은 아래 함수로만 하며, 함수 안에서 호출한 사람이 관리자인지 확인한다(service_role 키 불필요).

-- 1. 미리 등록한 회원
create table public.member_invites (
  email text primary key check (email = lower(trim(email)) and email like '%_@_%'),
  display_name text,
  student_no text,
  role public.user_role not null default 'student',
  class_id uuid references public.classes (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.member_invites enable row level security;
create policy invites_admin on public.member_invites for all
  using (public.my_role() = 'admin')
  with check (public.my_role() = 'admin');

-- 2. 첫 로그인 때 프로필 생성: 미리 등록돼 있으면 그 이름·학번·역할·반을 쓴다
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v public.member_invites;
begin
  select * into v from public.member_invites where email = lower(trim(new.email));
  insert into public.profiles (id, display_name, student_no, role)
  values (
    new.id,
    coalesce(
      nullif(trim(v.display_name), ''),
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1),
      '이름 없음'
    ),
    nullif(trim(v.student_no), ''),
    coalesce(v.role, 'student')
  )
  on conflict (id) do nothing;
  if v.email is not null then
    if v.class_id is not null then
      insert into public.class_members (class_id, user_id, status, decided_at)
      values (v.class_id, new.id, 'approved', now())
      on conflict on constraint class_members_pkey do nothing;
    end if;
    delete from public.member_invites where email = v.email;
  end if;
  return new;
end $$;

-- 3. 관리자 확인
create function public.require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then
    raise exception '관리자만 할 수 있습니다' using errcode = '42501';
  end if;
end $$;

-- 4. 회원 목록(이메일·마지막 로그인·소속 반 포함)
create function public.admin_list_members()
returns table (
  id uuid,
  email text,
  display_name text,
  student_no text,
  role public.user_role,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  classes text
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.require_admin();
  return query
    select
      p.id,
      u.email::text,
      p.display_name,
      p.student_no,
      p.role,
      p.created_at,
      u.last_sign_in_at,
      (
        select string_agg(
          c.name || case m.status when 'approved' then '' when 'pending' then ' (승인 대기)' else ' (거절)' end,
          ', ' order by c.name)
        from public.class_members m join public.classes c on c.id = m.class_id
        where m.user_id = p.id
      )
    from public.profiles p
    left join auth.users u on u.id = p.id
    order by p.role desc, p.display_name;
end $$;

-- 5. 회원 정보 수정(이름·학번·역할). 자기 역할은 바꿀 수 없다(관리자가 아무도 없게 되는 것을 막는다)
create function public.admin_update_member(
  p_user uuid,
  p_display_name text,
  p_student_no text,
  p_role public.user_role
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old public.user_role;
begin
  perform public.require_admin();
  if nullif(trim(p_display_name), '') is null then
    raise exception '이름을 입력하세요' using errcode = '22023';
  end if;
  select role into v_old from public.profiles where id = p_user;
  if not found then
    raise exception '회원을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_user = auth.uid() and p_role is distinct from v_old then
    raise exception '자기 역할은 바꿀 수 없습니다. 다른 관리자에게 부탁하세요' using errcode = '42501';
  end if;
  update public.profiles
  set display_name = trim(p_display_name), student_no = nullif(trim(p_student_no), ''), role = p_role
  where id = p_user;
end $$;

-- 6. 회원 삭제: 계정·프로필·반 참가·비행 기록(표)을 지운다.
--    담당 반이 있는 교수는 반을 먼저 정리해야 한다. 비행 로그 원본 파일은 저장소에 남는다(관리자만 볼 수 있음).
create function public.admin_delete_member(p_user uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  perform public.require_admin();
  if p_user = auth.uid() then
    raise exception '자기 계정은 지울 수 없습니다' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception '회원을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.classes where professor_id = p_user) then
    raise exception '담당 반이 있는 교수는 지울 수 없습니다. 반을 먼저 지우거나 다른 교수에게 넘기세요' using errcode = '23503';
  end if;
  -- 이 사람이 검수·확정한 기록은 남기고 검수자 표시만 지운다
  update public.flights set finalized_by = null where finalized_by = p_user;
  update public.rules_packs set reviewed_by = null where reviewed_by = p_user;
  delete from public.flights where user_id = p_user;
  delete from public.profiles where id = p_user;
  delete from auth.users where id = p_user;
end $$;

-- 7. 회원 추가: 이미 가입한 이메일이면 그 회원을 수정하고, 아니면 미리 등록한다.
--    반을 고르면 승인된 상태로 넣는다. 결과: 'updated' 또는 'invited'
create function public.admin_add_member(
  p_email text,
  p_display_name text,
  p_student_no text,
  p_role public.user_role,
  p_class uuid
) returns text
language plpgsql security definer set search_path = public, auth as $$
declare
  v_email text := lower(trim(p_email));
  v_user uuid;
begin
  perform public.require_admin();
  if v_email is null or v_email not like '%_@_%' then
    raise exception '이메일을 바르게 입력하세요' using errcode = '22023';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = v_email;
  if v_user is not null and exists (select 1 from public.profiles where id = v_user) then
    if v_user = auth.uid() then
      raise exception '자기 정보는 회원 목록에서 수정하세요' using errcode = '22023';
    end if;
    update public.profiles
    set display_name = coalesce(nullif(trim(p_display_name), ''), display_name),
        student_no = coalesce(nullif(trim(p_student_no), ''), student_no),
        role = p_role
    where id = v_user;
    if p_class is not null then
      insert into public.class_members (class_id, user_id, status, decided_at)
      values (p_class, v_user, 'approved', now())
      on conflict on constraint class_members_pkey
        do update set status = 'approved', decided_at = now();
    end if;
    return 'updated';
  end if;
  insert into public.member_invites (email, display_name, student_no, role, class_id, created_by)
  values (v_email, nullif(trim(p_display_name), ''), nullif(trim(p_student_no), ''), p_role, p_class, auth.uid())
  on conflict (email) do update
    set display_name = excluded.display_name,
        student_no = excluded.student_no,
        role = excluded.role,
        class_id = excluded.class_id,
        created_by = excluded.created_by,
        created_at = now();
  return 'invited';
end $$;

-- 함수는 로그인한 사용자만 부를 수 있고, 안에서 관리자인지 다시 확인한다.
-- Supabase는 새 함수에 anon 실행 권한을 기본으로 주므로 public과 anon 모두에서 회수한다
revoke all on function public.require_admin() from public, anon;
revoke all on function public.admin_list_members() from public, anon;
revoke all on function public.admin_update_member(uuid, text, text, public.user_role) from public, anon;
revoke all on function public.admin_delete_member(uuid) from public, anon;
revoke all on function public.admin_add_member(text, text, text, public.user_role, uuid) from public, anon;
grant execute on function public.require_admin() to authenticated;
grant execute on function public.admin_list_members() to authenticated;
grant execute on function public.admin_update_member(uuid, text, text, public.user_role) to authenticated;
grant execute on function public.admin_delete_member(uuid) to authenticated;
grant execute on function public.admin_add_member(text, text, text, public.user_role, uuid) to authenticated;
