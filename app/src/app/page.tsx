import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/session';

// Sends each person to their part of the app.
export default async function Home() {
  const viewer = await getViewer();
  if (!viewer) redirect('/sign-in');
  if (viewer.role === 'coach') redirect('/coach');
  if (viewer.role === 'client') redirect('/app/home');

  // Signed in with no coaching account. Coaching accounts are not created from the app: coaches join by invite and
  // clients by join code. The login is signed out (a server page cannot clear cookies), and the sign-in page says why.
  redirect('/auth/no-account');
}
