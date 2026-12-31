import { CHECKIN_DAYS, type CheckinDay } from '../clients/schedule';
import { TRACKERS, trackerList, type Tracker } from '../daily-log-trackers';
import { schema } from './schema';
import { refuse, type ToolDef } from './types';

// The client workspace's writes: goals, coach notes, instructions, tags, the profile, program phases and the intake
// questions that fill a profile field. Each write runs as the signed-in coach, so the database's row rules and checks
// apply, and the registry records one audit row per successful write, with the client as its subject.

const CLIENT_ID = schema.uuid({ description: 'The client id, a UUID from list_clients.' });
const TAG = schema.string({ min: 1, max: 30, description: 'One tag, one to thirty characters.' });
const TAG_LIST = { max: 10, description: 'Up to ten tags.' };
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHASE_COLOR = /^#[0-9a-fA-F]{6}$/;

const GOAL_STATUSES = ['open', 'done', 'dropped'] as const;
type GoalStatus = (typeof GOAL_STATUSES)[number];

// Turns a database error from one of the functions into a refusal the coach can read, or passes it on as a failure.
function refusalFor(error: { message: string }, refusals: Record<string, string>): never {
  for (const [code, message] of Object.entries(refusals)) {
    if (error.message.includes(code)) refuse('not_found', message);
  }
  throw new Error(error.message);
}

type GoalInput = {
  client_id: string;
  goal_id?: string;
  title: string;
  target: string | null;
  due_on: string | null;
  status: GoalStatus;
};

export const upsertGoal: ToolDef<GoalInput, { goal: { id: string; status: string } }> = {
  name: 'upsert_goal',
  title: 'Add or change a goal',
  description:
    'Add a goal for one client, or change one: pass goal_id to change it. Set its title, an optional target and due date, and its status (open, done or dropped). Marking a goal done records the time. Writes to the client’s goals and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<GoalInput>({
    client_id: CLIENT_ID,
    goal_id: schema.optional(schema.uuid({ description: 'The goal to change. Leave out to add a new goal.' })),
    title: schema.string({ min: 1, max: 120, description: 'What the goal is.' }),
    target: schema.nullable(schema.string({ min: 0, max: 200, description: 'The measure or target, or null.' })),
    due_on: schema.nullable(schema.isoDate({ description: 'The due date as YYYY-MM-DD, or null.' })),
    status: schema.enumOf(GOAL_STATUSES, { description: 'open, done or dropped.' }),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    const values = {
      client_id: input.client_id,
      title: input.title,
      target: input.target && input.target.length > 0 ? input.target : null,
      due_on: input.due_on,
      status: input.status,
      completed_at: input.status === 'done' ? new Date().toISOString() : null,
    };
    if (input.goal_id !== undefined) {
      const { data, error } = await ctx.supabase
        .from('goals')
        .update(values)
        .eq('id', input.goal_id)
        .eq('client_id', input.client_id)
        .select('id, status')
        .maybeSingle();
      if (error) throw error;
      if (!data) refuse('not_found', 'That goal could not be found.');
      return { goal: data as { id: string; status: string } };
    }
    const { data, error } = await ctx.supabase
      .from('goals')
      .insert({ ...values, account_id: ctx.accountId, created_by: ctx.userId })
      .select('id, status')
      .single();
    if (error) throw error;
    return { goal: data as { id: string; status: string } };
  },
};

type NoteInput = { client_id: string; body: string; tags?: string[]; pinned?: boolean };

export const addClientNote: ToolDef<NoteInput, { note: { id: string } }> = {
  name: 'add_client_note',
  title: 'Add a coach note',
  description:
    'Add a coach note about one client, with an optional list of tags and an optional pin. Notes are for the coaches only; the client never sees them. Writes a note and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<NoteInput>({
    client_id: CLIENT_ID,
    body: schema.string({ min: 1, max: 5000, description: 'The note.' }),
    tags: schema.optional(schema.list(TAG, TAG_LIST)),
    pinned: schema.optional(schema.boolean({ description: 'True to pin the note to the top.' })),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    const { data, error } = await ctx.supabase
      .from('client_coach_notes')
      .insert({
        account_id: ctx.accountId,
        client_id: input.client_id,
        body: input.body,
        created_by: ctx.userId,
        pinned: input.pinned ?? false,
        tags: input.tags ?? [],
      })
      .select('id')
      .single();
    if (error) throw error;
    return { note: data as { id: string } };
  },
};

