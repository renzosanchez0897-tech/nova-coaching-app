'use client';

import { useActionState } from 'react';
import { saveProfile } from '../_actions/settings';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

export type ProfileValues = { name: string; phone: string; gender: string; birth_date: string | null };

// The name, phone, gender and birth date. Changing the birth date to an age under 18 is refused with a message.
export function ProfileForm({ profile }: { profile: ProfileValues }) {
  const t = useT();
  const [state, formAction] = useActionState<FormState, FormData>(saveProfile, null);
  const values = state?.values;
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="profile-name" label={t('Full name')} error={state?.fieldErrors?.name}>
        <input id="profile-name" name="name" type="text" maxLength={80} defaultValue={values?.name ?? profile.name} className={inputClass} />
      </Field>
      <Field id="profile-phone" label={t('Phone (optional)')} error={state?.fieldErrors?.phone}>
        <input id="profile-phone" name="phone" type="tel" maxLength={30} defaultValue={values?.phone ?? profile.phone} className={inputClass} />
      </Field>
      <Field id="profile-gender" label={t('Gender (optional)')} error={state?.fieldErrors?.gender} hint={t('Write it in your own words, or leave it blank.')}>
        <input id="profile-gender" name="gender" type="text" maxLength={40} defaultValue={values?.gender ?? profile.gender} className={inputClass} />
      </Field>
      <Field id="profile-birth-date" label={t('Date of birth')} error={state?.fieldErrors?.birthDate} hint={t('You must be 18 or over to use the app.')}>
        <input
          id="profile-birth-date"
          name="birthDate"
          type="date"
          defaultValue={values?.birthDate ?? profile.birth_date ?? ''}
          className={inputClass}
        />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Save profile')} pendingLabel={t('Saving...')} />
    </form>
  );
}
