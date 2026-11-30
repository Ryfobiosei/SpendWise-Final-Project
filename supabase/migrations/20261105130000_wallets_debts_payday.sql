-- Wallet balances, transfers, debts, payday reservations, reset-safe batch writes.
-- Apply after 20261105120000_expense_capture.sql.
create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'cash',
  opening_balance numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wallets_name_valid check(char_length(btrim(name)) between 1 and 80),
  constraint wallets_kind_valid check(kind in ('cash','bank','momo','other')),
  constraint wallets_owner_id_unique unique(user_id,id)
);
alter table public.transactions add column if not exists wallet_id uuid;
do $block$ begin
  if not exists(select 1 from pg_constraint where conname='transactions_wallet_owner_fk' and conrelid='public.transactions'::regclass) then
    alter table public.transactions add constraint transactions_wallet_owner_fk foreign key(user_id,wallet_id)
      references public.wallets(user_id,id) on delete no action;
  end if;
end; $block$;
create index if not exists transactions_user_wallet_idx on public.transactions(user_id,wallet_id);

create table if not exists public.money_operations (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null,
  payload jsonb not null,
  result_id uuid,
  created_at timestamptz not null default now(),
  constraint money_operations_kind_valid check(kind in ('transfer','adjustment','loan','repayment')),
  constraint money_operations_owner_unique unique(user_id,id)
);
create table if not exists public.wallet_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  wallet_id uuid not null,
  amount numeric(12,2) not null,
  kind text not null,
  entry_date date not null,
  note text not null default '',
  operation_id uuid not null,
  created_at timestamptz not null default now(),
  constraint wallet_entries_amount_nonzero check(amount<>0),
  constraint wallet_entries_kind_valid check(kind in ('transfer','loan','repayment','adjustment')),
  constraint wallet_entries_note_valid check(char_length(note)<=500),
  constraint wallet_entries_wallet_owner_fk foreign key(user_id,wallet_id) references public.wallets(user_id,id) on delete no action,
  constraint wallet_entries_operation_owner_fk foreign key(user_id,operation_id) references public.money_operations(user_id,id) on delete no action
);
create index if not exists wallet_entries_user_wallet_date_idx on public.wallet_entries(user_id,wallet_id,entry_date desc);
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  person text not null,
  direction text not null,
  principal numeric(12,2) not null,
  due_date date,
  notes text not null default '',
  created_at timestamptz not null default now(),
  constraint debts_person_valid check(char_length(btrim(person)) between 1 and 120),
  constraint debts_direction_valid check(direction in ('payable','receivable')),
  constraint debts_principal_positive check(principal>0),
  constraint debts_notes_valid check(char_length(notes)<=500),
  constraint debts_owner_id_unique unique(user_id,id)
);
create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  debt_id uuid not null,
  wallet_id uuid not null,
  principal_amount numeric(12,2) not null,
  interest_amount numeric(12,2) not null default 0,
  payment_date date not null,
  note text not null default '',
  request_id uuid not null,
  created_at timestamptz not null default now(),
  constraint debt_payments_amounts_valid check(principal_amount>=0 and interest_amount>=0 and principal_amount+interest_amount>0),
  constraint debt_payments_note_valid check(char_length(note)<=500),
  constraint debt_payments_request_unique unique(user_id,request_id),
  constraint debt_payments_debt_owner_fk foreign key(user_id,debt_id) references public.debts(user_id,id) on delete no action,
  constraint debt_payments_wallet_owner_fk foreign key(user_id,wallet_id) references public.wallets(user_id,id) on delete no action,
  constraint debt_payments_operation_owner_fk foreign key(user_id,request_id) references public.money_operations(user_id,id) on delete no action
);
create index if not exists debt_payments_user_debt_idx on public.debt_payments(user_id,debt_id,payment_date desc);
create table if not exists public.payday_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  income_transaction_id uuid not null references public.transactions(id) on delete cascade,
  allocations jsonb not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payday_plans_status_valid check(status in ('active','completed')),
  constraint payday_plans_allocations_valid check(jsonb_typeof(allocations)='array' and jsonb_array_length(allocations) between 1 and 50 and octet_length(allocations::text)<=30000),
  constraint payday_plans_income_unique unique(user_id,income_transaction_id)
);

