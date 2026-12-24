-- Fault reports go after 30 days even when no new one arrives.
select cron.schedule('expire-app-errors', '35 3 * * *', $$delete from public.app_errors where last_at < now() - interval '30 days'$$);
