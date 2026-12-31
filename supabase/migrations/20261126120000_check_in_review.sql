-- =====================================================================
-- 20261126120000_check_in_review.sql
-- Review state for weekly check-ins (the coach's Check-ins inbox: pending, reviewed, overdue).
--
-- check_ins.reviewed_at, reviewed_by   set once, by mark_check_in_reviewed. Null means pending.
-- check_ins_guard_review               refuses any change to the review columns made outside that function. Clients can
--                                      update their own check-in, so this trigger is what keeps them from marking it reviewed.
-- mark_check_in_reviewed               the coach of the account marks one check-in reviewed. Marking it again changes nothing.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.check_ins add column if not exists reviewed_at timestamptz;
alter table public.check_ins add column if not exists reviewed_by uuid references auth.users (id) on delete set null;

alter table public.check_ins drop constraint if exists check_ins_review_pair;
alter table public.check_ins add constraint check_ins_review_pair check ((reviewed_at is null) = (reviewed_by is null));

create or replace function public.check_ins_guard_review()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.reviewed_at is distinct from old.reviewed_at or new.reviewed_by is distinct from old.reviewed_by)
     and coalesce(current_setting('app.check_in_review', true), '') <> 'on' then
    raise exception 'not_allowed';
  end if;
  return new;
end;
$$;

drop trigger if exists check_ins_guard_review on public.check_ins;
create trigger check_ins_guard_review before update on public.check_ins
  for each row execute function public.check_ins_guard_review();

create or replace function public.mark_check_in_reviewed(p_check_in_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
begin
  select c.account_id into v_account from public.check_ins c where c.id = p_check_in_id;
  if v_account is null or not public.is_coach_of(v_account) then
    raise exception 'not_found';
  end if;
  perform set_config('app.check_in_review', 'on', true);
  update public.check_ins
     set reviewed_at = now(), reviewed_by = auth.uid()
   where id = p_check_in_id and reviewed_at is null;
  perform set_config('app.check_in_review', '', true);
end;
$$;

revoke execute on function public.mark_check_in_reviewed(uuid) from public, anon;
grant execute on function public.mark_check_in_reviewed(uuid) to authenticated;

commit;
