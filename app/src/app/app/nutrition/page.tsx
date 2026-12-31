import { redirect } from 'next/navigation';

// The food diary replaced the Nutrition page. Old links land on the diary, for the same day.
export default async function NutritionRedirect({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date } = await searchParams;
  redirect(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `/app/diet?date=${date}` : '/app/diet');
}
