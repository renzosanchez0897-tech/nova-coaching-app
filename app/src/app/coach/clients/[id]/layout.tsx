import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { MessageClientButton } from '@/components/chat/message-client-button';
import { ClientViewButton } from '@/components/client-view/client-view-button';
import { ClientTabs } from '@/components/clients/client-tabs';
import { ExportLinks } from '@/components/clients/export-links';
import { PageHeader } from '@/components/ui/page-header';
import { clientPhaseLabel, clientStatusLabel } from '@/lib/import/labels';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

// The frame of one client's profile: the header and the tab bar. Each tab is its own page underneath.
export default async function ClientLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.from('clients').select('id, name, contact_email, status, phase, user_id').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) notFound();
  const client = data as { id: string; name: string; contact_email: string | null; status: string; phase: string | null; user_id: string | null };

  const details = [t(clientStatusLabel(client.status)), t.maybe(clientPhaseLabel(client.phase)), client.contact_email].filter(Boolean).join(' · ');

  return (
    <div className="space-y-6">
      <PageHeader
        title={client.name}
        description={details}
        back={{ href: '/coach', label: t('Dashboard') }}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Suspense fallback={null}>
              <MessageClientButton clientId={id} />
            </Suspense>
            <ClientViewButton clientId={id} clientName={client.name} joined={client.user_id !== null} />
            <ExportLinks clientId={id} />
          </div>
        }
      />
      <ClientTabs clientId={id} />
      {children}
    </div>
  );
}
