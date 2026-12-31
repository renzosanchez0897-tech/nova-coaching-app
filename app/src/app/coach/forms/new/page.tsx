import { requireCoach } from '@/lib/session';
import { FormBuilder } from './form-builder';
import { getT } from '@/lib/language/server';

export default async function NewFormPage() {
  const t = await getT();
  await requireCoach();
  return (
    <>
      <h1 className="text-2xl font-semibold">{t('New form')}</h1>
      <FormBuilder />
    </>
  );
}
