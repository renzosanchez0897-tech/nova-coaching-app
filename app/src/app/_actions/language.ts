'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { FormState } from '@/lib/form-state';
import { readString } from '@/lib/input';
import { LANGUAGES, LANGUAGE_COOKIE, LANGUAGE_COOKIE_SECONDS } from '@/lib/language/translate';
import { getSignedInClaims } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The Language row in Settings, for coaches and clients. The choice is kept with the person's sign-in, so it follows them
// to their other devices, and on this device for the pages before sign-in.
export async function saveLanguage(_state: FormState, formData: FormData): Promise<FormState> {
  if (!(await getSignedInClaims())) redirect('/sign-in');
  const language = readString(formData, 'language');
  if (!LANGUAGES.some(({ code }) => code === language)) return { error: 'Choose a language from the list.' };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: { language } });
  // The pages read the choice from the sign-in token, so a new token is asked for right away.
  const { error: refreshError } = error ? { error } : await supabase.auth.refreshSession();
  if (error || refreshError) return { error: 'Could not save your language. Try again.' };

  (await cookies()).set(LANGUAGE_COOKIE, language, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: LANGUAGE_COOKIE_SECONDS,
  });
  revalidatePath('/', 'layout');
  return { message: 'Saved.' };
}