type NoteUpdateInput = { client_id: string; note_id: string; pinned?: boolean; tags?: string[] };

export const updateClientNote: ToolDef<NoteUpdateInput, { note: { id: string } }> = {
  name: 'update_client_note',
  title: 'Pin a note or change its tags',
  description:
    'Pin or unpin one coach note, or replace its tags. Give pinned, tags, or both. Writes the note and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<NoteUpdateInput>({
    client_id: CLIENT_ID,
    note_id: schema.uuid({ description: 'The note to change, a UUID from get_client_notes.' }),
    pinned: schema.optional(schema.boolean({ description: 'True to pin, false to unpin.' })),
    tags: schema.optional(schema.list(TAG, TAG_LIST)),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    if (input.pinned === undefined && input.tags === undefined) {
      refuse('invalid_input', 'Give pinned, tags, or both.');
    }
    const values: { pinned?: boolean; tags?: string[] } = {};
    if (input.pinned !== undefined) values.pinned = input.pinned;
    if (input.tags !== undefined) values.tags = input.tags;
    const { data, error } = await ctx.supabase
      .from('client_coach_notes')
      .update(values)
      .eq('id', input.note_id)
      .eq('client_id', input.client_id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) refuse('not_found', 'That note could not be found.');
    return { note: data as { id: string } };
  },
};

type InstructionsInput = { client_id: string; body: string };

export const updateInstructions: ToolDef<InstructionsInput, { instructions: { updated_at: string } }> = {
  name: 'update_instructions',
  title: 'Write the client’s instructions',
  description:
    'Replace the instructions document of one client: the text the client sees in their app. An empty body clears it. Writes the document and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<InstructionsInput>({
    client_id: CLIENT_ID,
    body: schema.string({ min: 0, max: 20000, description: 'The instructions text.' }),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    const { data, error } = await ctx.supabase
      .from('client_instructions')
      .upsert(
        { client_id: input.client_id, account_id: ctx.accountId, body: input.body, updated_by: ctx.userId },
        { onConflict: 'client_id' },
      )
      .select('updated_at')
      .single();
    if (error) throw error;
    return { instructions: data as { updated_at: string } };
  },
};

type TagsInput = { client_id: string; tags: string[] };

export const setClientTags: ToolDef<TagsInput, { tags: string[] }> = {
  name: 'set_client_tags',
  title: 'Set a client’s tags',
  description:
    'Set the whole tag list of one client, up to ten tags. The list replaces the old one. Tags are for the coach’s own filters and are not shown to the client. Writes the tags and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<TagsInput>({
    client_id: CLIENT_ID,
    tags: schema.list(TAG, TAG_LIST),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    const { error } = await ctx.supabase.rpc('replace_client_tags', { p_client_id: input.client_id, p_tags: input.tags });
    if (error) refusalFor(error, { not_found: 'That client could not be found.' });
    return { tags: input.tags };
  },
};

type ProfileInput = { client_id: string; name: string; contact_email: string | null };

export const updateClientProfile: ToolDef<ProfileInput, { client: { id: string } }> = {
  name: 'update_client_profile',
  title: 'Change a client’s name or email',
  description:
    'Change the name and the contact email of one client. Pass null for the email to clear it. Birth date and the join code are not changed here. Writes the profile and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<ProfileInput>({
    client_id: CLIENT_ID,
    name: schema.string({ min: 1, max: 80, description: 'The client’s name.' }),
    contact_email: schema.nullable(
      schema.string({ min: 3, max: 200, pattern: EMAIL_PATTERN, description: 'The contact email, or null.' }),
    ),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    const { error } = await ctx.supabase.rpc('update_client_profile', {
      p_client_id: input.client_id,
      p_name: input.name,
      p_contact_email: input.contact_email,
    });
    if (error) refusalFor(error, { not_found: 'That client could not be found.' });
    return { client: { id: input.client_id } };
  },
};

type StepGoalInput = { client_id: string; goal: number };

