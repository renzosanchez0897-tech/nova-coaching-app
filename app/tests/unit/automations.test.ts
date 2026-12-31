import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  AUTOMATION_NAME_MAX,
  TRIGGERS,
  actionLabel,
  isAction,
  isTrigger,
  stripeStatusLabel,
  triggerLabel,
  triggerNeedsStripe,
  validateAutomationName,
} from '@/lib/automations';

const MIGRATION = path.resolve(process.cwd(), '..', 'supabase', 'migrations', '20261210100000_automations_stripe.sql');

// The quoted values inside a check like `trigger_kind in ('a', 'b')`.
function checkValues(sql: string, column: string): string[] {
  const match = sql.match(new RegExp(`${column} in \\(([^)]*)\\)`));
  if (!match) throw new Error(`no check on ${column}`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);
}

describe('the automation triggers and actions', () => {
  it('recognises the triggers and actions it offers, and nothing else', () => {
    expect(isTrigger('client_joined')).toBe(true);
    expect(isTrigger('client_birthday')).toBe(false);
    expect(isTrigger('')).toBe(false);
    expect(isAction('notify_coach')).toBe(true);
    expect(isAction('send_message')).toBe(false);
  });

  it('marks only the two payment triggers as needing Stripe', () => {
    expect(triggerNeedsStripe('stripe_payment_succeeded')).toBe(true);
    expect(triggerNeedsStripe('stripe_payment_failed')).toBe(true);
    expect(triggerNeedsStripe('check_in_submitted')).toBe(false);
    expect(triggerNeedsStripe('client_joined')).toBe(false);
    expect(triggerNeedsStripe('nonsense')).toBe(false);
  });

  it('gives each trigger and action a plain label, with a fallback for an unknown value', () => {
    expect(triggerLabel('client_joined')).toBe('A client joins');
    expect(triggerLabel('nonsense')).toBe('An unknown trigger');
    expect(actionLabel('coach_note')).toBe('Add a private note to the client');
    expect(actionLabel('nonsense')).toBe('An unknown action');
  });

  it('matches the check constraints in the migration, so the app and the database agree', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    expect([...checkValues(sql, 'trigger_kind')].sort()).toEqual(TRIGGERS.map((trigger) => trigger.value).sort());
    expect([...checkValues(sql, 'action_kind')].sort()).toEqual(ACTIONS.map((action) => action.value).sort());
  });
});

describe('the automation name', () => {
  it('trims the name and keeps it', () => {
    expect(validateAutomationName('  Welcome note  ')).toEqual({ ok: true, value: 'Welcome note' });
  });

  it('refuses a blank name', () => {
    expect(validateAutomationName('')).toEqual({ ok: false, error: 'Name the automation.' });
    expect(validateAutomationName('   ')).toEqual({ ok: false, error: 'Name the automation.' });
  });

  it('accepts the longest name and refuses one more character', () => {
    expect(validateAutomationName('x'.repeat(AUTOMATION_NAME_MAX)).ok).toBe(true);
    expect(validateAutomationName('x'.repeat(AUTOMATION_NAME_MAX + 1))).toEqual({
      ok: false,
      error: `Use ${AUTOMATION_NAME_MAX} characters or fewer.`,
    });
  });
});

describe('the Stripe status label', () => {
  it('names each status the database allows', () => {
    expect(stripeStatusLabel('connected')).toBe('Connected');
    expect(stripeStatusLabel('pending')).toBe('Connecting');
    expect(stripeStatusLabel('error')).toBe('Needs attention');
    expect(stripeStatusLabel('not_connected')).toBe('Not connected');
  });

  it('treats anything unknown as not connected', () => {
    expect(stripeStatusLabel('whatever')).toBe('Not connected');
  });
});
