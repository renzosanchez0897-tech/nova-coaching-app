import { cookies } from 'next/headers';
import { cache, use } from 'react';
import { getSignedInClaims } from '@/lib/session';
import { appTexts } from './pt/app';
import { coachTexts } from './pt/coach';
import { LANGUAGE_COOKIE, makeTranslate, parseLanguage, type Language, type Translate } from './translate';

// The language of this request: the person's own choice once they are signed in, else the last choice on this device.
export const getLanguage = cache(async (): Promise<Language> => {
  const onDevice = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  try {
    const signedIn = await getSignedInClaims();
    return parseLanguage(signedIn ? signedIn.metadata.language : onDevice);
  } catch {
    // The sign-in could not be checked right now. The page itself says so; its language is not worth failing for.
    return parseLanguage(onDevice);
  }
});

const english = makeTranslate('en');
const portuguese = makeTranslate('pt', [appTexts, coachTexts]);

export const getT = cache(async (): Promise<Translate> => ((await getLanguage()) === 'pt' ? portuguese : english));

// The same as useT in the browser, for server components that are not async.
export function useT(): Translate {
  return use(getT());
}
