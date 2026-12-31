import { canUseImport, OWNER_ONLY_MESSAGE } from '@/lib/import/access';
import { problemRows, problemsCsv, summaryCsv, summaryRows, type DbCount, type SavedReport } from '@/lib/import/report';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The migration report of one import batch, as CSV. ?part=summary (the default) gives one line per client and data type.
// ?part=problems gives each skipped row and each photo that failed. Owner only. Nothing is cached: the files hold client data.

const NO_STORE = 'no-store';

function plain(message: string, status: number): Response {
  return new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': NO_STORE } });
}

// A byte-order mark first, so spreadsheets read accented names as UTF-8.
function csvFile(body: string, filename: string): Response {
  return new Response(`﻿${body}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': NO_STORE,
    },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ batchId: string }> }): Promise<Response> {
  const viewer = await requireCoach();
  if (!canUseImport({ role: 'coach', isOwner: viewer.isOwner }).ok) return plain(OWNER_ONLY_MESSAGE, 403);

  const { batchId } = await params;
  if (!isUuid(batchId)) return plain('That import could not be found.', 404);
  const part = new URL(request.url).searchParams.get('part') === 'problems' ? 'problems' : 'summary';

  const supabase = await createClient();
  const { data: batch, error } = await supabase.from('import_batches').select('id, report').eq('id', batchId).maybeSingle();
  if (error || !batch) return plain('That import could not be found.', 404);
  const saved = batch.report as SavedReport | null;
  if (!saved || saved.version !== 1) return plain('No report was saved for this import.', 404);

  const filename = `import-${batchId.slice(0, 8)}-${part}.csv`;
  if (part === 'problems') return csvFile(problemsCsv(problemRows(saved)), filename);

  const { data: counts, error: countsError } = await supabase.rpc('import_batch_counts', { p_batch: batchId });
  if (countsError) return plain('The report could not be read. Try again.', 500);
  return csvFile(summaryCsv(summaryRows((counts ?? []) as DbCount[], saved)), filename);
}
