import { PlaceholderPage } from '@/components/placeholder-page';
import { useT } from '#language';

export default function Page() {
  const t = useT();
  return <PlaceholderPage title={t('Connected AI')} phase={14} description={t('Connect Claude and other AI apps to this account, with limits you set.')} />;
}
