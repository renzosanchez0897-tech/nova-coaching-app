import { useT } from '#language';
export default function Loading() {
  const t = useT();
  return (
    <p role="status" className="p-6 text-neutral-700">
      {t('Loading...')}
    </p>
  );
}
