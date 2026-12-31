import { redirect } from 'next/navigation';

// The client's own food diary is off. The coach's diet plan is the one place food is shown, so an old link goes there.
export default async function FoodDiaryRetiredPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date } = await searchParams;
  redirect(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `/app/diet?date=${date}` : '/app/diet');
}
