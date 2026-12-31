'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { makeTranslate, type Dictionary, type Translate } from './translate';

type Chosen = { t: Translate; dictionaries: Dictionary[] };

// English when nothing was chosen, so a component also works on its own (in a test, for example).
const LanguageContext = createContext<Chosen>({ t: makeTranslate('en'), dictionaries: [] });

// Adds a dictionary for everything inside. The coach pages add theirs to the shared one.
export function PortugueseTexts({ dictionary, children }: { dictionary: Dictionary; children: ReactNode }) {
  const outer = useContext(LanguageContext).dictionaries;
  const value = useMemo(() => {
    const dictionaries = [dictionary, ...outer];
    return { t: makeTranslate('pt', dictionaries), dictionaries };
  }, [dictionary, outer]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

// The texts of the page in the person's language: const t = useT(); … t('Save').
// Import it from '#language': package.json points server components to server.ts and everything else here.
export function useT(): Translate {
  return useContext(LanguageContext).t;
}
