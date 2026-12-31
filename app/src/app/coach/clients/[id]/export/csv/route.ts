import { checkInsCsv, type ClientExport } from '@/lib/clients/export';
import { localIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The client's weekly check-ins as CSV. It comes from the export_client function, which writes the client_export audit row.
// Nothing is cached: the file holds health data.

const NO_STORE = 'no-store';
const NOT_FOUND = 'That client could not be found.';

function plain(message: string, status: number): Response {
  return new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': NO_STORE } });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) return plain(NOT_FOUND, 404);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('export_client', { p_client_id: id });
  if (error) {
    return error.message.includes('not_allowed') ? plain(NOT_FOUND, 404) : plain('The export could not be made. Try again.', 500);
  }

  // A byte-order mark first, so spreadsheets read accented names as UTF-8.
  return new Response(`﻿${checkInsCsv(data as ClientExport)}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="client-check-ins-${localIsoDate()}.csv"`,
      'cache-control': NO_STORE,
    },
  });
}
