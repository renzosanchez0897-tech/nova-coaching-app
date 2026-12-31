import { createAutomation } from '@/app/_actions/automations';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { actionLabel, stripeStatusLabel, triggerLabel } from '@/lib/automations';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { AutomationForm } from './automation-form';
import { DeleteAutomationButton } from './automation-delete-button';
import { getT } from '@/lib/language/server';

type AutomationRow = { id: string; name: string; trigger_kind: string; action_kind: string; enabled: boolean };
type StripeRow = { status: string; mode: string };

// The coach's automations, and the Stripe connection that payment triggers need. Until Stripe is connected, those triggers
// stay locked. Nothing in this page runs an automation.
export default async function AutomationsPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();

  const { data: automationData, error: automationError } = await supabase
    .from('automations')
    .select('id, name, trigger_kind, action_kind, enabled')
    .order('created_at');
  if (automationError) throw automationError;
  const automations = (automationData ?? []) as AutomationRow[];

  // No row means Stripe was never connected for this account.
  const { data: stripeData, error: stripeError } = await supabase.from('stripe_connections').select('status, mode').maybeSingle();
  if (stripeError) throw stripeError;
  const stripe = stripeData as StripeRow | null;
  const stripeStatus = stripe?.status ?? 'not_connected';
  const stripeConnected = stripeStatus === 'connected';

  return (
    <>
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">{t('Automations')}</h1>
        <p className="text-sm text-neutral-700">
          {t("Set up what happens when something occurs in a client's account. New automations start paused. An automation never messages a client on its own: it drafts a message for you to review, adds a private note, or alerts you.")}
        </p>

        <div className={cardClass} aria-labelledby="stripe-title">
          <h2 id="stripe-title" className={`${sectionTitleClass} mb-1`}>
            {t('Stripe')}
          </h2>
          <p className="text-sm text-neutral-700">
            {t('Status:')} <span className="font-medium text-neutral-900">{t(stripeStatusLabel(stripeStatus))}</span>
            {stripeConnected ? t(' · {0} mode', stripe?.mode === 'live' ? t('Live') : t('Test')) : null}
          </p>
          <p className="mt-2 text-sm text-neutral-700">
            {t('Payment triggers need a connected Stripe account. Until it is connected, they stay locked.')}
          </p>
        </div>

        <div className={cardClass}>
          <h2 className={`${sectionTitleClass} mb-3`}>{t('Add an automation')}</h2>
          <AutomationForm action={createAutomation} stripeConnected={stripeConnected} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="automations-title">
        <h2 id="automations-title" className={sectionTitleClass}>
          {t('Your automations')}
        </h2>
        {automations.length === 0 ? (
          <p className="text-neutral-700">{t('No automations yet.')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {automations.map((automation) => (
              <li key={automation.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="space-y-0.5">
                  <p className="font-medium text-neutral-900">{automation.name}</p>
                  <p className="text-sm text-neutral-700">{t('When: {0}', t(triggerLabel(automation.trigger_kind)))}</p>
                  <p className="text-sm text-neutral-700">{t('Then: {0}', t(actionLabel(automation.action_kind)))}</p>
                  <p className="text-xs text-neutral-600">{automation.enabled ? t('On') : t('Paused')}</p>
                </div>
                <DeleteAutomationButton automationId={automation.id} name={automation.name} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
