import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// Shows a form's general error or confirmation. Field errors are shown next to their fields.
export function FormMessages({ state }: { state: FormState }) {
  const t = useT();
  if (!state) return null;
  return (
    <>
      {state.error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {t(state.error)}
        </p>
      ) : null}
      {state.message ? (
        <p role="status" className="rounded-md bg-primary-soft px-3 py-2 text-sm text-primary">
          {t(state.message)}
        </p>
      ) : null}
    </>
  );
}
