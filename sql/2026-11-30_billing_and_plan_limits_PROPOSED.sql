-- PROPOSED - NOT APPLIED. Run in the Supabase SQL Editor before enabling payments.
--
-- 1. billing_subscriptions: one row per user with their Stripe subscription,
--    written only by the server (service role) from the Stripe webhook.
--    Users can read their own row; nobody can write it from the browser.
-- 2. profiles.plan allowed values: free, student, pro, super_pro.
-- 3. Plan limits enforced in the database for rows the browser can insert
--    directly, so skipping the API does not skip the limit:
--      patients:            free 2, student 0, pro / super_pro unlimited
--      workspace_notebooks: free 3 (not in the trash), others unlimited
--      workspace_documents: free 10 (not in the trash), others unlimited
--    Storage bytes are checked by the API (lib/workspace/quota.ts), which
--    reads the real file size from Storage. Keep these numbers in sync with
--    lib/plans.ts.
--    Existing rows are never touched: an account already above a limit keeps
--    everything it has and only cannot create more.
--
-- Rollback:
--   begin;
--   drop trigger if exists patients_plan_limit on patients;
--   drop trigger if exists workspace_notebooks_plan_limit on workspace_notebooks;
--   drop trigger if exists workspace_documents_plan_limit on workspace_documents;
--   drop function if exists enforce_plan_row_limit();
--   drop function if exists plan_row_limit(text, text);
--   alter table profiles drop constraint if exists profiles_plan_check;
--   drop table if exists billing_subscriptions;
--   commit;

begin;

-- 1. Subscriptions ----------------------------------------------------------
create table if not exists billing_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  price_key text,
  status text not null default 'incomplete',
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  trial_used boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists billing_subscriptions_price_status_idx
  on billing_subscriptions (price_key, status);

alter table billing_subscriptions enable row level security;

drop policy if exists "Users read own subscription" on billing_subscriptions;
create policy "Users read own subscription" on billing_subscriptions
  for select to authenticated using (user_id = auth.uid());

revoke all on billing_subscriptions from anon;
revoke insert, update, delete on billing_subscriptions from authenticated;
grant select on billing_subscriptions to authenticated;
grant all on billing_subscriptions to service_role;

-- 2. Allowed plans ----------------------------------------------------------
alter table profiles drop constraint if exists profiles_plan_check;
alter table profiles add constraint profiles_plan_check
  check (plan in ('free', 'student', 'pro', 'super_pro'));

-- 3. Row limits per plan ----------------------------------------------------
-- null = unlimited.
create or replace function plan_row_limit(p_plan text, p_table text) returns integer
language sql immutable as $$
  select case p_table
    when 'patients' then case coalesce(p_plan, 'free') when 'free' then 2 when 'student' then 0 else null end
    when 'workspace_notebooks' then case coalesce(p_plan, 'free') when 'free' then 3 else null end
    when 'workspace_documents' then case coalesce(p_plan, 'free') when 'free' then 10 else null end
  end
$$;

create or replace function enforce_plan_row_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  owner uuid;
  owner_plan text;
  max_rows integer;
  current_rows integer;
begin
  -- Only browser sessions are limited; the service role and the SQL editor are not.
  -- auth.role() reads the request's JWT: inside this SECURITY DEFINER function
  -- current_user is the function owner, so it cannot tell who is calling.
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_table_name = 'patients' then
    owner := new.user_id;
  else
    owner := new.owner_id;
  end if;

  select plan into owner_plan from profiles where id = owner;
  max_rows := plan_row_limit(owner_plan, tg_table_name);
  if max_rows is null then
    return new;
  end if;

  if tg_table_name = 'patients' then
    select count(*) into current_rows from patients where user_id = owner;
  elsif tg_table_name = 'workspace_notebooks' then
    select count(*) into current_rows from workspace_notebooks where owner_id = owner and deleted_at is null;
  else
    select count(*) into current_rows from workspace_documents where owner_id = owner and deleted_at is null;
  end if;

  if current_rows >= max_rows then
    raise exception 'plan_limit: il piano % consente al massimo % elementi in %', coalesce(owner_plan, 'free'), max_rows, tg_table_name
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists patients_plan_limit on patients;
create trigger patients_plan_limit
  before insert on patients
  for each row execute function enforce_plan_row_limit();

drop trigger if exists workspace_notebooks_plan_limit on workspace_notebooks;
create trigger workspace_notebooks_plan_limit
  before insert on workspace_notebooks
  for each row execute function enforce_plan_row_limit();

drop trigger if exists workspace_documents_plan_limit on workspace_documents;
create trigger workspace_documents_plan_limit
  before insert on workspace_documents
  for each row execute function enforce_plan_row_limit();

commit;