export const setClientStepGoal: ToolDef<StepGoalInput, { goal: number }> = {
  name: 'set_client_step_goal',
  title: 'Set a client’s daily step goal',
  description:
    'Set the daily step goal of one client, from 1,000 to 100,000 steps. The client sees it on Today, and the streak counts the days that reach it. Writes the client and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<StepGoalInput>({
    client_id: CLIENT_ID,
    goal: schema.integer({ min: 1000, max: 100000, description: 'The goal in steps a day.' }),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    const { error } = await ctx.supabase.rpc('set_client_step_goal', { p_client_id: input.client_id, p_goal: input.goal });
    if (error) refusalFor(error, { not_found: 'That client could not be found.' });
    return { goal: input.goal };
  },
};

type CheckInsInput = { client_id: string; enabled: boolean; day: CheckinDay | null; every_weeks: number | null; start_on: string | null };

export const setClientCheckIns: ToolDef<CheckInsInput, { enabled: boolean }> = {
  name: 'set_client_check_ins',
  title: 'Set a client’s check-in schedule',
  description:
    'Set one client’s check-ins: on or off ("No check-ins"), the weekday, every 1 to 4 weeks, and an optional start date before which nothing is due. Turning check-ins off keeps the day and the cadence. Writes the client and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<CheckInsInput>({
    client_id: CLIENT_ID,
    enabled: schema.boolean({ description: 'False for "No check-ins".' }),
    day: schema.nullable(schema.enumOf(CHECKIN_DAYS, { description: 'The check-in weekday, mon to sun. Needed when enabled.' })),
    every_weeks: schema.nullable(schema.integer({ min: 1, max: 4, description: 'A check-in every 1 to 4 weeks. Needed when enabled.' })),
    start_on: schema.nullable(schema.isoDate({ description: 'The Check-Ins Start date, YYYY-MM-DD, or null for none.' })),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    if (input.enabled && (input.day === null || input.every_weeks === null)) refuse('invalid_input', 'Pick a check-in day and how often.');
    const { error } = await ctx.supabase.rpc('set_client_check_ins', {
      p_client_id: input.client_id,
      p_enabled: input.enabled,
      p_day: input.day,
      p_every_weeks: input.every_weeks,
      p_start_on: input.start_on,
    });
    if (error) {
      refusalFor(error, { not_found: 'That client could not be found.', invalid_input: 'Pick a day, 1 to 4 weeks, and a start date within a year.' });
    }
    return { enabled: input.enabled };
  },
};

type TrackersInput = { client_id: string; trackers: Tracker[] };

export const setClientDailyLogTrackers: ToolDef<TrackersInput, { trackers: Tracker[] }> = {
  name: 'set_client_daily_log_trackers',
  title: 'Choose a client’s Daily Log trackers',
  description:
    'Choose which trackers one client sees in the Daily Log: weight, sleep, hrv, energy, mood, workout, meal_plan, meals and supplements. Notes are always shown. Writes the client and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<TrackersInput>({
    client_id: CLIENT_ID,
    trackers: schema.list(schema.enumOf(TRACKERS), { max: TRACKERS.length, description: 'The trackers to show. An empty list shows notes only.' }),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    const { error } = await ctx.supabase.rpc('set_client_daily_log_trackers', { p_client_id: input.client_id, p_trackers: input.trackers });
    if (error) refusalFor(error, { not_found: 'That client could not be found.' });
    return { trackers: trackerList(input.trackers) };
  },
};

type PhaseInput = { client_id: string; phase_id: string | null; note?: string };

export const setClientPhase: ToolDef<PhaseInput, { phase_id: string | null }> = {
  name: 'set_client_phase',
  title: 'Move a client to a program phase',
  description:
    'Move one client to a program phase, or to no phase by passing a null phase_id. The move is kept in the client’s phase history, with an optional note. Advancing a client is always the coach’s choice. Writes the client and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<PhaseInput>({
    client_id: CLIENT_ID,
    phase_id: schema.nullable(schema.uuid({ description: 'The phase to move to, a UUID from list_phases, or null.' })),
    note: schema.optional(schema.string({ min: 0, max: 300, description: 'Why the client moved, if worth recording.' })),
  }),
  subjectOf: (input) => input.client_id,
  async run(ctx, input) {
    const { error } = await ctx.supabase.rpc('set_client_program_phase', {
      p_client_id: input.client_id,
      p_phase_id: input.phase_id,
      p_note: input.note ?? null,
    });
    if (error) refusalFor(error, { not_found: 'That client or phase could not be found.' });
    return { phase_id: input.phase_id };
  },
};

