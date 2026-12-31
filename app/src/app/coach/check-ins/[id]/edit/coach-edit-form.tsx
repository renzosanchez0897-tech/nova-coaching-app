'use client';

import { useActionState } from 'react';
import { updateCheckInAnswers } from '@/app/_actions/check-in-edit';
import { QuestionField, type AnswerValues, type SubmitQuestion } from '@/app/app/forms/[id]/submit-form';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import type { QuestionDef } from '@/lib/forms';
import { useT } from '#language';

// The answers of one check-in, shown with the same fields the client used. Photos and videos are kept as they are.
export function CoachEditForm({
  id,
  questions,
  initial,
}: {
  id: string;
  questions: (QuestionDef & { config: Record<string, unknown> })[];
  initial: AnswerValues;
}) {
  const t = useT();
  const [state, formAction] = useActionState(updateCheckInAnswers, null);
  const values: AnswerValues = state?.values ?? initial;

  return (
    <form action={formAction} className="space-y-5" noValidate>
      <input type="hidden" name="id" value={id} />
      {questions.map((question) => {
        const name = `a_${question.id}`;
        if (question.type === 'photo' || question.type === 'video') {
          const saved = typeof values[name] === 'string' ? (values[name] as string) : '';
          return (
            <div key={question.id} className="space-y-2">
              <p className="text-sm font-medium text-neutral-800">{t(question.label)}</p>
              <p className="text-sm text-neutral-700">
                {t('{0} stay as the client sent them.', question.type === 'video' ? t('The videos') : t('The photos'))}
              </p>
              <input type="hidden" name={name} value={saved} />
            </div>
          );
        }
        return <QuestionField key={question.id} question={question as SubmitQuestion} state={state} values={values} />;
      })}
      <FormMessages state={state} />
      <SubmitButton label={t('Save changes')} pendingLabel={t('Saving...')} />
    </form>
  );
}
