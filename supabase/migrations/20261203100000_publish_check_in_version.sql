-- =====================================================================
-- 20261203100000_publish_check_in_version.sql
-- Phase 10, step 4. The weekly check-in is versioned. Publishing the builder makes a new version of the account's
-- weekly check-in form. The old version is archived, so nothing new is answered on it, but its answers stay as they
-- were: a submission always shows the version it was made on. Clients who had the old version move to the new one.
--
-- Writes: publish_check_in_form only (security definer, a coach of the caller's account).
-- =====================================================================

alter table public.forms add column if not exists version int not null default 1 check (version >= 1);

create or replace function public.publish_check_in_form(p_title text, p_questions jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_old public.forms%rowtype;
  v_new uuid;
  v_question jsonb;
  v_position int := 0;
  v_client record;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select m.account_id into v_account
    from public.memberships m
   where m.user_id = auth.uid() and m.status = 'active'
   limit 1;
  if v_account is null then
    raise exception 'not_allowed';
  end if;
  if p_title is null or btrim(p_title) = '' or char_length(btrim(p_title)) > 80 then
    raise exception 'invalid_input';
  end if;
  if p_questions is null or jsonb_typeof(p_questions) <> 'array'
     or jsonb_array_length(p_questions) < 1 or jsonb_array_length(p_questions) > 6 then
    raise exception 'invalid_input';
  end if;

  -- The account has its defaults before there is a current version to replace.
  perform public.ensure_default_forms(v_account);
  select * into v_old from public.forms where account_id = v_account and system_key = 'weekly_check_in';
  if v_old.id is null then
    raise exception 'not_found';
  end if;

  -- The old version is archived and gives up the current key, so the new one can take it.
  update public.forms set status = 'archived', system_key = null where id = v_old.id;
  insert into public.forms (account_id, type, title, description, system_key, version, created_by)
  values (v_account, 'check_in', btrim(p_title), v_old.description, 'weekly_check_in', v_old.version + 1, auth.uid())
  returning id into v_new;

  for v_question in select * from jsonb_array_elements(p_questions) loop
    if (v_question ->> 'type') is null or (v_question ->> 'type') not in (
      'number', 'number_pair', 'number_note', 'text', 'yes_no', 'scale', 'star_rating', 'opinion',
      'single_choice', 'multiple_choice', 'date'
    ) then
      raise exception 'invalid_input';
    end if;
    insert into public.form_questions (account_id, form_id, position, type, label, required, options, unit, min_value, max_value, config)
    values (
      v_account,
      v_new,
      v_position,
      v_question ->> 'type',
      btrim(v_question ->> 'label'),
      coalesce((v_question ->> 'required')::boolean, false),
      coalesce(v_question -> 'options', '[]'::jsonb),
      nullif(v_question ->> 'unit', ''),
      (v_question ->> 'min')::numeric,
      (v_question ->> 'max')::numeric,
      coalesce(v_question -> 'config', '{}'::jsonb)
    );
    v_position := v_position + 1;
  end loop;

  -- Clients on the old version move to the new one. A client has one active check-in form, so the old assignment ends first.
  for v_client in
    select fa.client_id from public.form_assignments fa
     where fa.form_id = v_old.id and fa.ended_at is null
  loop
    update public.form_assignments set ended_at = now()
     where form_id = v_old.id and client_id = v_client.client_id and ended_at is null;
    insert into public.form_assignments (account_id, client_id, form_id, form_type)
    values (v_account, v_client.client_id, v_new, 'check_in');
  end loop;

  return v_new;
end;
$$;

revoke execute on function public.publish_check_in_form(text, jsonb) from public, anon;
grant execute on function public.publish_check_in_form(text, jsonb) to authenticated;
