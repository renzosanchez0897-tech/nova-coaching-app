import type { ReactNode } from 'react';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { chartPoints, type WeightEntry } from '@/lib/body-metrics';
import type { WeightUnit } from '@/lib/constants';
import {
  answerText,
  dateOfBirthLabel,
  dayTypeLabel,
  EMPTY_STATES,
  mealItemLine,
  mealPlanTargetLine,
  programExerciseLine,
  setLine,
  type AnswerRow,
  type MealPlanHistory,
  type ProgramHistory,
  type SubmissionRow,
  type WorkoutDay,
} from '@/lib/imported-history';
import { SECTION_UNAVAILABLE } from '@/lib/section-read';
import { CheckInPhotos } from './check-in-photos';
import { UseImportedPlanForm } from './use-imported-plan-form';
import { useT } from '#language';

// Read-only sections for history that came in through an import. The one control is "Use as current plan" on a program
// or a meal plan, for the account owner. It copies the history into the client's workouts or plan; the history is unchanged.
// Every section carries the wellness line, as the rest of the coach page does for its health content.
// A section whose data is null could not be read. It shows a notice and the rest of the page still renders.

const WELLNESS_LINE = 'Educational wellness tool, not medical advice.';

const CHART = { width: 320, height: 160, padding: 16 };

type Profile = {
  birth_date: string | null;
  needs_dob: boolean;
  start_date: string | null;
  package: string | null;
  goal: string | null;
  unit_pref: WeightUnit;
  timezone: string | null;
};

export type ImportedSectionsProps = {
  profile: Profile | null;
  weight: { unit: WeightUnit; series: WeightEntry[] } | null;
  checkIns: SubmissionRow[] | null;
  intakes: SubmissionRow[] | null;
  answers: Map<string, AnswerRow[]>;
  programs: ProgramHistory[] | null;
  mealPlans: MealPlanHistory[] | null;
  workouts: WorkoutDay[] | null;
  clientId: string;
  canUsePlans: boolean;
  // Media ids by check-in. Null when the photos could not be read; the upload form still shows for the owner.
  checkInPhotos: Map<string, string[]> | null;
  canUploadPhotos: boolean;
  // The sections to show, for the profile tabs. Every section when none is given.
  only?: ImportedKey[];
};

export type ImportedKey = 'profile' | 'weight' | 'checkIns' | 'intake' | 'programs' | 'mealPlans' | 'workouts';

function Gate({ when, children }: { when: boolean; children: ReactNode }) {
  return when ? <>{children}</> : null;
}

function ImportedSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const t = useT();
  return (
    <section className="space-y-3" aria-labelledby={id}>
      <h2 id={id} className={sectionTitleClass}>
        {title}
      </h2>
      <p className="text-sm text-neutral-700">{t('Read only. Imported from earlier records.')}</p>
      <p className="text-sm text-neutral-700">{t(WELLNESS_LINE)}</p>
      {children}
    </section>
  );
}

function Unavailable() {
  const t = useT();
  return <p className="text-neutral-700">{t(SECTION_UNAVAILABLE)}</p>;
}

function ProfileDetail({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div>
      <dt className="text-sm text-neutral-700">{label}</dt>
      <dd className="font-medium text-neutral-900">{t(value)}</dd>
    </div>
  );
}

function WeightChart({ series, unit }: { series: WeightEntry[]; unit: WeightUnit }) {
  const t = useT();
  const points = chartPoints(series, CHART.width, CHART.height, CHART.padding);
  const first = series[0];
  const last = series[series.length - 1];
  return (
    <figure className={`${cardClass} space-y-2`}>
      <svg
        viewBox={`0 0 ${CHART.width} ${CHART.height}`}
        role="img"
        aria-label={t('Weight over time in {0}, from {1} to {2}', unit, first.measuredOn, last.measuredOn)}
        className="h-auto w-full text-primary"
      >
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          points={points.map((point) => `${point.x},${point.y}`).join(' ')}
        />
        {points.map((point, index) => (
          <circle key={series[index].measuredOn} cx={point.x} cy={point.y} r={3} fill="currentColor" />
        ))}
      </svg>
      <figcaption className="text-sm text-neutral-700">
        {t('{0} measurement{1}, from {2} to {3}. Latest {4} {5}.', series.length, series.length === 1 ? '' : 's', first.measuredOn, last.measuredOn, last.value, unit)}
      </figcaption>
    </figure>
  );
}

