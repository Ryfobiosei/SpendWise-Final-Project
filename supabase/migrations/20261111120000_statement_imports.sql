-- Additive statement ingestion. Existing capture and money RPCs are unchanged.
create table public.statement_import_rows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet_id uuid not null,
  import_key text not null check(char_length(import_key) between 1 and 1000),
  original jsonb not null,
  transaction_id uuid references public.transactions(id) on delete cascade,
  created_at timestamptz not null default now(),
  foreign key(user_id,wallet_id) references public.wallets(user_id,id) on delete cascade,
  unique(user_id,wallet_id,import_key)
);
alter table public.statement_import_rows enable row level security;
create policy statement_rows_read on public.statement_import_rows for select to authenticated using(user_id=auth.uid());
revoke all on public.statement_import_rows from public, anon, authenticated;
grant select on public.statement_import_rows to authenticated;

create or replace function public.import_statement(p_wallet_id uuid,p_epoch bigint,p_currency text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  v_user uuid:=spendwise_private.lock_financial_account(); v_epoch bigint;
  r jsonb; v_id uuid; v_operation uuid; v_saved integer:=0; v_skipped integer:=0; v_existing jsonb; v_new_ids uuid[]:=array[]::uuid[]; v_new_operations uuid[]:=array[]::uuid[];
  v_type text; v_amount numeric; v_date date; v_category uuid; v_key text;
begin
  select financial_data_epoch into v_epoch from public.profiles where id=v_user;
  if p_epoch is null or p_epoch<>v_epoch then raise exception 'Your financial data changed. Reload the statement before importing.'; end if;
  if not exists(select 1 from public.wallets where id=p_wallet_id and user_id=v_user) then raise exception 'Choose an account belonging to you.'; end if;
  if p_currency is distinct from (select currency from public.profiles where id=v_user) then raise exception 'Account currency changed. Reload before importing.'; end if;
  if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>600000 then raise exception 'Import 1 to 500 reviewed transactions.'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) as element(value) where jsonb_typeof(element.value)<>'object') then raise exception 'Invalid statement rows.'; end if;
  if (select count(distinct element.value->>'importKey') from jsonb_array_elements(p_rows) as element(value))<>jsonb_array_length(p_rows) then raise exception 'Statement rows must have distinct identifiers.'; end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    v_key:=r->>'importKey'; v_type:=r->>'type';
    if coalesce(v_key,'')='' or char_length(v_key)>1000 or coalesce(r->>'description','')='' or char_length(r->>'description')>500
      or coalesce(r->>'amount','') !~ '^[0-9]+(\.[0-9]{1,2})?$'
      or coalesce(r->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or v_type is null or v_type not in('income','expense','transfer_in','transfer_out') then raise exception 'Review every statement transaction.'; end if;
    v_amount:=(r->>'amount')::numeric; v_date:=(r->>'date')::date;
    if v_amount<=0 or v_amount>=10000000000 then raise exception 'Invalid transaction amount.'; end if;
    select original into v_existing from public.statement_import_rows where user_id=v_user and wallet_id=p_wallet_id and import_key=v_key;
    if found then
      if (v_existing->>'amount')::numeric is distinct from (r->>'amount')::numeric or v_existing->>'date' is distinct from r->>'date' then raise exception 'A statement reference has conflicting details. Review the source statement.'; end if;
      v_skipped:=v_skipped+1; continue;
    end if;
    v_id:=null;
    if v_type in('income','expense') then
      v_category:=nullif(r->>'categoryId','')::uuid;
      if not exists(select 1 from public.categories where id=v_category and user_id=v_user and type=v_type) then raise exception 'Choose a matching category from your account.'; end if;
      -- Manual entries and other imports can overlap without sharing a provider reference.
      -- The caller must explicitly review these matches before recording another copy.
      if coalesce((r->>'allowSimilar')::boolean,false)=false and exists(select 1 from public.transactions where user_id=v_user and wallet_id=p_wallet_id and type=v_type and amount=v_amount and transaction_date=v_date and not(id=any(v_new_ids))) then
        raise exception 'A similar transaction already exists. Review duplicates before importing.';
      end if;
      insert into public.transactions(user_id,wallet_id,type,amount,description,transaction_date,category_id)
        values(v_user,p_wallet_id,v_type,v_amount,r->>'description',v_date,v_category) returning id into v_id;
      v_new_ids:=array_append(v_new_ids,v_id);
    else
      -- Each statement contributes its own account-side movement. Neither side is income/spending.
      if coalesce((r->>'allowSimilar')::boolean,false)=false and exists(select 1 from public.wallet_entries where user_id=v_user and wallet_id=p_wallet_id and entry_date=v_date and amount=case when v_type='transfer_out' then -v_amount else v_amount end and not(operation_id=any(v_new_operations))) then raise exception 'A similar transfer already exists. Review duplicates before importing.'; end if;
      v_operation:=gen_random_uuid();
      v_new_operations:=array_append(v_new_operations,v_operation);
      insert into public.money_operations(id,user_id,kind,payload) values(v_operation,v_user,'transfer',jsonb_build_object('source','statement','importKey',v_key));
      insert into public.wallet_entries(user_id,wallet_id,amount,kind,entry_date,note,operation_id)
        values(v_user,p_wallet_id,case when v_type='transfer_out' then -v_amount else v_amount end,'transfer',v_date,r->>'description',v_operation);
    end if;
    insert into public.statement_import_rows(user_id,wallet_id,import_key,original,transaction_id)
      values(v_user,p_wallet_id,v_key,r,v_id);
    v_saved:=v_saved+1;
  end loop;
  return jsonb_build_object('saved',v_saved,'skipped',v_skipped);
end;
$function$;
revoke all on function public.import_statement(uuid,bigint,text,jsonb) from public,anon;
grant execute on function public.import_statement(uuid,bigint,text,jsonb) to authenticated;
