// The coach's automations: what can start one, and what it can do. Keep these lists in step with the check constraints in
// supabase/migrations/20261210100000_automations_stripe.sql.
//
// In this version an automation never messages a client by itself. Its actions only make a draft for the coach to review,
// a private note, or an alert in the app. The blueprint lets a coach switch on auto-send per automation later
// (docs/blueprint/BUILD_SCRIPT.md, rule 6). That is not built here.

export const AUTOMATION_NAME_MAX = 80;

export const TRIGGERS = [
  { value: 'client_joined', label: 'A client joins', needsStripe: false },
  { value: 'check_in_submitted', label: 'A check-in is submitted', needsStripe: false },
  { value: 'stripe_payment_succeeded', label: 'A client payment succeeds', needsStripe: true },
  { value: 'stripe_payment_failed', label: 'A client payment fails', needsStripe: true },
] as const;

export const ACTIONS = [
  { value: 'draft_message', label: 'Draft a message to the client for me to review' },
  { value: 'coach_note', label: 'Add a private note to the client' },
  { value: 'notify_coach', label: 'Alert me in the app' },
] as const;

export type TriggerKind = (typeof TRIGGERS)[number]['value'];
export type ActionKind = (typeof ACTIONS)[number]['value'];

export function isTrigger(value: string): value is TriggerKind {
  return TRIGGERS.some((trigger) => trigger.value === value);
}

export function isAction(value: string): value is ActionKind {
  return ACTIONS.some((action) => action.value === value);
}

export function triggerLabel(value: string): string {
  return TRIGGERS.find((trigger) => trigger.value === value)?.label ?? 'An unknown trigger';
}

export function actionLabel(value: string): string {
  return ACTIONS.find((action) => action.value === value)?.label ?? 'An unknown action';
}

export function triggerNeedsStripe(value: string): boolean {
  return TRIGGERS.some((trigger) => trigger.value === value && trigger.needsStripe);
}

// The name is what the coach calls the automation. It must not be blank, and it must fit the database's limit.
export function validateAutomationName(input: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = input.trim();
  if (value === '') return { ok: false, error: 'Name the automation.' };
  if (value.length > AUTOMATION_NAME_MAX) return { ok: false, error: `Use ${AUTOMATION_NAME_MAX} characters or fewer.` };
  return { ok: true, value };
}

export type StripeStatus = 'not_connected' | 'pending' | 'connected' | 'error';

export function stripeStatusLabel(status: string): string {
  if (status === 'connected') return 'Connected';
  if (status === 'pending') return 'Connecting';
  if (status === 'error') return 'Needs attention';
  return 'Not connected';
}
