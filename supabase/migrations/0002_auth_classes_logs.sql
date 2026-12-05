-- 로그인·반 참가·비행 기록 저장에 필요한 것들.
-- Supabase SQL Editor에서 0001 다음에 한 번 실행한다.

-- 1. 첫 로그인 시 프로필 자동 생성 (역할은 항상 student로 시작)
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1),
      '이름 없음'
    )
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 이미 가입한 사용자(트리거 이전)에게도 프로필을 만든다
insert into public.profiles (id, display_name)
select u.id, coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1), '이름 없음')
from auth.users u
on conflict (id) do nothing;

-- 2. 초대 코드로 반 참가 신청. 학생은 classes 표를 직접 볼 수 없으므로 이 함수로만 찾는다.
create function public.join_class(p_code text) returns table (class_id uuid, class_name text, status public.member_status)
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

revoke all on function public.join_class(text) from public;
grant execute on function public.join_class(text) to authenticated;

-- 3. 교수는 승인 대기 중인 신청자의 이름도 봐야 한다(비행 기록은 승인 후에만).
create function public.applied_to_my_class(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.class_members m join public.classes c on c.id = m.class_id
    where m.user_id = p_user and c.professor_id = auth.uid()
  )
$$;

drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or public.applied_to_my_class(id) or public.my_role() = 'admin');

-- 학생이 신청을 취소할 수 있게 한다
create policy members_self_cancel on public.class_members for delete
  using (user_id = auth.uid());

-- 4. 규정팩 초안 등록 (rules/ts-1jong.json 과 같은 내용).
-- 앱은 저장소의 JSON을 쓰고, DB 사본은 비행 기록이 어떤 판정 기준으로 채점됐는지 남기는 용도다.
insert into public.rules_packs (id, version, body, status)
values ('ts-1jong', '2021.03.04-draft.1', $json${"id":"ts-1jong","version":"2021.03.04-draft.1","title":"무인멀티콥터(1종) 실기시험 규정팩 초안","source":"한국교통안전공단 초경량비행장치 조종자 실기시험표준서(2021.3.4 제정), 1종 실기시험 세부 평가기준","status":"draft","notes":["좌표는 ENU(m), 원점 = A지점(호버링 위치) 지면, +y = E지점 방향, +x = 조종자 기준 오른쪽.","course.verified=false 인 좌표는 표준서 도면(시험장 규격) 판독값이므로 교수 검수 후 확정한다.","정성 항목(속도 일정성, 과도한 에일러론 등)의 수치 기준은 교관 합의 전까지 비워 둔다."],"course":{"verified":false,"field_m":[35.0,80.0],"points":{"P":{"xy":[0.0,-22.5],"label":"조종자 위치"},"H":{"xy":[0.0,-7.5],"label":"이착륙장(최초 이륙지점)"},"A":{"xy":[0.0,0.0],"label":"호버링 위치"},"B":{"xy":[-7.5,0.0],"label":"B지점"},"C":{"xy":[0.0,7.5],"label":"C지점"},"D":{"xy":[7.5,0.0],"label":"D지점"},"E":{"xy":[0.0,40.0],"label":"E지점"},"F_right":{"xy":[5.0,-5.5],"label":"비상착륙장(우)","verified":false},"F_left":{"xy":[-5.0,-10.0],"label":"비상착륙장(좌)","verified":false}},"landing_pad_m":2.0,"examiner_offset_from_p_m":1.0},"tolerances":{"base_altitude_skid_m":[3.0,5.0],"altitude_band_m":0.5,"position_radius_m":1.0,"path_lateral_m":1.0,"e_point_longitudinal_m":5.0,"hover_min_s":5.0,"e_point_hover_s":[3.0,5.0],"circle_radius_m":7.5,"triangle_rise_m":7.5,"emergency_climb_m":2.0,"emergency_speed_factor":1.5,"emergency_pause_altitude_m":1.0,"landing_corrections_max":1},"maneuvers":[{"id":"takeoff","name":"이륙비행","mode":"any"},{"id":"hover","name":"공중 정지비행(호버링)","mode":"any"},{"id":"straight","name":"직진 및 후진 수평비행","mode":"any"},{"id":"triangle","name":"삼각비행","mode":"any"},{"id":"circle","name":"원주비행(러더턴)","mode":"any"},{"id":"emergency","name":"비상조작","mode":"any"},{"id":"normal_landing","name":"정상접근 및 착륙","mode":"atti"},{"id":"crosswind_landing","name":"측풍접근 및 착륙","mode":"any"}]}$json$::jsonb, 'active')
on conflict (id, version) do nothing;

-- 5. 비행 로그 저장소(비공개 버킷). 경로: {사용자 id}/{비행 id}.f32.gz
insert into storage.buckets (id, name, public, file_size_limit)
values ('flight-logs', 'flight-logs', false, 10485760)
on conflict (id) do nothing;

create policy flight_logs_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'flight-logs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy flight_logs_read on storage.objects for select to authenticated
  using (
    bucket_id = 'flight-logs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.teaches_student(((storage.foldername(name))[1])::uuid)
      or public.my_role() = 'admin'
    )
  );

-- 6. 비행 기록 표: 학생 본인은 반이 승인된 경우에만 class_id를 달 수 있다
drop policy flights_self_insert on public.flights;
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
