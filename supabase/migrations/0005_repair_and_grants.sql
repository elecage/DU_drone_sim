-- 빠진 설정 채우기 + 테이블 사용 권한(GRANT). Supabase SQL Editor에서 0004 다음에 한 번 실행한다.
--
-- 1) 0002(첫 로그인 프로필 자동 생성, 반 참가, 비행 로그 저장소)가 빠진 DB가 있어 그 내용을 다시 넣는다.
--    0002를 이미 실행한 DB에서도 그대로 실행할 수 있게 모두 "있으면 바꾸고 없으면 만든다"로 썼다.
-- 2) 최근 Supabase 프로젝트는 새 테이블에 authenticated 권한을 자동으로 주지 않아
--    RLS 정책이 있어도 "permission denied for table profiles"로 막힌다. 앱이 쓰는 작업만 준다.
--    어느 행을 다룰 수 있는지는 RLS 정책이 정하고, 로그인하지 않은 사용자(anon)에게는 테이블 권한을 주지 않는다.
-- 몇 번을 실행해도 결과는 같다.

-- ── 1. 0002 내용 ───────────────────────────────────────────

-- 첫 로그인 때 프로필 생성(함수는 0004의 것을 쓴다: 미리 등록한 이름·학번·역할·반 적용)
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 트리거가 없던 동안 가입한 사용자에게도 프로필을 만든다
insert into public.profiles (id, display_name)
select u.id, coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(u.email, '@', 1), '이름 없음')
from auth.users u
on conflict (id) do nothing;

-- 초대 코드로 반 참가 신청
create or replace function public.join_class(p_code text) returns table (class_id uuid, class_name text, status public.member_status)
language plpgsql security definer set search_path = public as $$
declare
  v_class public.classes;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다' using errcode = '28000';
  end if;
  select * into v_class from public.classes c where c.invite_code = lower(trim(p_code));
  if not found then
    raise exception '초대 코드를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  insert into public.class_members (class_id, user_id)
  values (v_class.id, auth.uid())
  on conflict on constraint class_members_pkey do nothing;
  return query
    select m.class_id, v_class.name, m.status
    from public.class_members m
    where m.class_id = v_class.id and m.user_id = auth.uid();
end $$;

-- 교수는 승인 대기 중인 신청자의 이름도 봐야 한다
create or replace function public.applied_to_my_class(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.class_members m join public.classes c on c.id = m.class_id
    where m.user_id = p_user and c.professor_id = auth.uid()
  )
$$;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or public.applied_to_my_class(id) or public.my_role() = 'admin');

drop policy if exists members_self_cancel on public.class_members;
create policy members_self_cancel on public.class_members for delete
  using (user_id = auth.uid());

-- 비행 기록 표: 학생 본인은 반이 승인된 경우에만 class_id를 달 수 있다
drop policy if exists flights_self_insert on public.flights;
create policy flights_self_insert on public.flights for insert
  with check (
    user_id = auth.uid()
    and final_score is null
    and finalized_by is null
    and (
      class_id is null
      or exists (
        select 1 from public.class_members m
        where m.class_id = flights.class_id and m.user_id = auth.uid() and m.status = 'approved'
      )
    )
  );

-- 비행 로그 저장소(비공개 버킷). 경로: {사용자 id}/{비행 id}.f32.gz
insert into storage.buckets (id, name, public, file_size_limit)
values ('flight-logs', 'flight-logs', false, 10485760)
on conflict (id) do nothing;

drop policy if exists flight_logs_insert_own on storage.objects;
create policy flight_logs_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'flight-logs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists flight_logs_read on storage.objects;
create policy flight_logs_read on storage.objects for select to authenticated
  using (
    bucket_id = 'flight-logs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.teaches_student(((storage.foldername(name))[1])::uuid)
      or public.my_role() = 'admin'
    )
  );

