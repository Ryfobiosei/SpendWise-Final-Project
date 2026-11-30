-- Expense-entry shortcuts, reminders, draft inbox, and extraction rate limits.
-- Apply after 20261101120000_reset_financial_data.sql.
alter table public.profiles add column if not exists financial_data_epoch bigint not null default 0;

create table if not exists public.expense_capture_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  templates jsonb not null default '[]'::jsonb,
  reminder_enabled boolean not null default false,
  reminder_time text not null default '20:00',
  updated_at timestamptz not null default now(),
  constraint expense_capture_templates_valid check (jsonb_typeof(templates) = 'array' and jsonb_array_length(templates) <= 30 and octet_length(templates::text) <= 50000),
  constraint expense_capture_reminder_time_valid check (reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
create table if not exists public.expense_capture_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  rows jsonb not null default '[]'::jsonb,
  source jsonb not null default '{"kind":"manual"}'::jsonb,
  financial_data_epoch bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_capture_draft_name_valid check (char_length(btrim(name)) between 1 and 120),
  constraint expense_capture_draft_rows_valid check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) <= 100 and octet_length(rows::text) <= 150000),
  constraint expense_capture_draft_source_valid check (jsonb_typeof(source) = 'object' and octet_length(source::text) <= 16000),
  constraint expense_capture_draft_epoch_valid check (financial_data_epoch >= 0)
);
create index if not exists expense_capture_drafts_user_updated_idx on public.expense_capture_drafts(user_id, updated_at desc);

alter table public.expense_capture_preferences enable row level security;
alter table public.expense_capture_drafts enable row level security;
revoke all on public.expense_capture_preferences, public.expense_capture_drafts from anon, authenticated;
grant select, insert, update, delete on public.expense_capture_preferences, public.expense_capture_drafts to authenticated;
drop policy if exists expense_capture_preferences_own on public.expense_capture_preferences;
create policy expense_capture_preferences_own on public.expense_capture_preferences for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists expense_capture_drafts_own on public.expense_capture_drafts;
create policy expense_capture_drafts_own on public.expense_capture_drafts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop trigger if exists expense_capture_preferences_updated_at on public.expense_capture_preferences;
create trigger expense_capture_preferences_updated_at before update on public.expense_capture_preferences
  for each row execute function spendwise_private.set_updated_at();
drop trigger if exists expense_capture_drafts_updated_at on public.expense_capture_drafts;
create trigger expense_capture_drafts_updated_at before update on public.expense_capture_drafts
  for each row execute function spendwise_private.set_updated_at();

-- Old drafts on another device cannot silently restore data after a reset.
create or replace function spendwise_private.check_capture_epoch()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare v_epoch bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 714));
  select financial_data_epoch into v_epoch from public.profiles where id = new.user_id;
  if v_epoch is null or new.financial_data_epoch <> v_epoch then
    raise exception 'Your financial data was reset. Discard this stale expense draft.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
revoke all on function spendwise_private.check_capture_epoch() from public, anon, authenticated;
drop trigger if exists expense_capture_drafts_epoch on public.expense_capture_drafts;
create trigger expense_capture_drafts_epoch before insert or update on public.expense_capture_drafts
  for each row execute function spendwise_private.check_capture_epoch();

-- Rate limits remain across a financial reset, avoiding a reset-based bypass.
create table if not exists public.expense_extraction_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_start timestamptz not null,
  minute_count integer not null,
  day_start date not null,
  day_count integer not null
);
alter table public.expense_extraction_limits enable row level security;
revoke all on public.expense_extraction_limits from anon, authenticated;
create or replace function public.claim_expense_extraction()
returns boolean language plpgsql security definer set search_path = '' as $function$
declare v_user uuid := auth.uid(); v_now timestamptz := statement_timestamp(); v_ok boolean;
begin
  if v_user is null then raise exception 'Sign in before scanning a document.' using errcode = '42501'; end if;
  insert into public.expense_extraction_limits as lim(user_id,minute_start,minute_count,day_start,day_count)
  values(v_user,date_trunc('minute',v_now),1,(v_now at time zone 'UTC')::date,1)
  on conflict(user_id) do update set
    minute_start = date_trunc('minute',v_now),
    minute_count = case when lim.minute_start = date_trunc('minute',v_now) then lim.minute_count+1 else 1 end,
    day_start = (v_now at time zone 'UTC')::date,
    day_count = case when lim.day_start = (v_now at time zone 'UTC')::date then lim.day_count+1 else 1 end
  where (lim.minute_start <> date_trunc('minute',v_now) or lim.minute_count < 5)
    and (lim.day_start <> (v_now at time zone 'UTC')::date or lim.day_count < 50)
  returning true into v_ok;
  return coalesce(v_ok,false);
end;
$function$;
revoke all on function public.claim_expense_extraction() from public, anon;
grant execute on function public.claim_expense_extraction() to authenticated;

create or replace function public.reset_spendwise_data(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_user_id is null then
    raise exception 'Password verification is required to reset your data.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 714));
  perform 1 from auth.users where id = p_user_id for update;
  if not found then raise exception 'Account not found.'; end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then raise exception 'Profile not found.'; end if;
  delete from public.expense_capture_drafts where user_id = p_user_id;
  delete from public.expense_capture_preferences where user_id = p_user_id;
  delete from public.savings_movements where user_id = p_user_id;
  delete from public.savings_goals where user_id = p_user_id;
  delete from public.recurring_templates where user_id = p_user_id;
  delete from public.budgets where user_id = p_user_id;
  delete from public.transactions where user_id = p_user_id;
  delete from public.categories where user_id = p_user_id;
  delete from public.weekly_summary_email_deliveries where user_id = p_user_id;
  insert into public.categories(user_id,name,type) values
    (p_user_id,'Food','expense'),(p_user_id,'Transport','expense'),(p_user_id,'Bills','expense'),
    (p_user_id,'Salary','income'),(p_user_id,'Other Income','income');
  update public.profiles set onboarding_completed = false, financial_data_epoch = financial_data_epoch+1 where id = p_user_id;
end;
$function$;
revoke all on function public.reset_spendwise_data(uuid) from public, anon, authenticated;
grant execute on function public.reset_spendwise_data(uuid) to service_role;
