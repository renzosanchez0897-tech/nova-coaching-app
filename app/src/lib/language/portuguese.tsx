'use client';

import type { ReactNode } from 'react';
import { PortugueseTexts } from './context';
import { appTexts } from './pt/app';

// Only rendered for someone who chose Portuguese, so nobody else downloads these texts.
export function Portuguese({ children }: { children: ReactNode }) {
  return <PortugueseTexts dictionary={appTexts}>{children}</PortugueseTexts>;
}
