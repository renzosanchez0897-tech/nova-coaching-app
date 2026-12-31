'use client';

import Link from 'next/link';
import { useState } from 'react';
import { hoursText, MEASUREMENT_KEYS, MEASUREMENT_LABELS, SCALE_KEYS, SCALE_LABELS, type CheckInValues, type Units } from '@/lib/check-in-wizard';
import { Icon } from '../icons';
import { PhotoThumb } from './photo-thumb';
import { useT } from '#language';
import { eachPart } from '@/lib/language/translate';

export type PastItem = { id: string; label: string; reviewed: boolean; summary: string; values: CheckInValues; editHref: string | null };

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]';

// PREVIOUS CHECK-INS: one row each, opened one at a time to show every answer and photo.
export function PastCheckIns({ items, units }: { items: PastItem[]; units: Units }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="space-y-3" aria-labelledby="past-check-ins-title">
      <h2 id="past-check-ins-title" className="client-label px-1">
        {t('Previous check-ins')}
      </h2>
      {items.length === 0 ? (
        <p className="client-card p-5 text-[var(--ink-3)]">{t('Your check-ins will show here once you send one.')}</p>
      ) : (
        <ul className="client-card divide-y divide-[var(--card-line)] overflow-hidden">
          {items.map((item) => {
            const expanded = open === item.id;
            const panel = `check-in-${item.id}`;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setOpen(expanded ? null : item.id)}
                  aria-expanded={expanded}
                  aria-controls={panel}
                  className={`flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left ${focus}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--ink)]">{t(item.label)}</span>
                      {item.reviewed ? (
                        <span className="rounded-full bg-[color-mix(in_srgb,var(--good)_16%,transparent)] px-2 py-0.5 text-xs font-semibold text-[var(--good)]">
                          {t('Reviewed')}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block text-sm text-[var(--ink-3)]">{eachPart(t, item.summary)}</span>
                  </span>
                  <Icon name="chevronDown" size={18} className={`shrink-0 text-[var(--ink-3)] transition-transform ${expanded ? 'rotate-180' : ''}`} />
                </button>
                {expanded ? (
                  <div id={panel} className="space-y-4 px-4 pb-4">
                    <Answers values={item.values} units={units} />
                    {item.values.photos.length > 0 ? (
                      <ul className="grid grid-cols-4 gap-2" aria-label={t('Progress photos')}>
                        {item.values.photos.map((photo) => (
                          <li key={photo.path} className="aspect-[3/4] overflow-hidden rounded-xl border border-[var(--card-line)]">
                            <PhotoThumb path={photo.path} alt={t('{0} photo, {1}', photo.slot || t('Progress'), t(item.label))} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {item.editHref ? (
                      <Link href={item.editHref} className={`inline-flex min-h-11 items-center gap-2 font-semibold text-[var(--brand-text)] ${focus}`}>
                        <span aria-hidden="true">✎</span> {t('Edit check-in')}
                      </Link>
                    ) : item.reviewed ? (
                      <p className="text-sm text-[var(--ink-3)]">{t('Reviewed by your coach, so it can no longer be changed.')}</p>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Answers({ values, units }: { values: CheckInValues; units: Units }) {
  const t = useT();
  const rows: [string, string][] = [];
  if (values.weight !== '') rows.push(['Weight', `${values.weight} ${units.weight}`]);
  for (const key of SCALE_KEYS) rows.push([SCALE_LABELS[key], `${values.scales[key]}/10`]);
  rows.push(['Sleep hours', hoursText(values.sleepHours)]);
  rows.push(['Symptoms', values.symptoms.length === 0 ? 'None this week' : values.symptoms.join(', ')]);
  if (values.workout !== '') rows.push(['Workout completed', values.workout]);
  if (values.mealPlan !== '') rows.push(['Meal plan followed', values.mealPlan]);
  for (const key of MEASUREMENT_KEYS) {
    if (values.measurements[key] !== '') rows.push([MEASUREMENT_LABELS[key], `${values.measurements[key]} ${units.body}`]);
  }
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-[var(--ink-3)]">{label}</dt>
            <dd className="text-right font-semibold text-[var(--ink)]">{value}</dd>
          </div>
        ))}
      </dl>
      {values.notes !== '' ? (
        <div>
          <p className="text-sm text-[var(--ink-3)]">{t('Notes')}</p>
          <p className="whitespace-pre-line text-[var(--ink-2)]">{values.notes}</p>
        </div>
      ) : null}
    </div>
  );
}
