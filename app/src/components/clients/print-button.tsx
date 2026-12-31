'use client';

import { buttonBase, buttonVariants } from '@/components/ui/classes';
import { useT } from '#language';

// Opens the browser's print dialog. "Save as PDF" there gives a PDF of the report, with no PDF library needed.
export function PrintButton() {
  const t = useT();
  return (
    <button type="button" onClick={() => window.print()} className={`${buttonBase} ${buttonVariants.primary}`}>
      {t('Print or save as PDF')}
    </button>
  );
}
