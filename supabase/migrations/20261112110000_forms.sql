-- =====================================================================
-- 20261112110000_forms.sql
-- U3 forms engine, ported to slice 1's model: account_id, is_coach_of(), clients.account_id and clients.user_id.
-- Table names do not collide with slice 1. The weekly check-in (check_ins) is unchanged.
--
-- Writes:
--   forms, form_questions     coaches of the account, through RLS (direct writes).
--   form_assignments          only assign_form(). No direct write grant or policy.
--   form_submissions,
--   form_answers              only submit_form(). No direct write grant or policy (S4).
--
-- Resubmission decision: a second submission for the same client, form and date is refused with
-- 'already_submitted'. The first answers are kept as they were. A correction needs a coach action,
-- which is not built yet (open item).
-- =====================================================================

create table public.forms (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  type text not null check (type in ('check_in', 'daily_habits', 'questionnaire')),
  title text not null check (char_length(title) between 1 and 80),
  description text check (description is null or char_length(description) <= 1000),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id)
);

create index forms_account on public.forms (account_id);

create table public.form_questions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  form_id uuid not null,
  position int not null check (position >= 0),
  type text not null check (type in ('number', 'rating', 'short_text', 'long_text', 'single_choice', 'multiple_choice', 'date')),
  label text not null check (char_length(label) between 1 and 200),
  required boolean not null default false,
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  unit text check (unit is null or char_length(unit) <= 12),
  min_value numeric,
  max_value numeric,
  unique (form_id, position),
  foreign key (form_id, account_id) references public.forms (id, account_id) on delete cascade,
  check (min_value is null or max_value is null or min_value <= max_value),
  -- A rating needs both bounds. A choice needs at least one option.
  check (type <> 'rating' or (min_value is not null and max_value is not null)),
  check (type not in ('single_choice', 'multiple_choice') or jsonb_array_length(options) >= 1)
);

create index form_questions_form on public.form_questions (form_id, position);

create table public.form_assignments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  form_id uuid not null,
  form_type text not null check (form_type in ('check_in', 'daily_habits', 'questionnaire')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade,
  foreign key (form_id, account_id) references public.forms (id, account_id) on delete cascade
);

-- One active check-in form per client, and no duplicate active assignment of the same form.
create unique index form_assignments_one_check_in on public.form_assignments (client_id)
  where form_type = 'check_in' and ended_at is null;
create unique index form_assignments_no_duplicate on public.form_assignments (client_id, form_id)
  where ended_at is null;

create table public.form_submissions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  form_id uuid not null,
  for_date date not null,
  submitted_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade,
  -- A form with submissions cannot be deleted. Archive it instead.
  foreign key (form_id, account_id) references public.forms (id, account_id),
  unique (client_id, form_id, for_date)
);

create index form_submissions_account_time on public.form_submissions (account_id, submitted_at);

create table public.form_answers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  submission_id uuid not null references public.form_submissions (id) on delete cascade,
  question_id uuid references public.form_questions (id) on delete set null,
  question_label text not null check (char_length(question_label) between 1 and 200),
  value_number numeric,
  value_text text check (value_text is null or char_length(value_text) <= 2000),
  value_json jsonb,
  unique (submission_id, question_id)
);

alter table public.forms enable row level security;
alter table public.form_questions enable row level security;
alter table public.form_assignments enable row level security;
alter table public.form_submissions enable row level security;
alter table public.form_answers enable row level security;

-- Coaches of the account read and write forms and their questions.
create policy forms_coach_all on public.forms for all to authenticated
  using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id));
-- A client reads only the forms assigned to them.
create policy forms_client_select on public.forms for select to authenticated
  using (exists (
    select 1 from public.form_assignments fa
    where fa.form_id = forms.id and fa.ended_at is null and fa.client_id = public.my_client_id()
  ));

create policy form_questions_coach_all on public.form_questions for all to authenticated
  using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id));
create policy form_questions_client_select on public.form_questions for select to authenticated
  using (exists (
    select 1 from public.form_assignments fa
    where fa.form_id = form_questions.form_id and fa.ended_at is null and fa.client_id = public.my_client_id()
  ));

create policy form_assignments_coach_select on public.form_assignments for select to authenticated
  using (public.is_coach_of(account_id));
create policy form_assignments_client_select on public.form_assignments for select to authenticated
  using (client_id = public.my_client_id());

create policy form_submissions_coach_select on public.form_submissions for select to authenticated
  using (public.is_coach_of(account_id));
create policy form_submissions_client_select on public.form_submissions for select to authenticated
  using (client_id = public.my_client_id());

create policy form_answers_coach_select on public.form_answers for select to authenticated
  using (public.is_coach_of(account_id));
create policy form_answers_client_select on public.form_answers for select to authenticated
  using (exists (
    select 1 from public.form_submissions s
    where s.id = form_answers.submission_id and s.client_id = public.my_client_id()
  ));

-- Grants: read for anon and authenticated (RLS decides the rows), writes only where a policy allows them.
revoke all on public.forms, public.form_questions, public.form_assignments,
  public.form_submissions, public.form_answers from anon, authenticated;
grant select on public.forms, public.form_questions, public.form_assignments,
  public.form_submissions, public.form_answers to anon, authenticated;
grant insert, update, delete on public.forms, public.form_questions to authenticated;

