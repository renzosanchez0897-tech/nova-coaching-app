'use server';

import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import { isIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import {
  parseMealOutcome,
  parseProgramOutcome,
  type Blocked,
  type MealOutcome,
  type ProgramOutcome,
} from '@/lib/imported-plans';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// "Use as current plan". The preview and the confirm call the same database function: the preview with p_commit false
// writes nothing. Only the account owner can use an imported plan, the same as the import. The database checks it too.

const OWNER_ONLY = 'Only the account owner can use an imported plan.';
const BAD_INPUT = 'Check the start date and try again.';

function refused(message: string): Blocked {
  return { ok: false, message, unmatched: [], countItems: [], problems: [] };
}

async function gate(clientId: string, sourceId: string, startDate: string): Promise<Blocked | null> {
  const viewer = await requireCoach();
  if (!viewer.isOwner) return refused(OWNER_ONLY);
  if (!isUuid(clientId) || !isUuid(sourceId) || !isIsoDate(startDate)) return refused(BAD_INPUT);
  return null;
}

async function callProgram(clientId: string, programId: string, startDate: string, commit: boolean): Promise<ProgramOutcome> {
  const refusal = await gate(clientId, programId, startDate);
  if (refusal) return refusal;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('use_imported_program', {
    p_program: programId,
    p_start: startDate,
    p_commit: commit,
  });
  if (error) return refused(userMessage(error, 'The copy could not be made. Nothing was written.'));
  const outcome = parseProgramOutcome(data);
  if (outcome.ok && outcome.committed) revalidatePath(`/coach/clients/${clientId}`);
  return outcome;
}

async function callMealPlan(clientId: string, planId: string, startDate: string, commit: boolean): Promise<MealOutcome> {
  const refusal = await gate(clientId, planId, startDate);
  if (refusal) return refusal;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('use_imported_meal_plan', {
    p_plan: planId,
    p_start: startDate,
    p_commit: commit,
  });
  if (error) return refused(userMessage(error, 'The plan could not be set. Nothing was written.'));
  const outcome = parseMealOutcome(data);
  if (outcome.ok && outcome.committed) revalidatePath(`/coach/clients/${clientId}`);
  return outcome;
}

export async function previewImportedProgram(clientId: string, programId: string, startDate: string): Promise<ProgramOutcome> {
  return callProgram(clientId, programId, startDate, false);
}

export async function applyImportedProgram(clientId: string, programId: string, startDate: string): Promise<ProgramOutcome> {
  return callProgram(clientId, programId, startDate, true);
}

export async function previewImportedMealPlan(clientId: string, planId: string, startDate: string): Promise<MealOutcome> {
  return callMealPlan(clientId, planId, startDate, false);
}

export async function applyImportedMealPlan(clientId: string, planId: string, startDate: string): Promise<MealOutcome> {
  return callMealPlan(clientId, planId, startDate, true);
}
