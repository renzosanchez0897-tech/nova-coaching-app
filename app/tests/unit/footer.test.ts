import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SiteFooter } from '@/components/site-footer';
import RootLayout from '@/app/layout';

// Next's font loader runs only inside Next. The layout's font is stubbed here, so the layout can render in a test.
vi.mock('next/font/google', () => ({
  Geist: () => ({ variable: 'font-geist-sans-test', className: '' }),
  Geist_Mono: () => ({ variable: 'font-geist-mono-test', className: '' }),
}));

// The page asks for the person's language, which needs a request. English here.
vi.mock('@/lib/language/server', async () => {
  const { makeTranslate } = await import('@/lib/language/translate');
  return { getLanguage: async () => 'en', getT: async () => makeTranslate('en') };
});

const DISCLAIMER = 'Educational wellness tool, not medical advice.';

describe('site footer', () => {
  it('shows the disclaimer text', () => {
    expect(renderToStaticMarkup(createElement(SiteFooter))).toContain(DISCLAIMER);
  });

  it('is rendered by the root layout, so every page gets it', async () => {
    const html = renderToStaticMarkup(await RootLayout({ children: createElement('p', null, 'page body') }));
    expect(html).toContain('page body');
    expect(html).toContain(DISCLAIMER);
  });
});
