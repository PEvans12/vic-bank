-- Alicia Pay (simulated) – Supabase schema. Safe to re-run.
-- Run in Supabase: SQL Editor -> paste -> Run.
--
-- Security model: the browser only ever holds the public "anon" key. Row-level security lets a signed-in
-- user READ only their own profile and transactions. All writes (sign-up bonus, top-up, transfer) happen
-- inside SECURITY DEFINER functions, so a user can never edit a balance directly.

-- ---------------------------------------------------------------- tables
create table if not exists public.profiles (
  id       uuid primary key references auth.users(id) on delete cascade,
  email    text   not null,
  name     text   not null,
  acct     text   not null unique check (acct ~ '^[0-9]{10}$'),
  balance  bigint not null default 0 check (balance >= 0),          -- US cents
  created  bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint
);

create table if not exists public.tx (
  id        text primary key,
  type      text   not null,
  from_acct text   not null,
  from_name text   not null,
  to_acct   text   not null,
  to_name   text   not null,
  amount    bigint not null check (amount > 0),
  note      text   not null default '',
  ts        bigint not null
);
create index if not exists tx_from on public.tx (from_acct, ts);
create index if not exists tx_to   on public.tx (to_acct, ts);

-- ---------------------------------------------------------------- row-level security
alter table public.profiles enable row level security;
alter table public.tx       enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists tx_select_own on public.tx;
create policy tx_select_own on public.tx
  for select to authenticated using (
    from_acct = (select acct from public.profiles where id = auth.uid())
    or to_acct = (select acct from public.profiles where id = auth.uid())
  );

-- no direct writes from the browser, ever
revoke all on public.profiles from anon, authenticated;
revoke all on public.tx       from anon, authenticated;
grant select on public.profiles to authenticated;
grant select on public.tx       to authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function public.new_ref() returns text
language sql volatile set search_path = public as $$
  select 'SIM' || upper(to_hex((extract(epoch from clock_timestamp()) * 1000)::bigint))
              || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
$$;

-- ---------------------------------------------------------------- sign-up: profile + 10-digit code + $1,000 bonus
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_acct text;
  v_now  bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  v_name := left(btrim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'name', ''), '\s+', ' ', 'g')), 40);
  if length(v_name) < 2 then v_name := left(split_part(new.email, '@', 1), 40); end if;
  loop
    v_acct := lpad((floor(random() * 10000000000))::bigint::text, 10, '0');
    exit when not exists (select 1 from public.profiles where acct = v_acct);
  end loop;
  insert into public.profiles (id, email, name, acct, balance, created)
    values (new.id, new.email, v_name, v_acct, 100000, v_now);
  insert into public.tx (id, type, from_acct, from_name, to_acct, to_name, amount, note, ts)
    values (public.new_ref(), 'bonus', 'SYSTEM', 'Alicia Pay (simulated welcome bonus)', v_acct, v_name, 100000, 'Welcome bonus', v_now);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- RPC: look up a recipient's name by account code
create or replace function public.lookup_account(p_acct text)
returns table (name text, acct text)
language sql stable security definer set search_path = public as $$
  select p.name, p.acct from public.profiles p where p.acct = p_acct and auth.uid() is not null;
$$;

-- ---------------------------------------------------------------- RPC: add simulated money
create or replace function public.topup(p_amount bigint) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me  public.profiles;
  v_tx  public.tx;
  v_bal bigint;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if p_amount is null or p_amount < 100 then raise exception 'Enter an amount of at least $1.00.'; end if;
  if p_amount > 1000000 then raise exception 'Maximum top-up is $10,000.00.'; end if;

  update public.profiles set balance = balance + p_amount where id = v_uid returning * into v_me;
  if not found then raise exception 'Account not found.'; end if;

  insert into public.tx (id, type, from_acct, from_name, to_acct, to_name, amount, note, ts)
    values (public.new_ref(), 'topup', 'SYSTEM', 'Simulated funding', v_me.acct, v_me.name, p_amount, 'Top-up',
            (extract(epoch from clock_timestamp()) * 1000)::bigint)
    returning * into v_tx;
  return json_build_object('tx', row_to_json(v_tx), 'balance', v_me.balance);
end $$;

-- ---------------------------------------------------------------- RPC: send money (atomic)
create or replace function public.transfer(p_to text, p_amount bigint, p_note text default '') returns json
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_from public.profiles;
  v_to   public.profiles;
  v_tx   public.tx;
  v_note text := left(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), 60);
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if p_to is null or p_to !~ '^[0-9]{10}$' then raise exception 'Account code must be 10 digits.'; end if;
  if p_amount is null or p_amount < 100 then raise exception 'Enter an amount of at least $1.00.'; end if;
  if p_amount > 1000000 then raise exception 'Maximum transfer is $10,000.00.'; end if;

  select * into v_to from public.profiles where acct = p_to;
  if not found then raise exception 'That account code doesn''t exist.'; end if;
  if v_to.id = v_uid then raise exception 'You can''t send money to yourself.'; end if;

  -- lock both rows in a fixed order so two opposite transfers can't deadlock
  perform 1 from public.profiles where id in (v_uid, v_to.id) order by id for update;

  select * into v_from from public.profiles where id = v_uid;
  if v_from.balance < p_amount then raise exception 'Insufficient balance.'; end if;

  update public.profiles set balance = balance - p_amount where id = v_uid returning * into v_from;
  update public.profiles set balance = balance + p_amount where id = v_to.id;

  insert into public.tx (id, type, from_acct, from_name, to_acct, to_name, amount, note, ts)
    values (public.new_ref(), 'transfer', v_from.acct, v_from.name, v_to.acct, v_to.name, p_amount, v_note,
            (extract(epoch from clock_timestamp()) * 1000)::bigint)
    returning * into v_tx;
  return json_build_object('tx', row_to_json(v_tx), 'balance', v_from.balance);
end $$;

-- only signed-in users may call the functions
revoke all on function public.lookup_account(text)         from public, anon;
revoke all on function public.topup(bigint)                from public, anon;
revoke all on function public.transfer(text, bigint, text) from public, anon;
grant execute on function public.lookup_account(text)         to authenticated;
grant execute on function public.topup(bigint)                to authenticated;
grant execute on function public.transfer(text, bigint, text) to authenticated;

-- the old server-version tables (if present) stay private
do $$ begin
  if to_regclass('public.users')    is not null then execute 'alter table public.users    enable row level security'; execute 'revoke all on public.users    from anon, authenticated'; end if;
  if to_regclass('public.sessions') is not null then execute 'alter table public.sessions enable row level security'; execute 'revoke all on public.sessions from anon, authenticated'; end if;
  if to_regclass('public.otps')     is not null then execute 'alter table public.otps     enable row level security'; execute 'revoke all on public.otps     from anon, authenticated'; end if;
end $$;
