import type { SupabaseClient } from '@supabase/supabase-js';
import { isIsoDate } from '@/lib/dates';
import { CLIENT_MEDIA_BUCKET } from '@/lib/media/storage';
import { MESSAGE_VIDEO_BUCKET } from '@/lib/message-video';

// The database client behind Client view. The client pages were written for a signed-in client, whose row policies return
// only their own rows. A coach's policies return the rows of every client, so here each read is tied to the one client
// being viewed. A table that is not listed below is refused, and so is every write: a new read on a client page fails in
// Client view until it is added here with the way it is tied to the client.

// Tables with the client on the row.
const OWN_ROWS = new Set([
  'assignment_exercises',
  'assignments',
  'cardio_sessions',
  'check_ins',
  'client_preferences',
  'daily_logs',
  'form_assignments',
  'form_submissions',
  'habit_assignments',
  'meal_completions',
  'meal_item_completions',
  'nutrition_plans',
  'nutrition_targets',
  'supplement_assignments',
]);

// Tables that reach the client through the row they belong to.
const THROUGH: Record<string, string> = {
  form_answers: 'form_submissions',
  messages: 'conversations',
  nutrition_meals: 'nutrition_plans',
  nutrition_menus: 'nutrition_plans',
};

// The coach's own rows, the same for every client: the account's name and unit, and the forms.
const COACH_ROWS = new Set(['accounts', 'forms', 'form_questions']);

// The id of no conversation, for a client who has no messages yet: the thread shows empty and nothing is created.
const NO_CONVERSATION = '00000000-0000-0000-0000-000000000000';

type SelectOptions = { head?: boolean; count?: 'exact' | 'planned' | 'estimated' };
type Rows = Record<string, unknown>[];

export class ClientViewRefusal extends Error {
  constructor(what: string) {
    super(`Client view is read only and does not allow ${what}.`);
    this.name = 'ClientViewRefusal';
  }
}

