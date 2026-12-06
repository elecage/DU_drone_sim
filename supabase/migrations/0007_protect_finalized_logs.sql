-- 점수가 확정된 비행의 원본 로그 파일 보호. Supabase SQL Editor에서 0006 다음에 한 번 실행한다(여러 번 실행해도 안전).
--
-- 0006의 저장소 삭제 정책은 "본인 폴더"만 확인해서, 학생이 앱을 거치지 않고 저장소 API로
-- 교수가 점수를 확정한 기록의 로그 파일을 지울 수 있었다(그러면 교수가 리플레이를 볼 수 없다).
-- 학생 본인은 확정된 기록이 가리키는 파일을 지울 수 없게 한다. 앱은 표의 행을 먼저 지우고 파일을 지우므로
-- 정상적인 삭제에는 영향이 없다. 교수(담당 반 학생)·관리자는 0006과 같다.

drop policy if exists flight_logs_delete on storage.objects;
create policy flight_logs_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'flight-logs'
    and (
      (
        (storage.foldername(name))[1] = auth.uid()::text
        and not exists (
          select 1
          from public.flights f
          where f.log_path = storage.objects.name
            and (f.final_score is not null or f.finalized_by is not null)
        )
      )
      or public.teaches_student(((storage.foldername(name))[1])::uuid)
      or public.my_role() = 'admin'
    )
  );
