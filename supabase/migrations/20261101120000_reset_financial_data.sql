-- Apply after the savings-goal and money-habits migrations.
-- Only the password-verifying Edge Function may call this operation.
create or replace function public.reset_spendwise_data(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_user_id is null then
    raise exception 'Password verification is required to reset your data.' using errcode = '42501';
  end if;

  -- Serialize resets for this account and wait for existing FK-backed writes.
  perform 1 from auth.users where id = p_user_id for update;
  if not found then raise exception 'Account not found.'; end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then raise exception 'Profile not found.'; end if;

  -- The entire function commits or rolls back together. Delete dependants first.
  delete from public.savings_movements where user_id = p_user_id;
  delete from public.savings_goals where user_id = p_user_id;
  delete from public.recurring_templates where user_id = p_user_id;
  delete from public.budgets where user_id = p_user_id;
  delete from public.transactions where user_id = p_user_id;
  delete from public.categories where user_id = p_user_id;
  delete from public.weekly_summary_email_deliveries where user_id = p_user_id;

  insert into public.categories (user_id, name, type)
  values
    (p_user_id, 'Food', 'expense'),
    (p_user_id, 'Transport', 'expense'),
    (p_user_id, 'Bills', 'expense'),
    (p_user_id, 'Salary', 'income'),
    (p_user_id, 'Other Income', 'income');

  update public.profiles set onboarding_completed = false where id = p_user_id;
end;
$function$;

revoke all on function public.reset_spendwise_data(uuid) from public, anon, authenticated;
grant execute on function public.reset_spendwise_data(uuid) to service_role;
