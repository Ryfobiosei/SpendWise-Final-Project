-- SpendWise: savings transfers, recurring reminders, and first-run setup.
-- Safe to re-run in the Supabase SQL editor.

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

-- Create the savings-goal base table too, so this manual setup can be applied
-- safely when the older savings-goal script was not run in this project.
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

alter table public.profiles
  add column if not exists onboarding_completed boolean not null default false;
grant update (onboarding_completed) on table public.profiles to authenticated;

-- Existing manually entered progress is retained as an opening allocation.
-- NULL lets this data backfill happen once, including on repeated SQL runs.
alter table public.savings_goals
  add column if not exists opening_amount numeric(12, 2);
update public.savings_goals
set opening_amount = saved_amount
where opening_amount is null;
alter table public.savings_goals
  alter column opening_amount set default 0,
  alter column opening_amount set not null;
do $block$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'savings_goals_opening_nonnegative'
      and conrelid = 'public.savings_goals'::regclass
  ) then
    alter table public.savings_goals
      add constraint savings_goals_opening_nonnegative check (opening_amount >= 0);
  end if;
end;
$block$;
create unique index if not exists savings_goals_user_id_id_key
  on public.savings_goals (user_id, id);

create table if not exists public.savings_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id uuid not null,
  direction text not null,
  amount numeric(12, 2) not null,
  movement_date date not null default current_date,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint savings_movements_direction_valid check (direction in ('contribution', 'withdrawal')),
  constraint savings_movements_amount_positive check (amount > 0),
  constraint savings_movements_note_length check (char_length(note) <= 160),
  constraint savings_movements_goal_owner_fk foreign key (user_id, goal_id)
    references public.savings_goals (user_id, id) on delete cascade
);
create index if not exists savings_movements_user_goal_date_idx
  on public.savings_movements (user_id, goal_id, movement_date desc, created_at desc);
alter table public.savings_movements enable row level security;
revoke all on table public.savings_movements from anon, authenticated;
grant select on table public.savings_movements to authenticated;
drop policy if exists savings_movements_select_own on public.savings_movements;
create policy savings_movements_select_own on public.savings_movements
  for select to authenticated using ((select auth.uid()) = user_id);

-- Clients cannot edit the saved amount or write transfer rows directly.
revoke all on table public.savings_goals from anon, authenticated;
grant select, delete on table public.savings_goals to authenticated;
grant insert (name, target_amount, target_date) on table public.savings_goals to authenticated;
grant update (name, target_amount, target_date) on table public.savings_goals to authenticated;

create or replace function public.record_savings_movement(
  p_goal_id uuid,
  p_direction text,
  p_amount numeric,
  p_movement_date date default current_date,
  p_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_opening_amount numeric(12, 2);
  v_goal_balance numeric(12, 2);
  v_movement_id uuid;
  v_note text := coalesce(p_note, '');
begin
  if v_user_id is null then raise exception 'Sign in to move money toward a savings goal.'; end if;
  if p_direction not in ('contribution', 'withdrawal') then raise exception 'Choose a contribution or withdrawal.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000000 or round(p_amount, 2) <> p_amount then
    raise exception 'Enter a positive amount with up to two decimal places.';
  end if;
  if p_movement_date is null or p_movement_date > current_date then raise exception 'Choose today or an earlier date.'; end if;
  if char_length(v_note) > 160 then raise exception 'Notes can be up to 160 characters.'; end if;

  select goal.opening_amount into v_opening_amount
  from public.savings_goals as goal
  where goal.id = p_goal_id and goal.user_id = v_user_id
  for update;
  if not found then raise exception 'That savings goal was not found in your account.'; end if;

  select coalesce(v_opening_amount + sum(
    case when movement.direction = 'contribution' then movement.amount else -movement.amount end
  ), v_opening_amount)
  into v_goal_balance
  from public.savings_movements as movement
  where movement.user_id = v_user_id and movement.goal_id = p_goal_id;

  if p_direction = 'withdrawal' and p_amount > v_goal_balance then
    raise exception 'A withdrawal cannot be larger than the amount saved toward this goal.';
  end if;

  insert into public.savings_movements (user_id, goal_id, direction, amount, movement_date, note)
  values (v_user_id, p_goal_id, p_direction, p_amount, p_movement_date, v_note)
  returning id into v_movement_id;
  return v_movement_id;
end;
$function$;
revoke all on function public.record_savings_movement(uuid, text, numeric, date, text) from public, anon;
grant execute on function public.record_savings_movement(uuid, text, numeric, date, text) to authenticated;

create table if not exists public.recurring_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid not null,
  type text not null,
  amount numeric(12, 2) not null,
  description text not null default '',
  frequency text not null,
  day_of_month smallint not null default 1,
  next_due_date date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recurring_templates_type_valid check (type in ('income', 'expense')),
  constraint recurring_templates_amount_positive check (amount > 0),
  constraint recurring_templates_description_length check (char_length(description) between 1 and 160),
  constraint recurring_templates_frequency_valid check (frequency in ('weekly', 'monthly')),
  constraint recurring_templates_day_valid check (day_of_month between 1 and 31),
  constraint recurring_templates_category_owner_type_fk foreign key (user_id, category_id, type)
    references public.categories (user_id, id, type) on delete no action
);
create index if not exists recurring_templates_user_due_idx
  on public.recurring_templates (user_id, is_active, next_due_date);