-- 앱이 쓰는 규정팩 버전(0003과 같은 내용). 비행 기록이 이 버전을 가리킨다
insert into public.rules_packs (id, version, body, status)
values ('ts-1jong', '2021.03.04-draft.2', $json${"id":"ts-1jong","version":"2021.03.04-draft.2","title":"무인멀티콥터(1종) 실기시험 규정팩 초안","source":"한국교통안전공단 초경량비행장치 조종자 실기시험표준서(2021.3.4 제정), 1종 실기시험 세부 평가기준","status":"draft","notes":["좌표는 ENU(m), 원점 = A지점(호버링 위치) 지면, +y = E지점 방향, +x = 조종자 기준 오른쪽.","course.verified=false 인 좌표는 표준서 도면(시험장 규격) 판독값이므로 교수 검수 후 확정한다.","정성 항목(속도 일정성, 과도한 에일러론 등)의 수치 기준은 교관 합의 전까지 비워 둔다.","draft.2: 기수 방향 ±15°, 이동 중 멈춤 판정(속도 0.3m/s 미만이 0.5초 이상이면 머뭇거림, 3초 이상이면 멈춤) 추가. 수치는 교수 검수 후 확정."],"course":{"verified":false,"field_m":[35.0,80.0],"points":{"P":{"xy":[0.0,-22.5],"label":"조종자 위치"},"H":{"xy":[0.0,-7.5],"label":"이착륙장(최초 이륙지점)"},"A":{"xy":[0.0,0.0],"label":"호버링 위치"},"B":{"xy":[-7.5,0.0],"label":"B지점"},"C":{"xy":[0.0,7.5],"label":"C지점"},"D":{"xy":[7.5,0.0],"label":"D지점"},"E":{"xy":[0.0,40.0],"label":"E지점"},"F_right":{"xy":[5.0,-5.5],"label":"비상착륙장(우)","verified":false},"F_left":{"xy":[-5.0,-10.0],"label":"비상착륙장(좌)","verified":false}},"landing_pad_m":2.0,"examiner_offset_from_p_m":1.0},"tolerances":{"base_altitude_skid_m":[3.0,5.0],"altitude_band_m":0.5,"position_radius_m":1.0,"path_lateral_m":1.0,"e_point_longitudinal_m":5.0,"hover_min_s":5.0,"e_point_hover_s":[3.0,5.0],"circle_radius_m":7.5,"triangle_rise_m":7.5,"emergency_climb_m":2.0,"emergency_speed_factor":1.5,"emergency_pause_altitude_m":1.0,"landing_corrections_max":1,"heading_tolerance_deg":15.0,"stop_speed_mps":0.3,"hesitation_min_s":0.5,"stop_fault_s":3.0},"maneuvers":[{"id":"takeoff","name":"이륙비행","mode":"any"},{"id":"hover","name":"공중 정지비행(호버링)","mode":"any"},{"id":"straight","name":"직진 및 후진 수평비행","mode":"any"},{"id":"triangle","name":"삼각비행","mode":"any"},{"id":"circle","name":"원주비행(러더턴)","mode":"any"},{"id":"emergency","name":"비상조작","mode":"any"},{"id":"normal_landing","name":"정상접근 및 착륙","mode":"atti"},{"id":"crosswind_landing","name":"측풍접근 및 착륙","mode":"any"}]}$json$::jsonb, 'active')
on conflict (id, version) do nothing;

-- ── 2. 테이블 사용 권한 ─────────────────────────────────────

grant usage on schema public to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.classes to authenticated;
grant select, insert, update, delete on public.class_members to authenticated;
grant select, insert, update on public.rules_packs to authenticated;
grant select, insert, update on public.flights to authenticated;
grant select, insert, update, delete on public.member_invites to authenticated;

-- RLS 정책과 앱이 부르는 함수
revoke all on function public.join_class(text) from public, anon;
grant execute on function public.my_role() to authenticated;
grant execute on function public.teaches(uuid) to authenticated;
grant execute on function public.teaches_student(uuid) to authenticated;
grant execute on function public.applied_to_my_class(uuid) to authenticated;
grant execute on function public.join_class(text) to authenticated;
