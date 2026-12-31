-- Security clean-up (2026-12-29): these five functions only run from their triggers. Postgres does not check EXECUTE
-- when a trigger fires, so taking it away from outside roles changes nothing in the app. It stops them being listed as
-- callable through the API (/rest/v1/rpc/...), which Supabase's security advisor flags.
do $$
declare
  v_name text;
begin
  foreach v_name in array array[
    'accounts_seed_program_phases',
    'notify_cardio_assigned',
    'notify_plan_assigned',
    'map_intake_answer',
    'guard_read_only_plan_child'
  ] loop
    if not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = v_name and p.pronargs = 0 and p.prorettype = 'trigger'::regtype
    ) then
      raise exception 'expected % to be a trigger function with no arguments', v_name;
    end if;
    execute format('revoke execute on function public.%I() from public, anon, authenticated', v_name);
  end loop;
end $$;