alter table public.wallets enable row level security;
alter table public.wallet_entries enable row level security;
alter table public.money_operations enable row level security;
alter table public.debts enable row level security;
alter table public.debt_payments enable row level security;
alter table public.payday_plans enable row level security;
revoke all on public.wallets,public.wallet_entries,public.money_operations,public.debts,public.debt_payments,public.payday_plans from anon,authenticated;
grant select,insert,update,delete on public.wallets to authenticated;
grant select on public.wallet_entries,public.money_operations,public.debts,public.debt_payments,public.payday_plans to authenticated;
grant delete on public.payday_plans to authenticated;
grant update(status) on public.payday_plans to authenticated;
drop policy if exists wallets_own on public.wallets;
create policy wallets_own on public.wallets for all to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
drop policy if exists wallet_entries_own on public.wallet_entries;
create policy wallet_entries_own on public.wallet_entries for select to authenticated using((select auth.uid())=user_id);
drop policy if exists money_operations_own on public.money_operations;
create policy money_operations_own on public.money_operations for select to authenticated using((select auth.uid())=user_id);
drop policy if exists debts_own on public.debts;
create policy debts_own on public.debts for select to authenticated using((select auth.uid())=user_id);
drop policy if exists debt_payments_own on public.debt_payments;
create policy debt_payments_own on public.debt_payments for select to authenticated using((select auth.uid())=user_id);
drop policy if exists payday_plans_own on public.payday_plans;
create policy payday_plans_own on public.payday_plans for all to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
drop trigger if exists wallets_updated_at on public.wallets;
create trigger wallets_updated_at before update on public.wallets for each row execute function spendwise_private.set_updated_at();
drop trigger if exists payday_plans_updated_at on public.payday_plans;
create trigger payday_plans_updated_at before update on public.payday_plans for each row execute function spendwise_private.set_updated_at();

create or replace function spendwise_private.prevent_payday_reactivation()
returns trigger language plpgsql set search_path='' as $function$
begin
  if old.status='completed' and new.status<>'completed' then
    raise exception 'A completed payday plan cannot reserve funds again. Create a plan for new income.';
  end if;
  return new;
end;
$function$;
revoke all on function spendwise_private.prevent_payday_reactivation() from public,anon,authenticated;
drop trigger if exists payday_plans_no_reactivation on public.payday_plans;
create trigger payday_plans_no_reactivation before update on public.payday_plans for each row execute function spendwise_private.prevent_payday_reactivation();

-- All ledger RPCs and the reset take the same account lock.
create or replace function spendwise_private.lock_financial_account()
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception 'Sign in before changing financial records.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text,714));
  if not exists(select 1 from public.profiles where id=v_user) then raise exception 'Profile not found.'; end if;
  return v_user;
end;
$function$;
revoke all on function spendwise_private.lock_financial_account() from public,anon,authenticated;

create or replace function spendwise_private.begin_money_operation(p_kind text,p_payload jsonb,p_request_id uuid)
returns boolean language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=auth.uid(); v_previous public.money_operations%rowtype;
begin
  if p_request_id is null then raise exception 'A request identifier is required.'; end if;
  select * into v_previous from public.money_operations where id=p_request_id;
  if found then
    if v_previous.user_id<>v_user or v_previous.kind<>p_kind or v_previous.payload<>p_payload then
      raise exception 'This request identifier was already used for different details. Start a new entry.';
    end if;
    return true;
  end if;
  insert into public.money_operations(id,user_id,kind,payload) values(p_request_id,v_user,p_kind,p_payload);
  return false;
end;
$function$;
revoke all on function spendwise_private.begin_money_operation(text,jsonb,uuid) from public,anon,authenticated;

