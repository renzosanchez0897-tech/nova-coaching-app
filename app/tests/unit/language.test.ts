import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { appTexts } from '@/lib/language/pt/app';
import { coachTexts } from '@/lib/language/pt/coach';
import { makeTranslate, parseLanguage } from '@/lib/language/translate';
import { homeDateLabel, monthDayLabel } from '@/lib/client-home';
import { dateLabel, shortDateLabel } from '@/lib/today';
import { weekLabel } from '@/lib/training-weeks';

const en = makeTranslate('en');
const pt = makeTranslate('pt', [appTexts, coachTexts]);

describe('translate', () => {
  it('gives the English text when English is chosen, with its values filled in', () => {
    expect(en('Save')).toBe('Save');
    expect(en('{0} of {1} sets', 2, 5)).toBe('2 of 5 sets');
    expect(en('Back|button')).toBe('Back');
    expect(en.maybe(null)).toBeNull();
  });

  it('gives the Portuguese text, and the original where there is none', () => {
    expect(pt('Save')).toBe('Salvar');
    expect(pt('{0} of {1} sets', 2, 5)).toBe('2 de 5 séries');
    expect(pt('Leg day (heavy)')).toBe('Leg day (heavy)');
    expect(pt('Not a text of the app {0}', 3)).toBe('Not a text of the app 3');
    expect(pt('')).toBe('');
  });

  it('tells a word on a button from the same word on a label', () => {
    expect(pt('Back|button')).toBe('Voltar');
    expect(pt('Back')).toBe('Costas');
    expect(pt('Resume|button')).toBe('Continuar');
  });

  it('translates sentences that the plain functions build', () => {
    expect(pt('Keep the notes to 200 characters.')).toBe('Limite as notas a 200 caracteres.');
    expect(pt('Add 2 photos.')).toBe('Adicione 2 fotos.');
    expect(pt('Protein must be a number.')).toBe('Proteína deve ser um número.');
  });

  it('leaves names that someone typed as they are', () => {
    expect(pt('June is added to your library.')).toBe('June foi adicionado à sua biblioteca.');
    expect(pt('Chest and Back')).toBe('Chest and Back');
  });

  it('writes dates the Portuguese way', () => {
    expect(pt(dateLabel('2026-12-03'))).toBe('Quinta-feira, 3 de dezembro de 2026');
    expect(pt(shortDateLabel('2026-12-01'))).toBe('Terça-feira, 1 de dezembro');
    expect(pt(homeDateLabel('2026-12-10'))).toBe('Quinta-feira, 10 de dezembro');
    expect(pt(monthDayLabel('2026-12-16'))).toBe('16 de dez');
    expect(pt(weekLabel('2026-12-28', '2026-12-29'))).toBe('28 de dez – 3 de jan');
    expect(pt(weekLabel('2026-12-07', '2026-12-29'))).toBe('7 – 13 de dez');
    expect(pt(weekLabel('2025-12-08', '2026-12-29'))).toBe('8 – 14 de dez, 2025');
    expect(pt('Due Dec 16')).toBe('Vence 16 de dez');
  });

  it('reads anything it does not know as English', () => {
    expect(parseLanguage('pt')).toBe('pt');
    for (const value of ['en', 'fr', undefined, null, 1]) expect(parseLanguage(value)).toBe('en');
  });
});

// A new text in a page needs its Portuguese in src/lib/language/pt/app.ts (clients' app, sign-in) or pt/coach.ts (coach pages).
describe('the Portuguese texts', () => {
  const files = (folder: string): string[] =>
    readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(folder, entry.name)) : entry.name.endsWith('.tsx') ? [join(folder, entry.name)] : [],
    );
  const texts = new Map<string, string>();
  for (const file of files(join(__dirname, '../../src'))) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ['t', 'tr'].includes(node.expression.text)) {
        const [text] = node.arguments;
        if (text && ts.isStringLiteralLike(text)) texts.set(text.text, file);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  const holes = (text: string) => new Set(text.match(/\{\d\}/g));

  it('covers every text of the pages', () => {
    expect(texts.size).toBeGreaterThan(1000);
    const missing = [...texts].filter(([text]) => !Object.hasOwn(appTexts.texts, text) && !Object.hasOwn(coachTexts.texts, text));
    expect(missing).toEqual([]);
  });

  it('puts in the same values as the English text', () => {
    for (const [english, translated] of [...Object.entries(appTexts.texts), ...Object.entries(coachTexts.texts)]) {
      const wanted = holes(english);
      for (const hole of holes(translated)) expect(wanted, english).toContain(hole);
      // Only an English word ending, as in "photo{1}", may be left out.
      for (const hole of wanted) if (!translated.includes(hole)) expect(english).toMatch(new RegExp(`[a-z]\\${hole}`));
    }
  });
});
