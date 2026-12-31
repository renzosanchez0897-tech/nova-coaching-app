'use client';

import { useActionState } from 'react';
import { uploadDocument } from '@/app/_actions/documents';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { DOCUMENT_TITLE_MAX } from '@/lib/documents';
import { useT } from '#language';

// A title and a PDF of up to 10 MB. The server checks both again before anything is stored.
export function UploadDocumentForm() {
  const t = useT();
  const [state, formAction] = useActionState(uploadDocument, null);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="document-title" label={t('Title')} error={state?.fieldErrors?.title}>
        <input
          id="document-title"
          name="title"
          type="text"
          maxLength={DOCUMENT_TITLE_MAX}
          defaultValue={state?.values?.title}
          className={inputClass}
        />
      </Field>
      <Field id="document-file" label={t('PDF file (up to 10 MB)')} error={state?.fieldErrors?.file}>
        <input id="document-file" name="file" type="file" accept="application/pdf" required className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Upload document')} pendingLabel={t('Uploading...')} />
    </form>
  );
}