export function readOnlyClient<Client extends SupabaseClient>(raw: Client, clientId: string): Client {
  function select(table: string, columns = '*', options?: SelectOptions) {
    if (table === 'clients') return raw.from(table).select(columns, options).eq('id', clientId);
    if (OWN_ROWS.has(table)) return raw.from(table).select(columns, options).eq('client_id', clientId);
    if (COACH_ROWS.has(table)) return raw.from(table).select(columns, options);
    const parent = Object.hasOwn(THROUGH, table) ? THROUGH[table] : null;
    if (parent) return raw.from(table).select(`${columns}, ${parent}!inner(client_id)`, options).eq(`${parent}.client_id`, clientId);
    throw new ClientViewRefusal(`reading ${table}`);
  }

  function from(table: string) {
    const refuse = (verb: string) => () => {
      throw new ClientViewRefusal(`${verb} ${table}`);
    };
    return {
      select: (columns?: string, options?: SelectOptions) => select(table, columns, options),
      insert: refuse('adding to'),
      upsert: refuse('saving to'),
      update: refuse('changing'),
      delete: refuse('deleting from'),
    };
  }

  // The client's own database functions answer for the signed-in person, who here is the coach. These read the same rows
  // for the client being viewed, in the same shape. The ones that open or create something do nothing.
  const functions: Record<string, (args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>> = {
    ensure_client_intake: async () => ({ data: null, error: null }),
    mark_conversation_read: async () => ({ data: null, error: null }),
    ensure_conversation: async () => {
      const { data, error } = await raw.from('conversations').select('id').eq('client_id', clientId).maybeSingle();
      return { data: error ? null : ((data as { id: string } | null)?.id ?? NO_CONVERSATION), error };
    },
    // The app assigns the account's default forms the first time a client opens these pages. Nothing is assigned here:
    // the defaults are returned, so the coach sees the form the client will get.
    ensure_my_check_in_forms: async () => {
      const { data, error } = await raw.from('forms').select('id, title, type').in('system_key', ['weekly_check_in', 'daily_log']);
      return { data, error };
    },
    my_plan_template: async () => {
      const { data, error } = await select('nutrition_plans', 'meal_plan_templates(name, instructions:document->>instructions)')
        .is('ended_at', null)
        .order('assigned_at', { ascending: false })
        .limit(1);
      const template = ((data ?? []) as unknown as { meal_plan_templates: { name: string; instructions: string | null } | null }[])[0]?.meal_plan_templates;
      return { data: template ? [{ name: template.name, instructions: template.instructions?.trim() || null }] : [], error };
    },
    my_habit_items: async ({ p_on }) => {
      const { data, error } = await activeOn('habit_assignments', 'id, starts_on, habits!inner(name, description), habit_logs(done, log_date)', p_on)
        .eq('habit_logs.log_date', p_on as string)
        .order('habits(name)')
        .order('created_at');
      const rows = (data ?? []) as unknown as { id: string; starts_on: string; habits: { name: string; description: string | null }; habit_logs: { done: boolean }[] }[];
      return {
        data: rows.map((row) => ({
          assignment_id: row.id,
          item_name: row.habits.name,
          description: row.habits.description,
          starts_on: row.starts_on,
          done: row.habit_logs[0]?.done ?? false,
        })),
        error,
      };
    },
    my_supplement_items: async ({ p_on }) => {
      const { data, error } = await activeOn('supplement_assignments', 'id, dose, timing, supplements!inner(name), supplement_logs(taken, log_date)', p_on)
        .eq('supplement_logs.log_date', p_on as string)
        .order('supplements(name)')
        .order('created_at');
      const rows = (data ?? []) as unknown as { id: string; dose: string; timing: string | null; supplements: { name: string }; supplement_logs: { taken: boolean }[] }[];
      return {
        data: rows.map((row) => ({
          assignment_id: row.id,
          item_name: row.supplements.name,
          dose: row.dose,
          timing: row.timing,
          taken: row.supplement_logs[0]?.taken ?? false,
        })),
        error,
      };
    },
    my_weekly_progress: async () => {
      const { data, error } = await select('form_submissions', 'id, for_date, forms!inner(type), form_answers(question_label, value_number, value_json)')
        .eq('forms.type', 'check_in')
        .order('for_date')
        .order('submitted_at');
      const rows = (data ?? []) as unknown as { id: string; for_date: string; form_answers: Rows }[];
      return { data: rows.flatMap((row) => row.form_answers.map((answer) => ({ submission_id: row.id, for_date: row.for_date, ...answer }))), error };
    },
  };

  // The client's habits or supplements in force on one day.
  function activeOn(table: 'habit_assignments' | 'supplement_assignments', columns: string, day: unknown) {
    if (typeof day !== 'string' || !isIsoDate(day)) throw new ClientViewRefusal('a day that is not a date');
    return select(table, columns).lte('starts_on', day).or(`ends_on.is.null,ends_on.gte.${day}`);
  }

  function rpc(name: string, args: Record<string, unknown> = {}) {
    if (!Object.hasOwn(functions, name)) throw new ClientViewRefusal(`calling ${name}`);
    return functions[name](args);
  }

  // The client's profile photo. A file's path is <account>/<client>/..., and only this client's folder opens.
  // The coach's screen recordings in this client's thread: only a video that a message of this client's points at opens.
  const messageVideos = {
    createSignedUrls: async (paths: string[], seconds: number) => {
      const { data, error } = await select('messages', 'video_path').in('video_path', paths);
      if (error) return { data: null, error };
      const allowed = new Set(((data ?? []) as unknown as { video_path: string }[]).map((row) => row.video_path));
      if (paths.some((path) => !allowed.has(path))) throw new ClientViewRefusal('opening the files of another client');
      return raw.storage.from(MESSAGE_VIDEO_BUCKET).createSignedUrls(paths, seconds);
    },
  };

  const storage = {
    from(bucket: string) {
      if (bucket === MESSAGE_VIDEO_BUCKET) return messageVideos;
      if (bucket !== CLIENT_MEDIA_BUCKET) throw new ClientViewRefusal(`opening ${bucket}`);
      const own = (path: string) => {
        if (path.split('/')[1] !== clientId || path.includes('..')) throw new ClientViewRefusal('opening the files of another client');
        return path;
      };
      return {
        list: (folder: string, options?: Parameters<ReturnType<Client['storage']['from']>['list']>[1]) => raw.storage.from(bucket).list(own(folder), options),
        createSignedUrl: (path: string, seconds: number) => raw.storage.from(bucket).createSignedUrl(own(path), seconds),
      };
    },
  };

  // Only what the client pages use. Anything else (sign-in, live channels) does not exist here.
  return { from, rpc, storage } as unknown as Client;
}
