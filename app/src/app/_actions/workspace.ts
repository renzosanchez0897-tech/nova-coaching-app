'use server';

import { revalidatePath } from 'next/cache';
import type { FormState } from '@/lib/form-state';
import { parseWhole, readString } from '@/lib/input';
import { registry } from '@/lib/tools';
import { buildToolContext } from '@/lib/tools/context';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The coach's changes to the client workspace. Each action runs the matching registry tool as the signed-in coach, so the
// same checks and the same audit row apply as for the assistant and MCP. The form only reads the fields and shows the
// tool's answer.

// Tags come in as one comma-separated field: trimmed, without blanks or repeats.
function tagsFrom(raw: string): string[] {
  return [...new Set(raw.split(',').map((tag) => tag.trim()).filter((tag) => tag !== ''))];
}

async function runTool(name: string, args: Record<string, unknown>, values: Record<string, string>): Promise<FormState> {
  const viewer = await requireCoach();
  const supabase = await createClient();
  const ctx = await buildToolContext({ supabase, accountId: viewer.accountId, userId: viewer.userId, isOwner: viewer.isOwner });
  const outcome = await registry.run(name, ctx, args);
  if (!outcome.ok) return { error: outcome.message, values };
  revalidatePath('/coach', 'layout');
  revalidatePath('/coach/settings/phases');
  revalidatePath('/coach/clients/intakes');
  return { message: 'Saved.' };
}

export async function saveGoal(_state: FormState, formData: FormData): Promise<FormState> {
  const values = {
    clientId: readString(formData, 'clientId'),
    goalId: readString(formData, 'goalId'),
    title: readString(formData, 'title'),
    target: readString(formData, 'target'),
    dueOn: readString(formData, 'dueOn'),
    status: readString(formData, 'status') || 'open',
  };
  return runTool(
    'upsert_goal',
    {
      client_id: values.clientId,
      ...(values.goalId ? { goal_id: values.goalId } : {}),
      title: values.title,
      target: values.target === '' ? null : values.target,
      due_on: values.dueOn === '' ? null : values.dueOn,
      status: values.status,
    },
    values,
  );
}

export async function addNote(_state: FormState, formData: FormData): Promise<FormState> {
  const values = { clientId: readString(formData, 'clientId'), body: readString(formData, 'body'), tags: readString(formData, 'tags') };
  return runTool(
    'add_client_note',
    { client_id: values.clientId, body: values.body, tags: tagsFrom(values.tags), pinned: formData.get('pinned') === 'on' },
    values,
  );
}

export async function saveNoteSettings(_state: FormState, formData: FormData): Promise<FormState> {
  const values = { clientId: readString(formData, 'clientId'), noteId: readString(formData, 'noteId'), tags: readString(formData, 'tags') };
  return runTool(
    'update_client_note',
    { client_id: values.clientId, note_id: values.noteId, pinned: formData.get('pinned') === 'on', tags: tagsFrom(values.tags) },
    values,
  );
}

export async function saveInstructions(_state: FormState, formData: FormData): Promise<FormState> {
  const clientId = readString(formData, 'clientId');
  const raw = formData.get('body');
  const body = typeof raw === 'string' ? raw : '';
  return runTool('update_instructions', { client_id: clientId, body }, { clientId });
}

export async function saveTags(_state: FormState, formData: FormData): Promise<FormState> {
  const values = { clientId: readString(formData, 'clientId'), tags: readString(formData, 'tags') };
  return runTool('set_client_tags', { client_id: values.clientId, tags: tagsFrom(values.tags) }, values);
}

export async function saveProfile(_state: FormState, formData: FormData): Promise<FormState> {
  const values = { clientId: readString(formData, 'clientId'), name: readString(formData, 'name'), contactEmail: readString(formData, 'contactEmail') };
  return runTool(
    'update_client_profile',
    { client_id: values.clientId, name: values.name, contact_email: values.contactEmail === '' ? null : values.contactEmail },
    values,
  );
}

// The daily step goal, typed as a whole number. The tool checks the range and records the change.
export async function saveStepGoal(_state: FormState, formData: FormData): Promise<FormState> {
  const values = { clientId: readString(formData, 'clientId'), goal: readString(formData, 'goal') };
  const goal = parseWhole(values.goal);
  if (goal === null) return { error: 'Enter a goal from 1,000 to 100,000 steps.', values };
  return runTool('set_client_step_goal', { client_id: values.clientId, goal }, values);
}

// The check-in schedule: a frequency of 1 to 4 weeks or "off" (No check-ins), a weekday, and an optional start date.
export async function saveCheckInSchedule(_state: FormState, formData: FormData): Promise<FormState> {
  const values = {
    clientId: readString(formData, 'clientId'),
    frequency: readString(formData, 'frequency'),
    day: readString(formData, 'day'),
    startOn: readString(formData, 'startOn'),
  };
  const off = values.frequency === 'off';
  const every = off ? null : parseWhole(values.frequency);
  if (!off && (every === null || every < 1 || every > 4)) return { error: 'Pick how often the client checks in.', values };
  return runTool(
    'set_client_check_ins',
    {
      client_id: values.clientId,
      enabled: !off,
      day: off ? null : values.day,
      every_weeks: every,
      start_on: values.startOn === '' ? null : values.startOn,
    },
    values,
  );
}

// The Daily Log trackers the client sees: one checkbox per tracker.
export async function saveDailyLogTrackers(_state: FormState, formData: FormData): Promise<FormState> {
  const values = { clientId: readString(formData, 'clientId') };
  const trackers = formData.getAll('trackers').filter((value): value is string => typeof value === 'string');
  return runTool('set_client_daily_log_trackers', { client_id: values.clientId, trackers }, values);
}

export async function saveProgramPhase(_state: FormState, formData: FormData): Promise<FormState> {
  const values = { clientId: readString(formData, 'clientId'), phaseId: readString(formData, 'phaseId'), note: readString(formData, 'note') };
  return runTool(
    'set_client_phase',
    { client_id: values.clientId, phase_id: values.phaseId === '' ? null : values.phaseId, note: values.note },
    values,
  );
}

export async function savePhaseDetails(_state: FormState, formData: FormData): Promise<FormState> {
  const values = {
    phaseId: readString(formData, 'phaseId'),
    name: readString(formData, 'name'),
    description: readString(formData, 'description'),
    color: readString(formData, 'color'),
  };
  return runTool(
    'update_phase',
    { phase_id: values.phaseId, name: values.name, description: values.description, color: values.color },
    values,
  );
}

export async function saveIntakeField(_state: FormState, formData: FormData): Promise<FormState> {
  const values = { questionId: readString(formData, 'questionId'), profileField: readString(formData, 'profileField') };
  return runTool(
    'set_intake_profile_field',
    { question_id: values.questionId, profile_field: values.profileField === '' ? null : values.profileField },
    values,
  );
}
