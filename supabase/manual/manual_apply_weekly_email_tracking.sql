-- Run this in the SQL Editor for the amque project (the app's Auth and data project).
-- The Edge Function uses the amque project's server key to access this table.
-- Safe to run again.
create table if not exists public.weekly_summary_email_deliveries (
  user_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (user_id, week_start),
  constraint weekly_summary_week_starts_monday check (extract(isodow from week_start) = 1)
);

alter table public.weekly_summary_email_deliveries enable row level security;
revoke all on table public.weekly_summary_email_deliveries from public, anon, authenticated;
grant all on table public.weekly_summary_email_deliveries to service_role;
