'use client';

import { useActionState } from 'react';
import { deleteExercise } from '@/app/_actions/exercises';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { useT } from '#language';

// Deletes one exercise from the library after the coach confirms. Shows why it could not be deleted, if it is still in use.
export function DeleteExerciseForm({ exerciseId, name }: { exerciseId: string; name: string }) {
  const t = useT();
  const [state, formAction] = useActionState(deleteExercise, null);
  return (
    <form
      action={formAction}
      className="flex flex-col items-end gap-1"
      onSubmit={(event) => {
        if (!window.confirm(t('Delete {0} from your library? This cannot be undone.', name))) event.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={exerciseId} />
      <SubmitButton label={t('Delete')} pendingLabel={t('Deleting...')} variant="secondary" />
      <div className="max-w-xs text-right">
        <FormMessages state={state} />
      </div>
    </form>
  );
}
