'use client';

import { useActionState } from 'react';
import { saveCompetitionGrade } from '@/app/_actions/competitions';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { GRADE_MAX, GRADE_MIN, RESULT_MAX } from '@/lib/competitions';
import { useT } from '#language';

const GRADES = Array.from({ length: GRADE_MAX - GRADE_MIN + 1 }, (_, index) => GRADE_MIN + index);

// The result and grade of one competition. Saving a blank grade leaves the competition not graded.
export function CompetitionGradeForm({ id, result, grade }: { id: string; result: string | null; grade: number | null }) {
  const t = useT();
  const [state, formAction] = useActionState(saveCompetitionGrade, null);

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-[1fr_9rem_auto] sm:items-end" noValidate>
      <input type="hidden" name="id" value={id} />
      <Field id={`result-${id}`} label={t('Result')} hint={t('Placing, time or score.')} error={state?.fieldErrors?.result}>
        <input
          id={`result-${id}`}
          name="result"
          type="text"
          maxLength={RESULT_MAX}
          defaultValue={state?.values?.result ?? result ?? ''}
          className={inputClass}
        />
      </Field>
      <Field id={`grade-${id}`} label={t('Grade')} error={state?.fieldErrors?.grade}>
        <select id={`grade-${id}`} name="grade" defaultValue={state?.values?.grade ?? (grade === null ? '' : String(grade))} className={inputClass}>
          <option value="">{t('Not graded')}</option>
          {GRADES.map((value) => (
            <option key={value} value={value}>
              {t('{0} of {1}', value, GRADE_MAX)}
            </option>
          ))}
        </select>
      </Field>
      <div className="sm:col-span-3">
        <SubmitButton label={t('Save grade')} pendingLabel={t('Saving...')} variant="secondary" />
      </div>
      <div className="sm:col-span-3">
        <FormMessages state={state} />
      </div>
    </form>
  );
}
