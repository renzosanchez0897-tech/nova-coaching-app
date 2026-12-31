import Link from 'next/link';
import { LanguageRow } from '@/components/language-row';
import { Card } from '@/components/ui/card';
import { linkClass } from '@/components/styles';
import { PageHeader } from '@/components/ui/page-header';
import { requireCoach } from '@/lib/session';
import { getT } from '@/lib/language/server';

// The settings hub. Each card leads to a page that owns one setting.
export default async function SettingsPage() {
  const t = await getT();
  const viewer = await requireCoach();
  const items = [
    { href: '/coach/readiness', title: t('Ready for clients'), body: t('The checklist before clients get access: check-in form, intake choice, welcome message and app name.') },
    { href: '/coach/settings/phases', title: t('Program phases'), body: t('Rename, describe and colour the phases a client moves through.') },
    { href: '/coach/clients/intakes', title: t('Intake forms'), body: t('Choose which intake question fills in a client’s goal or timezone.') },
    { href: '/coach/team', title: t('Team'), body: t('Coaches on this account and the invites waiting to be used.') },
    ...(viewer.isOwner
      ? [{ href: '/coach/import', title: t('Import'), body: t('Bring in clients and history from one zip file. Owner only.') }]
      : []),
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={t('Settings')} description={t('Each setting lives on its own page. Pick one to change it.')} />
      <Card>
        <LanguageRow />
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((item) => (
          <Card key={item.href}>
            <div className="space-y-2">
              <h2 className="text-base font-semibold text-ink">
                <Link href={item.href} className={linkClass}>
                  {t(item.title)}
                </Link>
              </h2>
              <p className="text-sm text-muted">{t(item.body)}</p>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