create or replace function public.get_wallet_balances()
returns table(id uuid,name text,kind text,opening_balance numeric,balance numeric)
language sql stable security invoker set search_path='' as $function$
  select w.id,w.name,w.kind,w.opening_balance,
    w.opening_balance+coalesce((select sum(case when t.type='income' then t.amount else -t.amount end)
      from public.transactions t where t.user_id=auth.uid() and t.wallet_id=w.id),0)
    +coalesce((select sum(e.amount) from public.wallet_entries e where e.user_id=auth.uid() and e.wallet_id=w.id),0) as balance
  from public.wallets w where w.user_id=auth.uid() order by w.created_at,w.id;
$function$;
revoke all on function public.get_wallet_balances() from public,anon;
grant execute on function public.get_wallet_balances() to authenticated;

create or replace function public.get_debts()
returns table(id uuid,person text,direction text,principal numeric,due_date date,notes text,created_at timestamptz,repaid_amount numeric,outstanding numeric)
language sql stable security invoker set search_path='' as $function$
  select d.id,d.person,d.direction,d.principal,d.due_date,d.notes,d.created_at,
    coalesce(sum(p.principal_amount),0),d.principal-coalesce(sum(p.principal_amount),0)
  from public.debts d left join public.debt_payments p on p.debt_id=d.id and p.user_id=auth.uid()
  where d.user_id=auth.uid() group by d.id order by d.due_date nulls last,d.created_at desc;
$function$;
revoke all on function public.get_debts() from public,anon;
grant execute on function public.get_debts() to authenticated;

