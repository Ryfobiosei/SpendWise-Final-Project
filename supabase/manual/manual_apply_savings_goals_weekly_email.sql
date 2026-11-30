-- SpendWise savings goals and private weekly-summary email delivery tracking.
-- Create the timestamp helper here as well so this migration also works when
-- the initial SpendWise schema has not created the private helper schema yet.
create schema if not exists spendwise_private;
revoke all on schema spendwise_private from public, anon, authenticated;

create or replace function spendwise_private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at = statement_timestamp();
  return new;
end;
$function$;
revoke all on function spendwise_private.set_updated_at() from public, anon, authenticated;

create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  target_amount numeric(12, 2) not null,
  saved_amount numeric(12, 2) not null default 0,
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint savings_goals_name_length check (char_length(btrim(name)) between 1 and 80),
  constraint savings_goals_target_positive check (target_amount > 0),
  constraint savings_goals_saved_nonnegative check (saved_amount >= 0)
);

create index if not exists savings_goals_user_created_idx
  on public.savings_goals (user_id, created_at desc);

drop trigger if exists savings_goals_set_updated_at on public.savings_goals;
create trigger savings_goals_set_updated_at
before update on public.savings_goals
for each row execute function spendwise_private.set_updated_at();

alter table public.savings_goals enable row level security;
revoke all on table public.savings_goals from anon, authenticated;
grant select, insert, update, delete on table public.savings_goals to authenticated;

drop policy if exists savings_goals_select_own on public.savings_goals;
create policy savings_goals_select_own on public.savings_goals
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists savings_goals_insert_own on public.savings_goals;
create policy savings_goals_insert_own on public.savings_goals
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists savings_goals_update_own on public.savings_goals;
create policy savings_goals_update_own on public.savings_goals
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists savings_goals_delete_own on public.savings_goals;
create policy savings_goals_delete_own on public.savings_goals
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Only the Edge Function's service role can access this email idempotency table.
create table if not exists public.weekly_summary_email_deliveries (
  user_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (user_id, week_start),
  constraint weekly_summary_week_starts_monday check (extract(isodow from week_start) = 1)
);
alter table public.weekly_summary_email_deliveries enable row level security;
revoke all on table public.weekly_summary_email_deliveries from anon, authenticated;
grant all on table public.weekly_summary_email_deliveries to service_role;
