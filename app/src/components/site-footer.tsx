import { useT } from '#language';
// Shown on every page, from the root layout.
export function SiteFooter() {
  const t = useT();
  return (
    <footer className="border-t border-neutral-200 px-4 py-4 text-center text-sm text-neutral-700">
      {t('Educational wellness tool, not medical advice.')}
    </footer>
  );
}