create or replace function public.record_expense_batch(p_rows jsonb,p_epoch bigint)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=spendwise_private.lock_financial_account(); v_epoch bigint; v_saved integer; v_ids jsonb;
begin
  select financial_data_epoch into v_epoch from public.profiles where id=v_user;
  if p_epoch is null or p_epoch<>v_epoch then raise exception 'Your financial data was reset. Discard these stale entries and start again.' using errcode='P0001'; end if;
  if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 100
    or octet_length(p_rows::text)>150000 then raise exception 'Enter between 1 and 100 transactions.'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r)<>'object'
    or coalesce(r->>'amount','') !~ '^[0-9]+(\.[0-9]{1,2})?$'
    or coalesce(r->>'transaction_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
    raise exception 'Each transaction needs a valid amount and YYYY-MM-DD date.';
  end if;
  if (select count(distinct r->>'id') from jsonb_array_elements(p_rows) r)<>jsonb_array_length(p_rows) then
    raise exception 'Each transaction must have its own identifier.';
  end if;
  if exists(select 1 from jsonb_to_recordset(p_rows) as r(id uuid,type text,amount numeric,category_id uuid,description text,transaction_date date,wallet_id uuid)
    where r.id is null or r.type is null or r.type not in('income','expense') or r.amount is null or r.amount<=0 or r.amount>=10000000000
      or r.amount<>round(r.amount,2) or r.transaction_date is null or char_length(coalesce(r.description,''))>500
      or not exists(select 1 from public.categories c where c.id=r.category_id and c.user_id=v_user and c.type=r.type)
      or (r.wallet_id is not null and not exists(select 1 from public.wallets w where w.id=r.wallet_id and w.user_id=v_user))) then
    raise exception 'Review each amount, date, category, and wallet before saving.';
  end if;
  if exists(select 1 from jsonb_to_recordset(p_rows) as r(id uuid,type text,amount numeric,category_id uuid,description text,transaction_date date,wallet_id uuid)
    join public.transactions t on t.id=r.id
    where t.user_id<>v_user or t.type<>r.type or t.amount<>r.amount or t.category_id<>r.category_id
      or t.description<>coalesce(r.description,'') or t.transaction_date<>r.transaction_date or t.wallet_id is distinct from r.wallet_id) then
    raise exception 'An entry identifier was already used for different details. Refresh before retrying.';
  end if;
  insert into public.transactions(id,user_id,type,amount,category_id,description,transaction_date,wallet_id)
    select r.id,v_user,r.type,r.amount,r.category_id,coalesce(r.description,''),r.transaction_date,r.wallet_id
    from jsonb_to_recordset(p_rows) as r(id uuid,type text,amount numeric,category_id uuid,description text,transaction_date date,wallet_id uuid)
    where not exists(select 1 from public.transactions t where t.id=r.id);
  get diagnostics v_saved=row_count;
  select jsonb_agg(r->>'id') into v_ids from jsonb_array_elements(p_rows) r;
  return jsonb_build_object('saved',v_saved,'ids',v_ids,'already_saved',v_saved=0);
end;
$function$;
revoke all on function public.record_expense_batch(jsonb,bigint) from public,anon;
grant execute on function public.record_expense_batch(jsonb,bigint) to authenticated;

create or replace function public.record_wallet_transfer(p_from_wallet_id uuid,p_to_wallet_id uuid,p_amount numeric,p_date date,p_fee numeric default 0,p_fee_category_id uuid default null,p_request_id uuid default gen_random_uuid())
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=spendwise_private.lock_financial_account(); v_payload jsonb;
begin
  if p_from_wallet_id is null or p_to_wallet_id is null or p_from_wallet_id=p_to_wallet_id
    or (select count(*) from public.wallets where user_id=v_user and id in(p_from_wallet_id,p_to_wallet_id))<>2 then raise exception 'Choose two different wallets belonging to your account.'; end if;
  if p_amount is null or p_amount<=0 or p_amount>=10000000000 or p_amount<>round(p_amount,2) or p_date is null
    or p_fee is null or p_fee<0 or p_fee>=10000000000 or p_fee<>round(p_fee,2) then raise exception 'Enter a positive transfer amount, valid date, and nonnegative fee.'; end if;
  if p_fee>0 and not exists(select 1 from public.categories where id=p_fee_category_id and user_id=v_user and type='expense') then raise exception 'Choose an expense category for the transfer fee.'; end if;
  v_payload:=jsonb_build_object('from',p_from_wallet_id,'to',p_to_wallet_id,'amount',p_amount,'date',p_date,'fee',p_fee,'feeCategory',p_fee_category_id);
  if spendwise_private.begin_money_operation('transfer',v_payload,p_request_id) then return p_request_id; end if;
  insert into public.wallet_entries(user_id,wallet_id,amount,kind,entry_date,note,operation_id) values
    (v_user,p_from_wallet_id,-p_amount,'transfer',p_date,'Transfer to another wallet',p_request_id),
    (v_user,p_to_wallet_id,p_amount,'transfer',p_date,'Transfer from another wallet',p_request_id);
  if p_fee>0 then insert into public.transactions(user_id,wallet_id,category_id,type,amount,description,transaction_date)
    values(v_user,p_from_wallet_id,p_fee_category_id,'expense',p_fee,'Wallet transfer fee',p_date); end if;
  return p_request_id;
end;
$function$;
revoke all on function public.record_wallet_transfer(uuid,uuid,numeric,date,numeric,uuid,uuid) from public,anon;
grant execute on function public.record_wallet_transfer(uuid,uuid,numeric,date,numeric,uuid,uuid) to authenticated;

create or replace function public.reconcile_wallet(p_wallet_id uuid,p_actual_balance numeric,p_date date,p_note text,p_request_id uuid default gen_random_uuid())
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=spendwise_private.lock_financial_account(); v_balance numeric; v_payload jsonb;
begin
  if not exists(select 1 from public.wallets where id=p_wallet_id and user_id=v_user) then raise exception 'Choose a wallet belonging to your account.'; end if;
  if p_actual_balance is null or abs(p_actual_balance)>=10000000000 or p_actual_balance<>round(p_actual_balance,2) or p_date is null or char_length(coalesce(p_note,''))>500 then raise exception 'Enter a valid actual balance, date, and note.'; end if;
  v_payload:=jsonb_build_object('wallet',p_wallet_id,'actual',p_actual_balance,'date',p_date,'note',coalesce(p_note,''));
  if spendwise_private.begin_money_operation('adjustment',v_payload,p_request_id) then return p_request_id; end if;
  select balance into v_balance from public.get_wallet_balances() where id=p_wallet_id;
  if p_actual_balance<>v_balance then insert into public.wallet_entries(user_id,wallet_id,amount,kind,entry_date,note,operation_id)
    values(v_user,p_wallet_id,p_actual_balance-v_balance,'adjustment',p_date,coalesce(p_note,''),p_request_id); end if;
  return p_request_id;
end;
$function$;
revoke all on function public.reconcile_wallet(uuid,numeric,date,text,uuid) from public,anon;
grant execute on function public.reconcile_wallet(uuid,numeric,date,text,uuid) to authenticated;

create or replace function public.create_debt(p_person text,p_direction text,p_principal numeric,p_due_date date,p_notes text,p_wallet_id uuid,p_date date,p_request_id uuid default gen_random_uuid())
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=spendwise_private.lock_financial_account(); v_payload jsonb; v_debt uuid:=gen_random_uuid();
begin
  if p_person is null or char_length(btrim(p_person)) not between 1 and 120 or p_direction is null or p_direction not in('payable','receivable')
    or p_principal is null or p_principal<=0 or p_principal>=10000000000 or p_principal<>round(p_principal,2)
    or char_length(coalesce(p_notes,''))>500 or p_date is null then raise exception 'Enter a person, debt direction, positive principal amount, and valid date.'; end if;
  if p_wallet_id is not null and not exists(select 1 from public.wallets where id=p_wallet_id and user_id=v_user) then raise exception 'Choose a wallet belonging to your account.'; end if;
  v_payload:=jsonb_build_object('person',btrim(p_person),'direction',p_direction,'principal',p_principal,'due',p_due_date,'notes',coalesce(p_notes,''),'wallet',p_wallet_id,'date',p_date);
  if spendwise_private.begin_money_operation('loan',v_payload,p_request_id) then select result_id into v_debt from public.money_operations where id=p_request_id; return v_debt; end if;
  insert into public.debts(id,user_id,person,direction,principal,due_date,notes) values(v_debt,v_user,btrim(p_person),p_direction,p_principal,p_due_date,coalesce(p_notes,''));
  update public.money_operations set result_id=v_debt where id=p_request_id;
  if p_wallet_id is not null then insert into public.wallet_entries(user_id,wallet_id,amount,kind,entry_date,note,operation_id)
    values(v_user,p_wallet_id,case when p_direction='payable' then p_principal else -p_principal end,'loan',p_date,btrim(p_person),p_request_id); end if;
  return v_debt;
end;
$function$;
revoke all on function public.create_debt(text,text,numeric,date,text,uuid,date,uuid) from public,anon;
grant execute on function public.create_debt(text,text,numeric,date,text,uuid,date,uuid) to authenticated;

create or replace function public.record_debt_payment(p_debt_id uuid,p_wallet_id uuid,p_principal numeric,p_interest numeric,p_interest_category_id uuid,p_date date,p_note text,p_request_id uuid default gen_random_uuid())
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=spendwise_private.lock_financial_account(); v_debt public.debts%rowtype; v_outstanding numeric; v_payload jsonb; v_payment uuid:=gen_random_uuid(); v_type text;
begin
  select * into v_debt from public.debts where id=p_debt_id and user_id=v_user;
  if not found then raise exception 'Choose a debt belonging to your account.'; end if;
  if not exists(select 1 from public.wallets where id=p_wallet_id and user_id=v_user) then raise exception 'Choose a wallet belonging to your account.'; end if;
  if p_principal is null or p_interest is null or p_principal<0 or p_interest<0 or p_principal+p_interest<=0 or p_principal+p_interest>=10000000000
    or p_principal<>round(p_principal,2) or p_interest<>round(p_interest,2) or p_date is null or char_length(coalesce(p_note,''))>500 then raise exception 'Enter a valid principal repayment, interest, and date.'; end if;
  v_type:=case when v_debt.direction='payable' then 'expense' else 'income' end;
  if p_interest>0 and not exists(select 1 from public.categories where id=p_interest_category_id and user_id=v_user and type=v_type) then raise exception 'Choose a matching category for the interest.'; end if;
  v_payload:=jsonb_build_object('debt',p_debt_id,'wallet',p_wallet_id,'principal',p_principal,'interest',p_interest,'category',p_interest_category_id,'date',p_date,'note',coalesce(p_note,''));
  if spendwise_private.begin_money_operation('repayment',v_payload,p_request_id) then select result_id into v_payment from public.money_operations where id=p_request_id; return v_payment; end if;
  select v_debt.principal-coalesce(sum(principal_amount),0) into v_outstanding from public.debt_payments where debt_id=p_debt_id and user_id=v_user;
  if p_principal>v_outstanding then raise exception 'The principal repayment exceeds the outstanding debt.'; end if;
  insert into public.debt_payments(id,user_id,debt_id,wallet_id,principal_amount,interest_amount,payment_date,note,request_id)
    values(v_payment,v_user,p_debt_id,p_wallet_id,p_principal,p_interest,p_date,coalesce(p_note,''),p_request_id);
  update public.money_operations set result_id=v_payment where id=p_request_id;
  if p_principal>0 then insert into public.wallet_entries(user_id,wallet_id,amount,kind,entry_date,note,operation_id)
    values(v_user,p_wallet_id,case when v_debt.direction='payable' then -p_principal else p_principal end,'repayment',p_date,v_debt.person,p_request_id); end if;
  if p_interest>0 then insert into public.transactions(user_id,wallet_id,category_id,type,amount,description,transaction_date)
    values(v_user,p_wallet_id,p_interest_category_id,v_type,p_interest,'Interest: '||v_debt.person,p_date); end if;
  return v_payment;
end;
$function$;
revoke all on function public.record_debt_payment(uuid,uuid,numeric,numeric,uuid,date,text,uuid) from public,anon;
grant execute on function public.record_debt_payment(uuid,uuid,numeric,numeric,uuid,date,text,uuid) to authenticated;

create or replace function public.save_payday_plan(p_income_id uuid,p_allocations jsonb,p_plan_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=spendwise_private.lock_financial_account(); v_income numeric; v_total numeric; v_balance numeric; v_reserved numeric; v_plan uuid:=coalesce(p_plan_id,gen_random_uuid());
begin
  select amount into v_income from public.transactions where id=p_income_id and user_id=v_user and type='income';
  if not found then raise exception 'Choose an income transaction belonging to your account.'; end if;
  if p_plan_id is not null and not exists(select 1 from public.payday_plans where id=p_plan_id and user_id=v_user and income_transaction_id=p_income_id and status='active') then raise exception 'Choose an active plan belonging to this income.'; end if;
  if p_allocations is null or jsonb_typeof(p_allocations)<>'array' or jsonb_array_length(p_allocations) not between 1 and 50 or octet_length(p_allocations::text)>30000 then raise exception 'Enter between 1 and 50 allocations.'; end if;
  if exists(select 1 from jsonb_array_elements(p_allocations) a where jsonb_typeof(a)<>'object'
    or coalesce(a->>'amount','') !~ '^[0-9]+(\.[0-9]{1,2})?$'
    or coalesce(a->>'label','')='' or char_length(a->>'label')>100
    or coalesce(a->>'kind','') not in('bill','spending','debt','savings','buffer')) then raise exception 'Each allocation needs a label, kind, and nonnegative amount.'; end if;
  if exists(select 1 from jsonb_array_elements(p_allocations) a where (a->>'amount')::numeric>=10000000000
    or (nullif(a->>'debtId','') is not null and not exists(select 1 from public.debts d where d.id=(a->>'debtId')::uuid and d.user_id=v_user and d.direction='payable'))
    or (nullif(a->>'goalId','') is not null and not exists(select 1 from public.savings_goals g where g.id=(a->>'goalId')::uuid and g.user_id=v_user))) then raise exception 'Choose debts and goals belonging to your account.'; end if;
  select sum((a->>'amount')::numeric) into v_total from jsonb_array_elements(p_allocations) a;
  if v_total<=0 or v_total>v_income then raise exception 'Allocations must be positive and cannot exceed this income.'; end if;
  select coalesce(sum(balance),0) into v_balance from public.get_wallet_balances();
  select coalesce(sum((a->>'amount')::numeric),0) into v_reserved from public.payday_plans p cross join lateral jsonb_array_elements(p.allocations) a
    where p.user_id=v_user and p.status='active' and p.id<>v_plan;
  if v_total>greatest(v_balance-v_reserved,0) then raise exception 'These allocations exceed the wallet funds remaining after your other active plans.'; end if;
  insert into public.payday_plans(id,user_id,income_transaction_id,allocations) values(v_plan,v_user,p_income_id,p_allocations)
    on conflict(id) do update set allocations=excluded.allocations where public.payday_plans.user_id=v_user;
  return v_plan;
end;
$function$;
revoke all on function public.save_payday_plan(uuid,jsonb,uuid) from public,anon;
grant execute on function public.save_payday_plan(uuid,jsonb,uuid) to authenticated;

-- Only the atomic payment RPC may mutate an invoice's recorded payment history.
create or replace function spendwise_private.protect_invoice_payments()
returns trigger language plpgsql security invoker set search_path='' as $function$
begin
  if current_user in('authenticated','anon') then
    if tg_op='INSERT' then
      if coalesce((new.source->>'paidTotal')::numeric,0)<>0 or coalesce(jsonb_array_length(new.source->'paymentHistory'),0)<>0 then raise exception 'Record invoice payments using the payment action.'; end if;
    elsif new.source->'paidTotal' is distinct from old.source->'paidTotal' or new.source->'paymentHistory' is distinct from old.source->'paymentHistory'
      or (coalesce((old.source->>'paidTotal')::numeric,0)>0 and (new.rows is distinct from old.rows or new.source->'total' is distinct from old.source->'total')) then
      raise exception 'Recorded invoice payment history and paid invoice amounts cannot be edited in a draft.';
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function spendwise_private.protect_invoice_payments() from public,anon,authenticated;
drop trigger if exists expense_capture_invoice_payment_history on public.expense_capture_drafts;
create trigger expense_capture_invoice_payment_history before insert or update on public.expense_capture_drafts
  for each row execute function spendwise_private.protect_invoice_payments();

create or replace function public.record_capture_invoice_payment(p_draft_id uuid,p_rows jsonb,p_epoch bigint)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_user uuid:=spendwise_private.lock_financial_account(); v_draft public.expense_capture_drafts%rowtype;
  v_total numeric; v_paid numeric; v_amount numeric; v_key text; v_history jsonb; v_result jsonb; v_repeated boolean;
begin
  select * into v_draft from public.expense_capture_drafts where id=p_draft_id and user_id=v_user for update;
  if not found or v_draft.source->>'kind'<>'invoice' then raise exception 'Choose an invoice draft belonging to your account.'; end if;
  if p_epoch is null or p_epoch<>v_draft.financial_data_epoch then raise exception 'Your financial data was reset. Discard this stale invoice.'; end if;
  if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 100 then raise exception 'Enter valid invoice payment rows.'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) r where r->>'type' is distinct from 'expense' or coalesce(r->>'amount','') !~ '^[0-9]+(\.[0-9]{1,2})?$') then raise exception 'An invoice payment must contain expense amounts.'; end if;
  v_total:=(v_draft.source->>'total')::numeric;
  v_paid:=coalesce((v_draft.source->>'paidTotal')::numeric,0);
  if v_total is null or v_total<=0 or v_paid<0 or v_paid>v_total then raise exception 'Set a valid original invoice total before recording payments.'; end if;
  select sum((r->>'amount')::numeric),md5(string_agg(r->>'id',',' order by r->>'id')) into v_amount,v_key from jsonb_array_elements(p_rows) r;
  v_history:=coalesce(v_draft.source->'paymentHistory','[]'::jsonb);
  select exists(select 1 from jsonb_array_elements(v_history) h where h->>'key'=v_key) into v_repeated;
  if not v_repeated and (v_amount<=0 or v_amount>v_total-v_paid) then raise exception 'This payment exceeds the unpaid invoice balance.'; end if;
  if not v_repeated and jsonb_array_length(v_history)>=60 then raise exception 'This invoice has reached its payment-history limit.'; end if;
  v_result:=public.record_expense_batch(p_rows,p_epoch);
  if v_repeated then
    if (v_result->>'saved')::integer<>0 then raise exception 'Some saved payment records changed. Review the invoice before retrying.'; end if;
    return v_result||jsonb_build_object('paidTotal',v_paid);
  end if;
  if (v_result->>'saved')::integer<>jsonb_array_length(p_rows) then raise exception 'Some entries already belong to another payment. Start a fresh payment entry.'; end if;
  v_paid:=v_paid+v_amount;
  update public.expense_capture_drafts set source=source||jsonb_build_object('paidTotal',v_paid,'paid',v_paid=v_total,
    'paymentHistory',v_history||jsonb_build_array(jsonb_build_object('key',v_key,'amount',v_amount,'at',now())),
    'pendingPayment',null) where id=p_draft_id;
  return v_result||jsonb_build_object('paidTotal',v_paid);
