'use client';

import { useActionState } from 'react';
import { saveLanguage } from '@/app/_actions/language';
import { FormMessages } from '@/components/form-messages';
import type { FormState } from '@/lib/form-state';
import { LANGUAGES } from '@/lib/language/translate';
import { useT } from '#language';

// The Language row in Settings: one tap changes every page. Each language is written in its own words, so a person can
// always find theirs.
export function LanguageRow() {
  const t = useT();
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveLanguage, null);
  return (
    <form action={formAction} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="language-title" className="text-lg font-semibold text-neutral-900">
            {t.language === 'pt' ? 'Idioma' : 'Language · Idioma'}
          </h2>
          <p className="text-sm text-neutral-600">{t('The language of the app, on all your devices.')}</p>
        </div>
        <div role="group" aria-labelledby="language-title" className="flex rounded-full border border-neutral-300 p-1">
          {LANGUAGES.map(({ code, name }) => (
            <button
              key={code}
              type="submit"
              name="language"
              value={code}
              lang={code === 'pt' ? 'pt-BR' : code}
              aria-pressed={t.language === code}
              disabled={pending}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 ${
                t.language === code ? 'bg-primary text-white' : 'text-neutral-900 hover:bg-primary-soft'
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <FormMessages state={state?.error ? { error: state.error } : null} />
    </form>
  );
}