-- A coach assigns a form to clients of the form's account. Refuses other accounts (S2).
create or replace function public.assign_form(p_form_id uuid, p_client_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.forms%rowtype;
  cid uuid;
  n int := 0;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into f from public.forms where id = p_form_id;
  if f.id is null or not public.is_coach_of(f.account_id) then
    raise exception 'not_allowed';
  end if;
  if f.status <> 'active' then
    raise exception 'form_archived';
  end if;

  foreach cid in array coalesce(p_client_ids, '{}') loop
    -- S2: the client must belong to the form's account.
    if not exists (select 1 from public.clients c where c.id = cid and c.account_id = f.account_id) then
      raise exception 'client_not_in_account' using errcode = '42501';
    end if;
    -- One active check-in form per client: a new check-in form replaces the old one.
    if f.type = 'check_in' then
      update public.form_assignments set ended_at = now()
      where client_id = cid and form_type = 'check_in' and ended_at is null and form_id <> f.id;
    end if;
    insert into public.form_assignments (account_id, client_id, form_id, form_type)
    values (f.account_id, cid, f.id, f.type)
    on conflict (client_id, form_id) where ended_at is null do nothing;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- The linked client submits an assigned form for a date. Every answer is validated before the
-- submission is complete. Any error rolls back the whole call, so a refused submit leaves nothing behind.
create or replace function public.submit_form(p_form_id uuid, p_answers jsonb, p_for_date date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.forms%rowtype;
  v_client_id uuid;
  q record;
  v jsonb;
  v_number numeric;
  v_sid uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  v_client_id := public.my_client_id();
  if v_client_id is null then
    raise exception 'not_allowed';
  end if;
  select * into f from public.forms where id = p_form_id;
  if f.id is null or not exists (
    select 1 from public.form_assignments fa
    where fa.form_id = f.id and fa.client_id = v_client_id and fa.ended_at is null
  ) then
    raise exception 'not_allowed';
  end if;
  if f.status <> 'active' then
    raise exception 'form_archived';
  end if;
  if p_for_date is null or p_for_date > current_date then
    raise exception 'invalid_input';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'invalid_answer';
  end if;
  -- Answers for questions this form does not have are refused.
  if exists (
    select 1 from jsonb_object_keys(p_answers) k
    where not exists (select 1 from public.form_questions fq where fq.form_id = f.id and fq.id::text = k)
  ) then
    raise exception 'invalid_answer';
  end if;
  -- One submission per client, form and date. A second one is refused, and the first is kept.
  if exists (
    select 1 from public.form_submissions s
    where s.client_id = v_client_id and s.form_id = f.id and s.for_date = p_for_date
  ) then
    raise exception 'already_submitted';
  end if;

  insert into public.form_submissions (account_id, client_id, form_id, for_date)
  values (f.account_id, v_client_id, f.id, p_for_date)
  returning id into v_sid;

  for q in select * from public.form_questions where form_id = f.id order by position loop
    v := p_answers -> q.id::text;
    if v is null or jsonb_typeof(v) = 'null'
       or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '')
       or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0) then
      if q.required then
        raise exception 'answer_required';
      end if;
      continue;
    end if;

    case q.type
      when 'number', 'rating' then
        if jsonb_typeof(v) <> 'number' then
          raise exception 'invalid_answer';
        end if;
        v_number := (v #>> '{}')::numeric;
        if q.type = 'rating' and v_number <> trunc(v_number) then
          raise exception 'invalid_answer';
        end if;
        if (q.min_value is not null and v_number < q.min_value) or (q.max_value is not null and v_number > q.max_value) then
          raise exception 'out_of_range';
        end if;
      when 'short_text' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 200 then
          raise exception 'invalid_answer';
        end if;
      when 'long_text' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 2000 then
          raise exception 'invalid_answer';
        end if;
      when 'date' then
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
          raise exception 'invalid_answer';
        end if;
        begin
          perform (v #>> '{}')::date;
        exception when others then
          raise exception 'invalid_answer';
        end;
      when 'single_choice' then
        if jsonb_typeof(v) <> 'string' or not exists (
          select 1 from jsonb_array_elements_text(q.options) o where o = v #>> '{}'
        ) then
          raise exception 'invalid_answer';
        end if;
      when 'multiple_choice' then
        if jsonb_typeof(v) <> 'array' or exists (
          select 1 from jsonb_array_elements(v) e
          where jsonb_typeof(e) <> 'string'
             or not exists (select 1 from jsonb_array_elements_text(q.options) o where o = e #>> '{}')
        ) then
          raise exception 'invalid_answer';
        end if;
      else
        raise exception 'invalid_answer';
    end case;

    insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number, value_text, value_json)
    values (
      f.account_id,
      v_sid,
      q.id,
      q.label,
      case when q.type in ('number', 'rating') then (v #>> '{}')::numeric end,
      case when q.type in ('short_text', 'long_text', 'date', 'single_choice') then v #>> '{}' end,
      case when q.type = 'multiple_choice' then v end
    );
  end loop;

  return v_sid;
end;
$$;

revoke execute on function public.assign_form(uuid, uuid[]) from public, anon;
revoke execute on function public.submit_form(uuid, jsonb, date) from public, anon;
grant execute on function public.assign_form(uuid, uuid[]) to authenticated;
grant execute on function public.submit_form(uuid, jsonb, date) to authenticated;
