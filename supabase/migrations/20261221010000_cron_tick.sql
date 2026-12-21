-- GitHub Actions 예약 실행이 몇 시간씩 밀려서, Supabase 크론이 10분마다 cron-tick 함수를 불러요.
-- 함수가 시각을 보고 동기화(매시간)와 전쟁 종료 감시(종료 30분 전)를 실행해요.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'cron-tick';

select cron.schedule(
  'cron-tick',
  '*/10 * * * *',
  $$ select net.http_post(
       url := 'https://itypobkebkxsttjsofkb.supabase.co/functions/v1/cron-tick',
       headers := '{"Content-Type":"application/json"}'::jsonb,
       body := '{}'::jsonb,
       timeout_milliseconds := 20000
     ) $$
);