drop trigger if exists recurring_templates_set_updated_at on public.recurring_templates;
create trigger recurring_templates_set_updated_at
before update on public.recurring_templates
for each row execute function spendwise_private.set_updated_at();
alter table public.recurring_templates enable row level security;
revoke all on table public.recurring_templates from anon, authenticated;
grant select, insert, update, delete on table public.recurring_templates to authenticated;
drop policy if exists recurring_templates_select_own on public.recurring_templates;
create policy recurring_templates_select_own on public.recurring_templates
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists recurring_templates_insert_own on public.recurring_templates;
create policy recurring_templates_insert_own on public.recurring_templates
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists recurring_templates_update_own on public.recurring_templates;
create policy recurring_templates_update_own on public.recurring_templates
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists recurring_templates_delete_own on public.recurring_templates;
create policy recurring_templates_delete_own on public.recurring_templates
  for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function spendwise_private.next_recurring_date(
  p_due_date date,
  p_frequency text,
  p_day_of_month integer
)
returns date
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_next_month date;
  v_last_day integer;
begin
  if p_frequency = 'weekly' then return p_due_date + 7; end if;
  if p_frequency <> 'monthly' then raise exception 'Unsupported recurring frequency.'; end if;
  v_next_month := (date_trunc('month', p_due_date)::date + interval '1 month')::date;
  v_last_day := extract(day from (v_next_month + interval '1 month - 1 day')::date)::integer;
  return v_next_month + least(p_day_of_month, v_last_day) - 1;
end;
$function$;
revoke all on function spendwise_private.next_recurring_date(date, text, integer) from public, anon, authenticated;

-- One user confirmation logs one occurrence for today, then advances the due
-- date beyond today. Skip advances the schedule without creating a transaction.
create or replace function public.record_recurring_occurrence(p_template_id uuid, p_action text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_template public.recurring_templates%rowtype;
  v_next_due date;
  v_transaction_id uuid;
begin
  if v_user_id is null then raise exception 'Sign in to update recurring reminders.'; end if;
  if p_action not in ('log', 'skip') then raise exception 'Choose whether to log or skip this reminder.'; end if;

  select * into v_template
  from public.recurring_templates as template
  where template.id = p_template_id and template.user_id = v_user_id and template.is_active
  for update;
  if not found then raise exception 'That recurring reminder was not found or is paused.'; end if;
  if v_template.next_due_date > current_date then raise exception 'This recurring reminder is not due yet.'; end if;

  if p_action = 'log' then
    insert into public.transactions (user_id, category_id, type, amount, description, transaction_date)
    values (v_user_id, v_template.category_id, v_template.type, v_template.amount, v_template.description, current_date)
    returning id into v_transaction_id;
  end if;

  v_next_due := spendwise_private.next_recurring_date(v_template.next_due_date, v_template.frequency, v_template.day_of_month);
  while v_next_due <= current_date loop
    v_next_due := spendwise_private.next_recurring_date(v_next_due, v_template.frequency, v_template.day_of_month);
  end loop;
  update public.recurring_templates set next_due_date = v_next_due where id = v_template.id and user_id = v_user_id;
  return v_transaction_id;
end;
$function$;
revoke all on function public.record_recurring_occurrence(uuid, text) from public, anon;
grant execute on function public.record_recurring_occurrence(uuid, text) to authenticated;

create or replace function public.complete_spendwise_onboarding(
  p_budget_category_id uuid default null,
  p_budget_amount numeric default null,
  p_budget_month date default (date_trunc('month', current_date)::date)
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Sign in to finish setup.'; end if;
  if (p_budget_category_id is null) <> (p_budget_amount is null) then
    raise exception 'Choose both a budget category and an amount, or leave both blank.';
  end if;
  if p_budget_category_id is not null then
    if p_budget_amount <= 0 or p_budget_amount >= 10000000000 or round(p_budget_amount, 2) <> p_budget_amount then
      raise exception 'Enter a positive monthly budget with up to two decimal places.';
    end if;
    if p_budget_month is null or extract(day from p_budget_month) <> 1 then
      raise exception 'Choose a valid budget month.';
    end if;
    if not exists (
      select 1 from public.categories as category
      where category.id = p_budget_category_id and category.user_id = v_user_id and category.type = 'expense'
    ) then raise exception 'Choose one of your expense categories.'; end if;

    insert into public.budgets (user_id, category_id, amount, budget_month, category_type)
    values (v_user_id, p_budget_category_id, p_budget_amount, p_budget_month, 'expense')
    on conflict (user_id, category_id, budget_month) do nothing;
  end if;

  update public.profiles set onboarding_completed = true where id = v_user_id;
  if not found then raise exception 'Your SpendWise profile was not found.'; end if;
end;
$function$;
revoke all on function public.complete_spendwise_onboarding(uuid, numeric, date) from public, anon;
grant execute on function public.complete_spendwise_onboarding(uuid, numeric, date) to authenticated;

-- Existing users with financial activity should not be interrupted by setup.
update public.profiles as profile
set onboarding_completed = true
where profile.onboarding_completed = false
  and (
    exists (select 1 from public.transactions as transaction where transaction.user_id = profile.id)
    or exists (select 1 from public.budgets as budget where budget.user_id = profile.id)
    or exists (select 1 from public.savings_goals as goal where goal.user_id = profile.id)
  );

-- New accounts receive five useful starter categories and can add others later.
create or replace function spendwise_private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  new_full_name text;
begin
  new_full_name := left(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), 80);
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new_full_name, 'SpendWise user'))
  on conflict (id) do nothing;

  insert into public.categories (user_id, name, type)
  values
    (new.id, 'Food', 'expense'),
    (new.id, 'Transport', 'expense'),
    (new.id, 'Bills', 'expense'),
    (new.id, 'Salary', 'income'),
    (new.id, 'Other Income', 'income')
  on conflict do nothing;
  return new;
end;
$function$;
revoke all on function spendwise_private.handle_new_auth_user() from public, anon, authenticated;
