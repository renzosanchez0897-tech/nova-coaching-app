'use client';

import type { ReactNode } from 'react';
import { PortugueseTexts } from './context';
import { coachTexts } from './pt/coach';

// The texts that only the coach pages use, so a client's phone never downloads them.
export function PortugueseCoach({ children }: { children: ReactNode }) {
  return <PortugueseTexts dictionary={coachTexts}>{children}</PortugueseTexts>;
}
