import { isValidElement, type ReactElement } from 'react';
import Link from 'next/link';
import { describe, expect, it, vi } from 'vitest';
import { ExportLinks } from '@/components/clients/export-links';

// The component is called here as a plain function, so it cannot read React's context for the language.
vi.mock('#language', async () => {
  const { makeTranslate } = await import('@/lib/language/translate');
  return { useT: () => makeTranslate('en') };
});

// Each of these pages writes an export to the log. Loading them in the background, as links normally do, filled the log
// with exports nobody made.

const id = '4dbd576c-f07f-4b84-8ba1-23058520b18d';
const links = (ExportLinks({ clientId: id }).props as { children: ReactElement<Record<string, unknown>>[] }).children.filter(isValidElement);

describe('the export links on a client page', () => {
  it('the report opens only when it is pressed', () => {
    const report = links.find((link) => link.props.href === `/coach/clients/${id}/report`)!;
    expect(report.type).toBe(Link);
    expect(report.props.prefetch).toBe(false);
  });

  it('the CSV is a plain download, so pressing it logs one export and not two', () => {
    const csv = links.find((link) => link.props.href === `/coach/clients/${id}/export/csv`)!;
    expect(csv.type).toBe('a');
    expect(csv.props.download).toBe(true);
  });
});
