import type { SubmissionLines } from './coach-form-reads';
import { dailyLogLines, type DailyLogRow } from './daily-habits';
import { isWeightUnit } from './constants';
import type { createClient } from './supabase/server';

type CoachSupabase = Awaited<ReturnType<typeof createClient>>;

// The client's fixed daily log rows, from fromDate on, as the coach's list entries. A client who has no daily habits form
// assigned saves into this table, so the coach reads it here. Row-level security limits the rows to the coach's account.
export async function loadFixedDailyLogEntries(
  supabase: CoachSupabase,
  clientId: string,
  fromDate: string,
  limit: number,
): Promise<SubmissionLines[]> {
  const [prefsResult, logsResult] = await Promise.all([
    supabase.from('client_preferences').select('weight_unit').eq('client_id', clientId).maybeSingle(),
    supabase
      .from('daily_logs')
      .select('id, log_date, weight_kg, sleep_hours, energy, mood, notes, updated_at')
      .eq('client_id', clientId)
      .gte('log_date', fromDate)
      .order('log_date', { ascending: false })
      .limit(limit),
  ]);
  if (prefsResult.error) throw prefsResult.error;
  if (logsResult.error) throw logsResult.error;

  const unit = prefsResult.data && isWeightUnit(prefsResult.data.weight_unit) ? prefsResult.data.weight_unit : 'lb';
  const rows = (logsResult.data ?? []) as (DailyLogRow & { id: string; updated_at: string })[];
  return rows.map((row) => ({
    id: `daily-log-${row.id}`,
    clientId,
    forDate: row.log_date,
    submittedAt: row.updated_at,
    reviewedAt: null,
    media: [],
    lines: dailyLogLines(row, unit),
    // The daily log box shows the short lines only; these entries have no question-and-answer pairs.
    answers: [],
  }));
}
