-- 테이블 사용 권한(GRANT). Supabase SQL Editor에서 0004 다음에 한 번 실행한다.
--
-- 최근 Supabase 프로젝트는 새로 만든 테이블에 anon·authenticated 권한을 자동으로 주지 않는다.
-- 그러면 RLS 정책이 있어도 "permission denied for table profiles"로 막힌다.
-- 여기서는 로그인한 사용자(authenticated)에게 앱이 쓰는 작업만 준다. 어느 행을 다룰 수 있는지는 RLS 정책이 정한다.
-- 로그인하지 않은 사용자(anon)에게는 테이블 권한을 주지 않는다.
-- 여러 번 실행해도 결과는 같다.

grant usage on schema public to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.classes to authenticated;
grant select, insert, update, delete on public.class_members to authenticated;
grant select, insert, update on public.rules_packs to authenticated;
grant select, insert, update on public.flights to authenticated;
grant select, insert, update, delete on public.member_invites to authenticated;

-- RLS 정책과 앱이 부르는 함수(정책 안의 함수도 호출한 사람의 권한으로 실행 여부를 확인한다)
grant execute on function public.my_role() to authenticated;
grant execute on function public.teaches(uuid) to authenticated;
grant execute on function public.teaches_student(uuid) to authenticated;
grant execute on function public.applied_to_my_class(uuid) to authenticated;
grant execute on function public.join_class(text) to authenticated;
