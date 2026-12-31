import { useT } from '#language';
// The "Keep me connected" tick box. Unticked, the sign-in ends when the browser closes.
export function KeepConnectedBox() {
  const t = useT();
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm text-neutral-800">
      <input type="checkbox" name="keep" className="h-5 w-5 accent-primary" />
      {t('Keep me connected')}
    </label>
  );
}
