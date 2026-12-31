import type { SupabaseClient } from '@supabase/supabase-js';
import { convertWeight } from '../checkin';
import { checkInStreakWeeks } from '../client-home';
import { isWeightUnit } from '../constants';
import type { WeighIn } from './insights';
import { checkInRate, checkInStatus, latestDate, type CheckInStatus } from './schedule';

// Reads for the client list, the profile tabs and the client tools. They run through the coach's own session, so RLS keeps
// every row to the coach's account. Nothing here writes. A client id narrows every query to one client.

export type ClientRecord = {
  id: string;
  name: string;
  status: string;
  // The imported phase (active, paused, finished, on_hold, imported), kept as it was.
  phase: string | null;
  // The coach's program phase, and its name.
  program_phase_id: string | null;
  program_phase_name: string | null;
  tags: string[];
  checkin_day: string | null;
  checkin_every_weeks: number | null;
  checkins_enabled: boolean;
  checkins_start_on: string | null;
  joined_at: string | null;
};

export type GoalCounts = { open: number; done: number; dropped: number };

export type ClientSummary = {
  client: ClientRecord;
  checkIn: CheckInStatus;
  nextCheckInOn: string | null;
  checkInRate: { submitted: number; expected: number } | null;
  lastCheckIn: string | null;
  // Weeks in a row with a check-in, at the client's cadence (the same count the client sees).
  streakWeeks: number;
  goals: GoalCounts;
};

export type RosterRow = ClientRecord & {
  checkIn: CheckInStatus;
  lastCheckIn: string | null;
  goals: GoalCounts;
  // Check-in weeks sent over the last 12 weeks, against the schedule. Null when the client has no schedule.
  compliance: { submitted: number; expected: number } | null;
};

export type GoalRecord = {
  id: string;
  title: string;
  target: string | null;
  due_on: string | null;
  status: 'open' | 'done' | 'dropped';
  completed_at: string | null;
  created_at: string;
};

export type NoteRecord = {
  id: string;
  body: string;
  log_date: string;
  pinned: boolean;
  tags: string[];
  created_at: string;
};

const CLIENT_COLUMNS = 'id, name, status, phase, program_phase_id, checkin_day, checkin_every_weeks, checkins_enabled, checkins_start_on, joined_at';

function narrow<T>(query: T, clientId: string | null): T {
  if (clientId === null) return query;
  return (query as unknown as { eq(column: string, value: string): T }).eq('client_id', clientId);
}

// The tags of each client, from the coach-only tag table.
async function tagsByClient(supabase: SupabaseClient, clientId: string | null): Promise<Map<string, string[]>> {
  const { data, error } = await narrow(supabase.from('client_tags').select('client_id, tag').order('tag'), clientId);
  if (error) throw new Error('tags_read_failed');
  const byClient = new Map<string, string[]>();
  for (const row of (data ?? []) as { client_id: string; tag: string }[]) {
    byClient.set(row.client_id, [...(byClient.get(row.client_id) ?? []), row.tag]);
  }
  return byClient;
}

// The name of each program phase in the account, by id.
async function phaseNames(supabase: SupabaseClient): Promise<Map<string, string>> {
  const { data, error } = await supabase.from('phases').select('id, name');
  if (error) throw new Error('phases_read_failed');
  return new Map(((data ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name]));
}

async function clientRecords(supabase: SupabaseClient, clientId: string | null): Promise<ClientRecord[]> {
  let query = supabase.from('clients').select(CLIENT_COLUMNS).order('name');
  if (clientId !== null) query = query.eq('id', clientId);
  const [{ data, error }, tags, names] = await Promise.all([query, tagsByClient(supabase, clientId), phaseNames(supabase)]);
  if (error) throw new Error('clients_read_failed');
  return ((data ?? []) as unknown as Omit<ClientRecord, 'tags' | 'program_phase_name'>[]).map((row) => ({
    ...row,
    program_phase_name: row.program_phase_id ? (names.get(row.program_phase_id) ?? null) : null,
    tags: tags.get(row.id) ?? [],
  }));
}

// Every check-in date per client: the weekly ones by week, and the imported ones by the day they were submitted.
async function checkInDates(supabase: SupabaseClient, clientId: string | null): Promise<Map<string, string[]>> {
  const [weekly, imported] = await Promise.all([
    narrow(supabase.from('check_ins').select('client_id, week_start'), clientId),
    narrow(supabase.from('imported_submissions').select('client_id, submitted_on').eq('kind', 'check_in'), clientId),
  ]);
  if (weekly.error || imported.error) throw new Error('check_ins_read_failed');
  // The check-ins made on the weekly check-in form (the old fixed ones are copied into the form too, so a week may appear twice).
  const forms = await supabase.from('forms').select('id').eq('type', 'check_in');
  if (forms.error) throw new Error('check_ins_read_failed');
  const formIds = (forms.data ?? []).map((form) => form.id as string);
  let submitted: { client_id: string; for_date: string }[] = [];
  if (formIds.length > 0) {
    const result = await narrow(supabase.from('form_submissions').select('client_id, for_date').in('form_id', formIds), clientId);
    if (result.error) throw new Error('check_ins_read_failed');
    submitted = (result.data ?? []) as { client_id: string; for_date: string }[];
  }
  const byClient = new Map<string, string[]>();
  const add = (id: string, date: string | null) => {
    if (!date) return;
    byClient.set(id, [...(byClient.get(id) ?? []), date]);
  };
  for (const row of (weekly.data ?? []) as { client_id: string; week_start: string }[]) add(row.client_id, row.week_start);
  for (const row of (imported.data ?? []) as { client_id: string; submitted_on: string | null }[]) add(row.client_id, row.submitted_on);
  for (const row of submitted) add(row.client_id, row.for_date);
  return byClient;
}

