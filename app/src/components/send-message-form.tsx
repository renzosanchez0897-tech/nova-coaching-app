'use client';

import { useActionState, useEffect, useRef } from 'react';
import { sendMessage } from '@/app/_actions/messages';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { focusRing } from '@/components/ui/classes';
import { useT } from '#language';

const STUB_NOTE = 'Attachments are not available in messages yet';
const stubClass = `inline-flex h-11 w-9 shrink-0 cursor-not-allowed items-center justify-center rounded-[var(--radius-control)] text-muted opacity-50 ${focusRing}`;

// Attach and photo buttons for the composer. The app does not keep attachments yet, so both are switched off and say so.
function AttachmentStubs() {
  const t = useT();
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" disabled aria-label={t('Attach a file. {0}.', t(STUB_NOTE))} title={t(STUB_NOTE)} className={stubClass}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21.4 11.1 12.2 20.3a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
        </svg>
      </button>
      <button type="button" disabled aria-label={t('Add a photo. {0}.', t(STUB_NOTE))} title={t(STUB_NOTE)} className={stubClass}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="1.8" />
          <path d="m21 16-5-5-8 8" />
        </svg>
      </button>
    </div>
  );
}

// The composer under a chat. A coach passes the client id; a client sends in its own thread. The box clears after a send.
export function SendMessageForm({
  clientId,
  showAttachmentStubs = false,
  onSent,
}: {
  clientId?: string;
  showAttachmentStubs?: boolean;
  onSent?: () => void;
}) {
  const t = useT();
  const [state, formAction] = useActionState(sendMessage, null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.message) {
      formRef.current?.reset();
      onSent?.();
    }
  }, [state, onSent]);

  return (
    <form ref={formRef} action={formAction} className="space-y-2 border-t border-line bg-surface p-3" noValidate>
      {clientId ? <input type="hidden" name="clientId" value={clientId} /> : null}
      <label htmlFor="message-body" className="sr-only">
        {t('Message (up to 5000 characters)')}
      </label>
      <div className="flex items-end gap-2">
        {showAttachmentStubs ? <AttachmentStubs /> : null}
        <textarea
          id="message-body"
          name="body"
          rows={2}
          placeholder={t('Write a message')}
          defaultValue={state?.values?.body}
          aria-invalid={state?.fieldErrors?.body ? true : undefined}
          className={`min-h-11 flex-1 resize-y rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-2 text-sm text-ink ${focusRing}`}
        />
        <SubmitButton label={t('Send')} pendingLabel={t('Sending...')} />
      </div>
      {state?.fieldErrors?.body ? (
        <p role="alert" className="text-sm text-bad">
          {t.maybe(state.fieldErrors.body)}
        </p>
      ) : null}
      <FormMessages state={state} />
    </form>
  );
}