type PhaseUpdateInput = { phase_id: string; name?: string; description?: string | null; color?: string };

export const updatePhase: ToolDef<PhaseUpdateInput, { phase: { id: string } }> = {
  name: 'update_phase',
  title: 'Rename or describe a program phase',
  description:
    'Rename a program phase, change its description or its colour. Give at least one of name, description or color. Names must be unique in the account. Writes the phase and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<PhaseUpdateInput>({
    phase_id: schema.uuid({ description: 'The phase to change, a UUID from list_phases.' }),
    name: schema.optional(schema.string({ min: 1, max: 40, description: 'The new name.' })),
    description: schema.optional(schema.nullable(schema.string({ min: 0, max: 300, description: 'What the phase is for.' }))),
    color: schema.optional(schema.string({ min: 7, max: 7, pattern: PHASE_COLOR, description: 'A colour as #rrggbb.' })),
  }),
  async run(ctx, input) {
    if (input.name === undefined && input.description === undefined && input.color === undefined) {
      refuse('invalid_input', 'Give a name, a description or a colour to change.');
    }
    const values: Record<string, unknown> = {};
    if (input.name !== undefined) values.name = input.name;
    if (input.description !== undefined) values.description = input.description === '' ? null : input.description;
    if (input.color !== undefined) values.color = input.color;
    const { data, error } = await ctx.supabase.from('phases').update(values).eq('id', input.phase_id).select('id').maybeSingle();
    if (error) {
      if ((error as { code?: string }).code === '23505') refuse('invalid_input', 'Another phase already has that name.');
      throw error;
    }
    if (!data) refuse('not_found', 'That phase could not be found.');
    return { phase: data as { id: string } };
  },
};

type IntakeFieldInput = { question_id: string; profile_field: 'goal' | 'timezone' | null };

export const setIntakeProfileField: ToolDef<IntakeFieldInput, { question_id: string; profile_field: string | null }> = {
  name: 'set_intake_profile_field',
  title: 'Map an intake question to a profile field',
  description:
    'Choose which profile field an intake question fills in: the goal or the timezone, or none. Only questions on an intake (questionnaire) form can be mapped. Writes the question and is recorded in the audit log.',
  domain: 'clients',
  effect: 'write',
  roles: ['owner', 'coach'],
  input: schema.object<IntakeFieldInput>({
    question_id: schema.uuid({ description: 'The question, a UUID from the intake form.' }),
    profile_field: schema.nullable(schema.enumOf(['goal', 'timezone'] as const, { description: 'goal, timezone, or null.' })),
  }),
  async run(ctx, input) {
    const { data: question, error: readError } = await ctx.supabase
      .from('form_questions')
      .select('id, forms(type)')
      .eq('id', input.question_id)
      .maybeSingle();
    if (readError) throw readError;
    if (!question) refuse('not_found', 'That question could not be found.');
    const form = (question as unknown as { forms: { type: string } | { type: string }[] | null }).forms;
    const type = Array.isArray(form) ? form[0]?.type : form?.type;
    if (type !== 'questionnaire') refuse('invalid_input', 'Only questions on an intake form can fill a profile field.');

    const { error } = await ctx.supabase.from('form_questions').update({ profile_field: input.profile_field }).eq('id', input.question_id);
    if (error) throw error;
    return { question_id: input.question_id, profile_field: input.profile_field };
  },
};

export const listPhases: ToolDef<Record<string, never>, { phases: { id: string; name: string; position: number; description: string | null; color: string }[] }> = {
  name: 'list_phases',
  title: 'List program phases',
  description:
    'The program phases of this coaching account, in order, with their names, descriptions and colours. Use it to find a phase id before calling set_client_phase. Read only.',
  domain: 'clients',
  effect: 'read',
  roles: ['owner', 'coach'],
  input: schema.object<Record<string, never>>({}),
  async run(ctx) {
    const { data, error } = await ctx.supabase.from('phases').select('id, name, position, description, color').order('position');
    if (error) throw error;
    return { phases: (data ?? []) as { id: string; name: string; position: number; description: string | null; color: string }[] };
  },
};
