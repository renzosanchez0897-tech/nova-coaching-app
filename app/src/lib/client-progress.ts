import { convertWeight } from '@/lib/checkin';
import type { createClient } from '@/lib/supabase/server';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

// One week of the client's check-ins: the weight in kg, the energy score, and the photos and videos sent that week.
export type ProgressMedia = { path: string; slot: string; kind: 'photo' | 'video' };
export type WeekPoint = { date: string; weightKg: number | null; energy: number | null; media: ProgressMedia[] };

const VIDEO_FILE = /\.(mp4|mov|webm)$/i;

// The client's weekly check-ins, oldest first. Answers come from every version of the weekly check-in (through the
// database function, since the client can no longer read an old version's form), and the check-ins made before the forms
// (the older table) fill any week that has no answer from the form.
export async function loadMyProgress(supabase: ClientSupabase): Promise<WeekPoint[]> {
  const [answersResult, legacyResult] = await Promise.all([
    supabase.rpc('my_weekly_progress'),
    supabase.from('check_ins').select('week_start, weight, weight_unit, energy'),
  ]);
  if (answersResult.error) throw answersResult.error;
  if (legacyResult.error) throw legacyResult.error;

  const weeks = new Map<string, WeekPoint>();
  const weekOn = (date: string): WeekPoint => {
    const existing = weeks.get(date);
    if (existing) return existing;
    const created: WeekPoint = { date, weightKg: null, energy: null, media: [] };
    weeks.set(date, created);
    return created;
  };

  const answers = (answersResult.data ?? []) as {
    for_date: string;
    question_label: string;
    value_number: number | string | null;
    value_json: unknown;
  }[];
  for (const answer of answers) {
    const week = weekOn(answer.for_date);
    const label = answer.question_label.toLowerCase();
    if (answer.value_number !== null) {
      const number = Number(answer.value_number);
      if (week.weightKg === null && label.includes('weight')) {
        week.weightKg = convertWeight(number, /\blb\b|\(lbs?\)/.test(label) ? 'lb' : 'kg', 'kg');
      } else if (week.energy === null && label.includes('energy')) {
        week.energy = number;
      }
    }
    if (Array.isArray(answer.value_json)) {
      for (const item of answer.value_json) {
        if (typeof item === 'object' && item !== null && typeof (item as { path?: unknown }).path === 'string') {
          const upload = item as { path: string; slot?: unknown };
          week.media.push({
            path: upload.path,
            slot: typeof upload.slot === 'string' ? upload.slot : '',
            kind: VIDEO_FILE.test(upload.path) ? 'video' : 'photo',
          });
        }
      }
    }
  }

  const legacy = (legacyResult.data ?? []) as { week_start: string; weight: number | string; weight_unit: 'kg' | 'lb'; energy: number }[];
  for (const row of legacy) {
    const week = weekOn(row.week_start);
    if (week.weightKg === null) week.weightKg = convertWeight(Number(row.weight), row.weight_unit, 'kg');
    if (week.energy === null) week.energy = Number(row.energy);
  }

  return [...weeks.values()]
    .filter((week) => week.weightKg !== null || week.energy !== null || week.media.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}
