import Link from 'next/link';
import { linkClass } from '@/components/styles';
import { type BuilderRow } from '@/lib/forms';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { CheckInBuilder } from './check-in-builder';
import { getT } from '@/lib/language/server';

type QuestionRow = {
  type: string;
  label: string;
  required: boolean;
  options: string[] | null;
  unit: string | null;
  min_value: number | string | null;
  max_value: number | string | null;
  config: Record<string, unknown> | null;
};

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// The builder offers the newer types. A check-in built earlier can still hold an older one, which maps to its newer
// equivalent (rating to scale, short and long text to text), so the form can be published again.
function builderTypeOf(type: string): string {
  if (type === 'rating') return 'scale';
  if (type === 'short_text' || type === 'long_text') return 'text';
  return type;
}

// The rows of the current weekly check-in, as the builder holds them.
function rowOf(question: QuestionRow): BuilderRow {
  const config = question.config ?? {};
  return {
    label: question.label,
    type: builderTypeOf(question.type),
    required: question.required,
    min: question.min_value === null ? '' : String(question.min_value),
    max: question.max_value === null ? '' : String(question.max_value),
    unit: question.unit ?? '',
    options: (question.options ?? []).join(', '),
    labelA: text(config.firstLabel),
    labelB: text(config.secondLabel),
    prompt: text(config.notePrompt),
    multiline: config.multiline === true || question.type === 'long_text',
    stars: typeof config.stars === 'number' ? String(config.stars) : '',
    photoCount: typeof config.count === 'number' ? String(config.count) : '',
    captions: text(config.captions) || 'off',
  };
}

// The weekly check-in: its current version, and a three-step builder to publish the next one.
export default async function CheckInFormPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const { error: defaultsError } = await supabase.rpc('ensure_my_default_forms');
  if (defaultsError) throw defaultsError;

  const { data: form, error: formError } = await supabase
    .from('forms')
    .select('id, version')
    .eq('system_key', 'weekly_check_in')
    .maybeSingle();
  if (formError) throw formError;
  if (!form) throw new Error('The weekly check-in is missing.');

  const [questionsResult, assignedResult] = await Promise.all([
    supabase
      .from('form_questions')
      .select('type, label, required, options, unit, min_value, max_value, config')
      .eq('form_id', form.id)
      .order('position'),
    supabase.from('form_assignments').select('id', { count: 'exact', head: true }).eq('form_id', form.id).is('ended_at', null),
  ]);
  if (questionsResult.error) throw questionsResult.error;
  if (assignedResult.error) throw assignedResult.error;

  const rows = ((questionsResult.data ?? []) as QuestionRow[]).map(rowOf);

  return (
    <section className="space-y-6" aria-labelledby="check-in-form-title">
      <header className="space-y-1">
        <h1 id="check-in-form-title" className="text-2xl font-semibold">
          {t('Weekly check-in')}
        </h1>
        <p className="text-sm text-neutral-700">
          {t('The questions every client answers each week. ')}
          <Link href="/coach/forms" className={linkClass}>
            {t('All forms')}
          </Link>
        </p>
      </header>
      <CheckInBuilder initial={rows} version={form.version as number} clientCount={assignedResult.count ?? 0} />
    </section>
  );
}
