import { redirect } from 'next/navigation';
import { safeNextPath } from '@/lib/input';

// Coach sign-up is by invite only: the account owner adds a coach by email. Clients join with their code on the sign-in
// page, under Sign in as Client. Old links to this page land there.
export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const params = await searchParams;
  const next = safeNextPath(params.next, '/');
  redirect(next === '/' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(next)}`);
}
