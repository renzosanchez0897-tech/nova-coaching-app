import { redirect } from 'next/navigation';

// The roster moved to the dashboard. This keeps old links working: the address keeps its filters and moves to /coach.
export default async function OldClientsListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) query.set(key, first);
  }
  const text = query.toString();
  redirect(text === '' ? '/coach' : `/coach?${text}`);
}
