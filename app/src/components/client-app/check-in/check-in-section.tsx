'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { useAppRouter } from '@/components/client-view/client-view-context';
import { BottomSheet } from '../bottom-sheet';
import { Icon } from '../icons';
import { CheckInWizard, type WizardProps } from './check-in-wizard';
import { weeksText } from './streak-card';
import { useT } from '#language';
import { eachPart } from '@/lib/language/translate';

export type ThisWeek = { label: string; summary: string; reviewed: boolean; editHref: string };

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]';

// The week's check-in: the wizard, or the one already sent this week. The success sheet lives here, so it stays open
// when the page reloads its data after the save.
export function CheckInSection({ wizard, thisWeek }: { wizard: WizardProps; thisWeek: ThisWeek | null }) {
  const t = useT();
  const router = useAppRouter();
  const [streak, setStreak] = useState<number | null>(null);
  // The wizard reads its draft from this device, so it renders in the browser only.
  const inBrowser = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  function close() {
    setStreak(null);
    if (wizard.mode.kind === 'edit') router.replace(`/app/checkin?date=${wizard.today}`);
  }

  return (
    <>
      {wizard.mode.kind === 'new' && thisWeek ? (
        <section className="client-card space-y-3 p-5" aria-labelledby="this-week-title">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--good)] text-[var(--card-solid)]">
              <Icon name="check" size={20} />
            </span>
            <div className="min-w-0">
              <h2 id="this-week-title" className="text-lg font-bold text-[var(--ink)]">
                {t("This week's check-in is in")}
              </h2>
              <p className="text-sm text-[var(--ink-3)]">{t('Sent {0}', t(thisWeek.label))}</p>
            </div>
          </div>
          <p className="text-[var(--ink-2)]">{eachPart(t, thisWeek.summary)}</p>
          {thisWeek.reviewed ? (
            <p className="text-sm text-[var(--ink-3)]">{t('Your coach has reviewed it.')}</p>
          ) : (
            <Link href={thisWeek.editHref} className={`inline-flex min-h-11 items-center gap-2 font-semibold text-[var(--brand-text)] ${focus}`}>
              <span aria-hidden="true">✎</span> {t('Edit check-in')}
            </Link>
          )}
        </section>
      ) : (
        inBrowser ? (
          <CheckInWizard key={wizard.mode.kind === 'edit' ? wizard.mode.date : 'new'} {...wizard} onSaved={setStreak} />
        ) : (
          <section className="client-card h-96 animate-pulse p-5" aria-label={t('Loading the check-in')} />
        )
      )}

      <BottomSheet open={streak !== null} onClose={close} eyebrow={t('Check-in sent')} title={wizard.mode.kind === 'edit' ? t('Changes saved') : t('Nice work!')}>
        <div className="space-y-4 text-center">
          <span aria-hidden="true" className="client-tile-amber mx-auto flex h-16 w-16 items-center justify-center rounded-3xl">
            <Icon name="flame" size={32} />
          </span>
          <p className="text-lg text-[var(--ink-2)]">
            {t('Your coach will see it in their review.')}
            <br />
            {t('Check-in streak:')} <strong className="text-[var(--ink)]">{t(weeksText(streak ?? 0))}</strong>
          </p>
          <button type="button" onClick={close} className={`bg-primary flex min-h-12 w-full items-center justify-center rounded-full font-bold text-white ${focus}`}>
            {t('Done')}
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
