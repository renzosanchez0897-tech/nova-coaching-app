// The app in two languages. The code is written in English, and the English text is also the key: t('Save') gives 'Salvar'
// when the person chose Portuguese, and 'Save' when they did not or when no translation exists yet.

export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'pt', name: 'Português' },
] as const;
export type Language = (typeof LANGUAGES)[number]['code'];

// The choice is stored with the person's sign-in, so it follows them to every device. This cookie keeps the last choice
// on the device for the pages before sign-in.
export const LANGUAGE_COOKIE = 'nova_language';
export const LANGUAGE_COOKIE_SECONDS = 400 * 24 * 60 * 60;

export function parseLanguage(value: unknown): Language {
  return value === 'pt' ? 'pt' : 'en';
}

export type Dictionary = {
  // Whole texts. {0}, {1}… stand for the values that go in.
  texts: Record<string, string>;
  // Sentences that the plain functions in lib build themselves, such as "3 weeks". Only these are matched by their shape, so
  // that something a coach typed is never taken for a text of the app.
  // 'as written': the values are names or titles that someone typed, so they stay as they are (a client called June).
  shapes?: [english: string | RegExp, translated: string, values?: 'as written'][];
};

export type Translate = {
  (text: string, ...values: (string | number)[]): string;
  // An optional text: nothing in, nothing out.
  maybe: <T extends string | null | undefined>(text: T) => T;
  language: Language;
  // For dates and numbers.
  locale: 'en-US' | 'pt-BR';
  // For a date in the browser: Portuguese when chosen, else the way the device writes dates.
  deviceLocale: 'pt-BR' | undefined;
};

// A word that is a verb on a button and something else on a label is asked for as 'Back|button' (Voltar) and 'Back' (Costas).
const BUTTON = /\|button$/;

const fill = (text: string, values: (string | number)[]) => (values.length === 0 ? text : text.replace(/\{(\d+)\}/g, (hole, index) => String(values[Number(index)] ?? hole)));

// A saved answer on one line, "Sleep quality: 5/10": the question and the answer each in the person's language.
export function answerLine(t: Translate, line: string): string {
  const split = line.indexOf(': ');
  return split < 0 ? t(line) : `${t(line.slice(0, split))}: ${t(line.slice(split + 2))}`;
}

// A summary such as "Energy 8/10 · Sleep 7h": each part on its own.
export function eachPart(t: Translate, line: string): string {
  return line.split(' · ').map((part) => t(part)).join(' · ');
}

function shapeOf(english: string | RegExp): RegExp {
  if (english instanceof RegExp) return english;
  const parts = english.split(/\{\d+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${parts.join('(.+?)')}$`);
}

export function makeTranslate(language: Language, dictionaries: Dictionary[] = []): Translate {
  const shapes = dictionaries.flatMap((dictionary) => dictionary.shapes ?? []).map(([english, translated, values]) => ({ shape: shapeOf(english), translated, asWritten: values === 'as written' }));
  const find = (text: string) => dictionaries.find((dictionary) => Object.hasOwn(dictionary.texts, text))?.texts[text];

  const t = (text: string, ...values: (string | number)[]): string => {
    if (language === 'en' || !text) return fill(text.replace(BUTTON, ''), values);
    const exact = find(text) ?? (BUTTON.test(text) ? find(text.replace(BUTTON, '')) : undefined);
    if (exact !== undefined) return fill(exact, values);
    if (values.length > 0) return fill(text, values);
    for (const { shape, translated, asWritten } of shapes) {
      const match = shape.exec(text);
      // A value can be a text of the app too, such as a day of the week.
      if (match) return fill(translated, match.slice(1).map((value = '') => (asWritten ? value : t(value))));
    }
    return text;
  };
  return Object.assign(t, {
    maybe: <T extends string | null | undefined>(text: T) => (text ? (t(text) as T) : text),
    language,
    locale: language === 'pt' ? ('pt-BR' as const) : ('en-US' as const),
    deviceLocale: language === 'pt' ? ('pt-BR' as const) : undefined,
  });
}
