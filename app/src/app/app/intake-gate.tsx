import { signOut } from '@/app/_actions/auth';
import { SubmitFormForm } from '@/app/app/forms/[id]/submit-form';
import { cardClass, linkClass } from '@/components/styles';
import type { IntakeForm } from '@/lib/client-intake';
import { useT } from '#language';

// The first screen after sign-in, until the welcome questions are sent. The rest of the app is not shown before that.
export function IntakeGate({ form }: { form: IntakeForm }) {
  const t = useT();
  // The database accepts a day up to its own current date, which is the UTC date, so the server's date is always valid.
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-10">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('Welcome! Let’s get started.')}</h1>
        <p className="text-neutral-800">{t.maybe(form.description) ?? t('Answer these once, so your coach can plan your training.')}</p>
      </header>
      <div className={cardClass}>
        <SubmitFormForm formId={form.id} forDate={today} questions={form.questions} initial={{}} stepped />
      </div>
      <form action={signOut}>
        <button type="submit" className={`${linkClass} text-sm`}>
          {t('Sign out')}
        </button>
      </form>
      {/* The site footer is hidden inside the client app, so the page carries the line itself. */}
      <p className="text-center text-xs text-[var(--ink-3)]">{t('Educational wellness tool, not medical advice.')}</p>
    </main>
  );
}