end;
$function$;
revoke all on function public.record_capture_invoice_payment(uuid,jsonb,bigint) from public,anon;
grant execute on function public.record_capture_invoice_payment(uuid,jsonb,bigint) to authenticated;

-- Reset retains account credentials, while atomically advancing the sync epoch.
create or replace function public.reset_spendwise_data(p_user_id uuid)
returns void language plpgsql security definer set search_path='' as $function$
begin
  if coalesce(auth.role(),'')<>'service_role' or p_user_id is null then raise exception 'Password verification is required to reset your data.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,714));
  perform 1 from auth.users where id=p_user_id for update;
  if not found then raise exception 'Account not found.'; end if;
  perform 1 from public.profiles where id=p_user_id for update;
  if not found then raise exception 'Profile not found.'; end if;
  delete from public.expense_capture_drafts where user_id=p_user_id;
  delete from public.expense_capture_preferences where user_id=p_user_id;
  delete from public.payday_plans where user_id=p_user_id;
  delete from public.debt_payments where user_id=p_user_id;
  delete from public.debts where user_id=p_user_id;
  delete from public.wallet_entries where user_id=p_user_id;
  delete from public.money_operations where user_id=p_user_id;
  delete from public.savings_movements where user_id=p_user_id;
  delete from public.savings_goals where user_id=p_user_id;
  delete from public.recurring_templates where user_id=p_user_id;
  delete from public.budgets where user_id=p_user_id;
  delete from public.transactions where user_id=p_user_id;
  delete from public.wallets where user_id=p_user_id;
  delete from public.categories where user_id=p_user_id;
  delete from public.weekly_summary_email_deliveries where user_id=p_user_id;
  if to_regclass('public.financial_insight_feedback') is not null then execute 'delete from public.financial_insight_feedback where user_id=$1' using p_user_id; end if;
  insert into public.categories(user_id,name,type) values
    (p_user_id,'Food','expense'),(p_user_id,'Transport','expense'),(p_user_id,'Bills','expense'),
    (p_user_id,'Salary','income'),(p_user_id,'Other Income','income');
  update public.profiles set onboarding_completed=false,financial_data_epoch=financial_data_epoch+1 where id=p_user_id;
end;
$function$;
revoke all on function public.reset_spendwise_data(uuid) from public,anon,authenticated;
grant execute on function public.reset_spendwise_data(uuid) to service_role;