function SubmissionList({
  submissions,
  answers,
  emptyText,
  photos,
}: {
  submissions: SubmissionRow[] | null;
  answers: Map<string, AnswerRow[]>;
  emptyText: string;
  // Only check-ins take photos. Omit this for intakes.
  photos?: { photoIdsFor: Map<string, string[]> | null; canUpload: boolean };
}) {
  const t = useT();
  if (submissions === null) return <Unavailable />;
  if (submissions.length === 0) return <p className="text-neutral-700">{t(emptyText)}</p>;
  return (
    <ol className="space-y-3">
      {submissions.map((submission) => {
        const rows = answers.get(submission.id) ?? [];
        return (
          <li key={submission.id}>
            <details className={cardClass}>
              <summary className="cursor-pointer font-medium text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                {t(submission.form_title)} · <time dateTime={submission.submitted_on}>{submission.submitted_on}</time>
                {submission.timeline_visible ? '' : ` ${t('· hidden from the client timeline')}`}
              </summary>
              {rows.length === 0 ? (
                <p className="mt-3 text-sm text-neutral-700">{t('No answers were imported for this one.')}</p>
              ) : (
                <dl className="mt-3 space-y-3">
                  {rows.map((row) => (
                    <div key={row.position}>
                      <dt className="text-sm font-medium text-neutral-900">{row.question_text}</dt>
                      <dd className="whitespace-pre-wrap text-sm text-neutral-800">{t(answerText(row))}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {photos ? (
                <CheckInPhotos
                  submissionId={submission.id}
                  checkInDate={submission.submitted_on}
                  photoIds={photos.photoIdsFor === null ? null : (photos.photoIdsFor.get(submission.id) ?? [])}
                  canUpload={photos.canUpload}
                />
              ) : null}
            </details>
          </li>
        );
      })}
    </ol>
  );
}

export function ImportedSections({
  profile,
  weight,
  checkIns,
  intakes,
  answers,
  programs,
  mealPlans,
  workouts,
  clientId,
  canUsePlans,
  checkInPhotos,
  canUploadPhotos,
  only,
}: ImportedSectionsProps) {
  const t = useT();
  const shown = (key: ImportedKey) => only === undefined || only.includes(key);
  return (
    <>
      <Gate when={shown('profile')}>
        <ImportedSection id="imported-profile-title" title={t('Imported profile')}>
          {profile === null ? (
            <Unavailable />
          ) : (
            <div className={cardClass}>
              <dl className="grid gap-4 sm:grid-cols-2">
                <ProfileDetail label={t('Date of birth')} value={dateOfBirthLabel(profile)} />
                <ProfileDetail label={t('Start date')} value={profile.start_date ?? 'Not recorded'} />
                <ProfileDetail label={t('Package')} value={profile.package ?? 'Not recorded'} />
                <ProfileDetail label={t('Goal')} value={profile.goal ?? 'Not recorded'} />
                <ProfileDetail label={t('Unit')} value={profile.unit_pref} />
                <ProfileDetail label={t('Timezone')} value={profile.timezone ?? 'Not recorded'} />
              </dl>
            </div>
          )}
        </ImportedSection>
      </Gate>

      <Gate when={shown('weight')}>
        <ImportedSection id="imported-weight-title" title={t('Imported weight')}>
          {weight === null ? (
            <Unavailable />
          ) : weight.series.length === 0 ? (
            <p className="text-neutral-700">{t(EMPTY_STATES.weight)}</p>
          ) : (
            <>
              <WeightChart series={weight.series} unit={weight.unit} />
              <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
                <table className="w-full min-w-[16rem] text-left text-sm">
                  <caption className="sr-only">{t('Weight measurements, newest first')}</caption>
                  <thead className="bg-neutral-50">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">{t('Measured on')}</th>
                      <th scope="col" className="px-3 py-2 font-medium">{t('Weight')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...weight.series].reverse().map((entry) => (
                      <tr key={entry.measuredOn} className="border-t border-neutral-200">
                        <td className="px-3 py-2">{entry.measuredOn}</td>
                        <td className="px-3 py-2">{`${entry.value} ${weight.unit}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </ImportedSection>
      </Gate>

      <Gate when={shown('checkIns')}>
        <ImportedSection id="imported-checkins-title" title={t('Imported check-ins')}>
          <SubmissionList
            submissions={checkIns}
            answers={answers}
            emptyText={EMPTY_STATES.checkIns}
            photos={{ photoIdsFor: checkInPhotos, canUpload: canUploadPhotos }}
          />
        </ImportedSection>
      </Gate>

      <Gate when={shown('intake')}>
        <ImportedSection id="imported-intake-title" title={t('Imported intake')}>
          <SubmissionList submissions={intakes} answers={answers} emptyText={EMPTY_STATES.intake} />
        </ImportedSection>
      </Gate>

      <Gate when={shown('programs')}>
        <ImportedSection id="imported-programs-title" title={t('Imported programs')}>
          {programs === null ? (
            <Unavailable />
          ) : programs.length === 0 ? (
            <p className="text-neutral-700">{t(EMPTY_STATES.programs)}</p>
          ) : (
            programs.map((program) => (
              <article key={program.id} className={`${cardClass} space-y-4`}>
                <div>
                  <h3 className="font-semibold text-neutral-900">{program.name}</h3>
                  <p className="text-sm text-neutral-700">
                    {t('From {0}{1}', program.starts_on, program.ends_on ? t(' to {0}', program.ends_on) : t(', open-ended'))}
                  </p>
                  {program.description ? <p className="pt-1 text-sm text-neutral-800">{program.description}</p> : null}
                </div>
                {program.weeks.length === 0 ? (
                  <p className="text-sm text-neutral-700">{t('No weeks imported for this program.')}</p>
                ) : (
                  program.weeks.map((week) => (
                    <div key={week.id} className="space-y-2">
                      <h4 className="font-medium text-neutral-900">{t('Week {0}', week.week_number)}</h4>
                      {week.days.map((day) => (
                        <div key={day.id} className="space-y-1 border-l-2 border-neutral-200 pl-3">
                          <p className="text-sm font-medium text-neutral-900">
                            {t('Day {0}{1}', day.day_number, day.title ? ` · ${t(day.title)}` : '')}
                          </p>
                          {day.notes ? <p className="text-sm text-neutral-800">{day.notes}</p> : null}
                          <ul className="text-sm text-neutral-800">
                            {day.exercises.map((exercise) => (
                              <li key={exercise.position}>
                                {programExerciseLine(exercise)}
                                {exercise.notes ? ` · ${exercise.notes}` : ''}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  ))
                )}
                {canUsePlans ? (
                  <UseImportedPlanForm clientId={clientId} kind="program" sourceId={program.id} sourceName={program.name} />
                ) : null}
              </article>
            ))
          )}
        </ImportedSection>
      </Gate>

      <Gate when={shown('mealPlans')}>
        <ImportedSection id="imported-meal-plans-title" title={t('Imported meal plans')}>
          {mealPlans === null ? (
            <Unavailable />
          ) : mealPlans.length === 0 ? (
            <p className="text-neutral-700">{t(EMPTY_STATES.mealPlans)}</p>
          ) : (
            mealPlans.map((plan) => (
              <article key={plan.id} className={`${cardClass} space-y-3`}>
                <div>
                  <h3 className="font-semibold text-neutral-900">{plan.name}</h3>
                  <p className="text-sm text-neutral-700">
                    {t('From {0}{1} · {2}', plan.starts_on, plan.ends_on ? t(' to {0}', plan.ends_on) : '', t(dayTypeLabel(plan.day_type)))}
                  </p>
                  <p className="text-sm text-neutral-800">{mealPlanTargetLine(plan.target)}</p>
                  {plan.notes ? <p className="pt-1 text-sm text-neutral-800">{plan.notes}</p> : null}
                </div>
                {plan.meals.map((meal) => (
                  <div key={meal.id}>
                    <p className="font-medium text-neutral-900">{meal.name}</p>
                    {meal.notes ? <p className="text-sm text-neutral-700">{meal.notes}</p> : null}
                    <ul className="text-sm text-neutral-800">
                      {meal.items.map((item, index) => (
                        <li key={index}>{mealItemLine(item)}</li>
                      ))}
                    </ul>
                  </div>
                ))}
                {canUsePlans ? (
                  <UseImportedPlanForm clientId={clientId} kind="meal_plan" sourceId={plan.id} sourceName={plan.name} />
                ) : null}
              </article>
            ))
          )}
        </ImportedSection>
      </Gate>

      <Gate when={shown('workouts')}>
        <ImportedSection id="imported-workouts-title" title={t('Imported workout history')}>
          {workouts === null ? (
            <Unavailable />
          ) : workouts.length === 0 ? (
            <p className="text-neutral-700">{t(EMPTY_STATES.workouts)}</p>
          ) : (
            workouts.map((day) => (
              <article key={day.date} className={`${cardClass} space-y-2`}>
                <h3 className="font-semibold text-neutral-900">
                  <time dateTime={day.date}>{day.date}</time>
                </h3>
                {day.exercises.map((exercise) => (
                  <div key={exercise.name}>
                    <p className="text-sm font-medium text-neutral-900">{exercise.name}</p>
                    <ul className="text-sm text-neutral-800">
                      {exercise.sets.map((set) => (
                        <li key={set.setNumber}>{setLine(set)}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </article>
            ))
          )}
        </ImportedSection>
      </Gate>
    </>
  );
}
