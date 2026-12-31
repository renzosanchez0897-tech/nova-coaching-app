'use client';

import { useActionState } from 'react';
import { setPurposeConsent } from '../_actions/privacy-center';
import { FormMessages } from '@/components/form-messages';
import { LocalTime } from '@/components/local-time';
import { cardClass } from '@/components/styles';
import type { ConsentPurpose } from '@/lib/client-settings';
import type { ConsentPurposeState } from '@/lib/consent';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// One purpose: its status, the date it changed, and Save (grant) and Withdraw. A minor can only withdraw.
export function PurposeCard({
  purpose,
  label,
  description,
  state,
  changedAt,
  adult,
}: {
  purpose: ConsentPurpose;
  label: string;
  description: string;
  state: ConsentPurposeState;
  changedAt: string | null;
  adult: boolean;
}) {
  const t = useT();
  const [result, formAction] = useActionState<FormState, FormData>(setPurposeConsent, null);
  const status =
    state === 'granted' ? t('Permission recorded') : state === 'withdrawn' ? t('Withdrawn') : t('No confirmation recorded');
  return (
    <div className={`${cardClass} space-y-3`}>
      <div className="space-y-1">
        <h3 className="font-semibold text-neutral-900">{label}</h3>
        <p className="text-sm text-neutral-800">{description}</p>
        <p className="text-sm text-neutral-700">
          {status}
          {changedAt ? (
            <>
              {' · '}
              <LocalTime iso={changedAt} />
            </>
          ) : null}
        </p>
      </div>
      <form action={formAction} className="flex flex-wrap gap-3">
        <input type="hidden" name="purpose" value={purpose} />
        <button
          type="submit"
          name="action"
          value="granted"
          disabled={!adult || state === 'granted'}
          className="min-h-11 rounded-md border border-neutral-300 px-4 text-sm font-medium disabled:opacity-50"
        >
          {t('Save')}
        </button>
        <button
          type="submit"
          name="action"
          value="withdrawn"
          disabled={state !== 'granted'}
          className="min-h-11 rounded-md border border-neutral-300 px-4 text-sm font-medium disabled:opacity-50"
        >
          {t('Withdraw')}
        </button>
      </form>
      {adult ? null : <p className="text-sm text-neutral-700">{t('Guardian consent is needed before this can be saved.')}</p>}
      <FormMessages state={result} />
    </div>
  );
}
