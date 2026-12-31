'use server';

import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { draftsFromJson, FORM_LIMITS, isBuilderQuestionType, validateQuestionDraft, type ValidQuestion } from '@/lib/forms';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The coach publishes the weekly check-in she built. The questions are checked here with the same rules as the forms
// builder, then the database makes the new version. Clients on the old version move to it; answers already given stay.
export async function publishCheckInForm(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();

  let drafts;
  try {
    drafts = draftsFromJson(String(formData.get('questions') ?? ''));
  } catch {
    return { error: 'Could not read the questions. Reload the page and try again.' };
  }
  if (drafts.length === 0) return { error: 'Add at least one question.' };
  if (drafts.some((draft) => draft.row >= FORM_LIMITS.questions)) return { error: `Use up to ${FORM_LIMITS.questions} questions.` };

  const fieldErrors: Record<string, string> = {};
  const questions: ValidQuestion[] = [];
  for (const draft of drafts) {
    if (!isBuilderQuestionType(draft.type)) {
      fieldErrors[`q${draft.row}`] = 'Choose a question type.';
      continue;
    }
    const checked = validateQuestionDraft(draft);
    if (checked.ok) questions.push(checked.value);
    else fieldErrors[`q${draft.row}`] = checked.error;
  }
  if (Object.keys(fieldErrors).length > 0) return { error: 'Fix the questions marked below.', fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc('publish_check_in_form', {
    p_title: 'Weekly check-in',
    p_questions: questions.map((question) => ({
      type: question.type,
      label: question.label,
      required: question.required,
      min: question.min,
      max: question.max,
      unit: question.unit,
      options: question.options,
      config: question.config ?? {},
    })),
  });
  if (error) return { error: userMessage(error, 'Could not publish the check-in. Try again.') };

  revalidatePath('/coach/check-in-form');
  revalidatePath('/coach/forms');
  return { message: 'Published. Clients on the weekly check-in now get this version. Answers already given stay as they were.' };
}