async function goalCounts(supabase: SupabaseClient, clientId: string | null): Promise<Map<string, GoalCounts>> {
  const { data, error } = await narrow(supabase.from('goals').select('client_id, status'), clientId);
  if (error) throw new Error('goals_read_failed');
  const byClient = new Map<string, GoalCounts>();
  for (const row of (data ?? []) as { client_id: string; status: keyof GoalCounts }[]) {
    const counts = byClient.get(row.client_id) ?? { open: 0, done: 0, dropped: 0 };
    counts[row.status] += 1;
    byClient.set(row.client_id, counts);
  }
  return byClient;
}

const NO_GOALS: GoalCounts = { open: 0, done: 0, dropped: 0 };

function summaryFor(client: ClientRecord, dates: string[], goals: GoalCounts, today: string): ClientSummary {
  const lastCheckIn = latestDate(dates);
  const checkIn = checkInStatus({
    day: client.checkin_day,
    everyWeeks: client.checkin_every_weeks,
    lastCheckIn,
    today,
    enabled: client.checkins_enabled,
    startOn: client.checkins_start_on,
  });
  return {
    client,
    checkIn,
    nextCheckInOn: checkIn.dueOn,
    checkInRate: client.checkins_enabled !== false ? checkInRate({ everyWeeks: client.checkin_every_weeks, checkInDates: dates, today }) : null,
    lastCheckIn,
    streakWeeks: checkInStreakWeeks(dates, client.checkin_every_weeks ?? 1, today),
    goals,
  };
}

// Every client of the account, for the list. Ordered by name.
export async function loadRoster(supabase: SupabaseClient, today: string): Promise<RosterRow[]> {
  const [clients, dates, goals] = await Promise.all([clientRecords(supabase, null), checkInDates(supabase, null), goalCounts(supabase, null)]);
  return clients.map((client) => {
    const summary = summaryFor(client, dates.get(client.id) ?? [], goals.get(client.id) ?? NO_GOALS, today);
    return {
      ...client,
      checkIn: summary.checkIn,
      lastCheckIn: summary.lastCheckIn,
      goals: summary.goals,
      compliance: summary.checkInRate,
    };
  });
}

// Every weigh-in on the app's own weekly check-ins, in kg, oldest first, by client. A check-in without a weight is left out.
// Imported weight history is not read here.
export async function loadWeighIns(supabase: SupabaseClient): Promise<Map<string, WeighIn[]>> {
  const { data, error } = await supabase
    .from('check_ins')
    .select('client_id, week_start, weight, weight_unit')
    .not('weight', 'is', null);
  if (error) throw new Error('check_ins_read_failed');
  const byClient = new Map<string, WeighIn[]>();
  for (const row of (data ?? []) as { client_id: string; week_start: string; weight: number | string; weight_unit: string }[]) {
    if (!isWeightUnit(row.weight_unit)) continue;
    const kg = convertWeight(Number(row.weight), row.weight_unit, 'kg');
    byClient.set(row.client_id, [...(byClient.get(row.client_id) ?? []), { measuredOn: row.week_start, kg }]);
  }
  for (const entries of byClient.values()) entries.sort((a, b) => (a.measuredOn < b.measuredOn ? -1 : a.measuredOn > b.measuredOn ? 1 : 0));
  return byClient;
}

// One client's summary, or null when the id is not a client this coach can see.
export async function clientSummary(supabase: SupabaseClient, clientId: string, today: string): Promise<ClientSummary | null> {
  const [clients, dates, goals] = await Promise.all([
    clientRecords(supabase, clientId),
    checkInDates(supabase, clientId),
    goalCounts(supabase, clientId),
  ]);
  const client = clients[0];
  if (!client) return null;
  return summaryFor(client, dates.get(clientId) ?? [], goals.get(clientId) ?? NO_GOALS, today);
}

export async function loadGoals(supabase: SupabaseClient, clientId: string): Promise<GoalRecord[]> {
  const { data, error } = await supabase
    .from('goals')
    .select('id, title, target, due_on, status, completed_at, created_at')
    .eq('client_id', clientId)
    .order('created_at');
  if (error) throw new Error('goals_read_failed');
  return (data ?? []) as GoalRecord[];
}

// Pinned notes first, then the newest by the day they are for.
export async function loadNotes(supabase: SupabaseClient, clientId: string): Promise<NoteRecord[]> {
  const { data, error } = await supabase
    .from('client_coach_notes')
    .select('id, body, log_date, pinned, tags, created_at')
    .eq('client_id', clientId)
    .order('pinned', { ascending: false })
    .order('log_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error('notes_read_failed');
  return (data ?? []).map((row) => ({ ...(row as NoteRecord), tags: (row as NoteRecord).tags ?? [] }));
}

export async function loadInstructions(supabase: SupabaseClient, clientId: string): Promise<{ body: string; updated_at: string } | null> {
  const { data, error } = await supabase.from('client_instructions').select('body, updated_at').eq('client_id', clientId).maybeSingle();
  if (error) throw new Error('instructions_read_failed');
  return (data as { body: string; updated_at: string } | null) ?? null;
}
