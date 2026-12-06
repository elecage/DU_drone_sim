-- 비행 기록 삭제. Supabase SQL Editor에서 0005 다음에 한 번 실행한다(여러 번 실행해도 안전).
--
-- 지울 수 있는 사람
--   - 학생: 본인 기록. 단, 교수가 점수를 확정한 기록은 지울 수 없다
--   - 교수: 담당 반에 승인된 학생의 기록
--   - 관리자: 모든 기록
-- 앱은 표의 행을 먼저 지우고(권한이 없으면 0행), 지워졌으면 저장소의 원본 로그 파일도 지운다.

grant delete on public.flights to authenticated;

drop policy if exists flights_delete on public.flights;
create policy flights_delete on public.flights for delete to authenticated
  using (
    (user_id = auth.uid() and final_score is null and finalized_by is null)
    or public.teaches_student(user_id)
    or public.my_role() = 'admin'
  );

-- 원본 로그 파일({사용자 id}/{비행 id}.f32.gz) 삭제: 표와 같은 사람
drop policy if exists flight_logs_delete on storage.objects;
create policy flight_logs_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'flight-logs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.teaches_student(((storage.foldername(name))[1])::uuid)
      or public.my_role() = 'admin'
    )
  );
