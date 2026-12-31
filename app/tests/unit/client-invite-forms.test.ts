import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The coach's screens offer the invite email only when an email can go out.

vi.mock('@/app/_actions/clients', () => ({ addClient: async () => null, emailClientInvite: async () => null, regenerateJoinCode: async () => null }));

import { AddClientForm } from '@/app/coach/clients/add-client-form';
import { RegenerateCodeForm } from '@/app/coach/clients/[id]/regenerate-code-form';

const addForm = (canEmail: boolean) => renderToStaticMarkup(createElement(AddClientForm, { phases: [], canEmail }));
const codeForm = (email: string | null, canEmail: boolean) =>
  renderToStaticMarkup(createElement(RegenerateCodeForm, { clientId: 'client-1', email, canEmail }));

describe('the add client form', () => {
  it('has the invite box, ticked from the start', () => {
    expect(addForm(true)).toMatch(/<input type="checkbox"[^>]*name="emailInvite"[^>]*checked=""/);
  });

  it('has no invite box when no email can go out', () => {
    expect(addForm(false)).not.toContain('emailInvite');
  });
});

describe('the join code box on the client page', () => {
  it('offers the email and names where it goes', () => {
    const html = codeForm('ana@example.test', true);
    expect(html).toContain('The invite goes to ana@example.test');
    expect(html).toMatch(/value="email"[^>]*>Email the invite</);
    expect(html).toMatch(/value="code"[^>]*>Make a new join code</);
  });

  it('asks for an email first when the client has none', () => {
    const html = codeForm(null, true);
    expect(html).toContain('Save an email for this client');
    expect(html).not.toContain('value="email"');
  });

  it('only makes codes when no email can go out', () => {
    const html = codeForm('ana@example.test', false);
    expect(html).not.toContain('value="email"');
    expect(html).toContain('Make a new join code');
  });
});
