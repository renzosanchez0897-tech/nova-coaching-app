import Link from 'next/link';
import { buttonClass, cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { AssignDialog } from '@/components/workout-template/assign-dialog';
import { TemplateCard, type TemplateSummary } from '@/components/workout-template/template-card';
import { PageHeader } from '@/components/ui/page-header';
import { localIsoDate } from '@/lib/dates';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadRoster } from '@/lib/workout-template-data';
import { getT } from '@/lib/language/server';

type TemplateKind = {
  key: string;
  // The tables counted for the card. Imported plans live in two.
  tables: string[];
  title: string;
  body: string;
  open: { href: string; label: string } | null;
  // The page that makes the kind. Each kind's New button opens its own page.
  create: { href: string; label: string } | null;
};

// The other things a coach builds once and reuses. Each card counts the rows the coach can see and has its own New button,
// so a coach never has to guess what a New button makes.
const KINDS: TemplateKind[] = [
  {
    key: 'forms',
    tables: ['forms'],
    title: 'Forms',
    body: 'Custom check-in forms with their questions.',
    open: { href: '/coach/forms', label: 'Open forms' },
    create: { href: '/coach/forms/new', label: '+ New form' },
  },
  {
    key: 'meal-plans',
    tables: ['meal_plan_templates'],
    title: 'Meal plans',
    body: 'Meal plans you build once and assign to clients. Build from foods in your Food Database, or set daily macros per meal.',
    open: { href: '/coach/templates/meal-plans', label: 'Open meal plans' },
    create: { href: '/coach/templates/meal-plans/new', label: '+ New meal plan' },
  },
  {
    key: 'supplements',
    tables: ['supplements'],
    title: 'Supplements',
    body: 'Supplements you can give a client, with how to take them.',
    open: { href: '/coach/supplements', label: 'Open supplements' },
    create: { href: '/coach/supplements#add-supplement', label: '+ New supplement' },
  },
  {
    key: 'imported',
    tables: ['programs', 'meal_plans'],
    title: 'Imported plans',
    body: 'Training programs and meal plans that came in with your client files. Use one from the client’s Training or Nutrition tab.',
    open: null,
    create: null,
  },
];

// Workout programs (several days each) and the other kinds of template. Every kind has its own New button.
export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const t = await getT();
  await requireCoach();
  const { saved } = await searchParams;
  const today = localIsoDate();
  const supabase = await createClient();

  const [templatesResult, daysResult, roster, counts] = await Promise.all([
    supabase.from('workout_templates').select('id, name, updated_at').order('updated_at', { ascending: false }),
    supabase.from('template_days').select('id, template_id, position, name, kind').order('position'),
    loadRoster(supabase),
    Promise.all(
      KINDS.map(async (kind) => {
        const perTable = await Promise.all(
          kind.tables.map(async (table) => {
            const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true });
            if (error) throw error;
            return count ?? 0;
          }),
        );
        return perTable.reduce((sum, value) => sum + value, 0);
      }),
    ),
  ]);
  if (templatesResult.error) throw templatesResult.error;
  if (daysResult.error) throw daysResult.error;

  const days = (daysResult.data ?? []) as { id: string; template_id: string; position: number; name: string; kind: 'workout' | 'rest' }[];
  const templates: TemplateSummary[] = ((templatesResult.data ?? []) as { id: string; name: string; updated_at: string }[]).map((row) => {
    const own = days.filter((day) => day.template_id === row.id);
    return {
      id: row.id,
      name: row.name,
      updatedAt: row.updated_at,
      dayCount: own.length,
      days: own.filter((day) => day.kind === 'workout').map((day) => ({ position: day.position, name: day.name })),
    };
  });
  const savedTemplate = saved ? templates.find((template) => template.id === saved) : undefined;

  return (
    <div className="space-y-8">
      <PageHeader title={t('Templates')} description={t('What you build once and reuse with clients. Each kind has its own New button.')} />

      {savedTemplate ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary bg-primary-soft p-4">
          <p className="font-medium text-neutral-900">{t('Workout program saved.')}</p>
          <AssignDialog
            templateId={savedTemplate.id}
            templateName={savedTemplate.name}
            days={savedTemplate.days}
            roster={roster}
            today={today}
            instance="saved"
          />
        </div>
      ) : null}

      <section className="space-y-3" aria-labelledby="programs-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="programs-title" className={sectionTitleClass}>
            {t('Workout programs')}
          </h2>
        </div>
        <p className="text-sm text-neutral-700">{t('Several days each, with their own exercises. Assign a program to a client on a weekday.')}</p>
        {templates.length === 0 ? (
          <p className="text-neutral-700">{t('No workout programs yet. Build one with its days and exercises, then assign it to a client.')}</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {templates.map((template) => (
              <TemplateCard
                key={template.id}
                template={template}
                roster={roster}
                today={today}
                highlighted={template.id === saved}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="other-title">
        <h2 id="other-title" className={sectionTitleClass}>
          {t('Other templates')}
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {KINDS.map((kind, index) => (
            <li key={kind.key} id={`kind-${kind.key}`} className={`${cardClass} flex flex-col gap-3`}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-base font-semibold text-neutral-900">{t(kind.title)}</h3>
                <p className="text-sm text-neutral-700">{t('{0} saved', counts[index])}</p>
              </div>
              <p className="text-sm text-neutral-700">{t(kind.body)}</p>
              <div className="mt-auto flex flex-wrap items-center gap-3">
                {kind.create ? (
                  <Link href={kind.create.href} className={buttonClass}>
                    {t(kind.create.label)}
                  </Link>
                ) : null}
                {kind.open ? (
                  <Link href={kind.open.href} className={linkClass}>
                    {t(kind.open.label)}
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
