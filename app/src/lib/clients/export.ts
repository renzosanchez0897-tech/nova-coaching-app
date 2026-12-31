import { csvText } from '@/lib/import/report';

// The shape of the export_client database function's result. The function writes the client_export audit row itself,
// so every CSV or report built from it is recorded.
export type ClientExport = {
  exported_at: string;
  client: {
    name: string;
    contact_email: string | null;
    status: string;
    birth_date: string | null;
    joined_at: string | null;
    created_at: string;
  };
  assignments: { workout_name: string; workout_notes: string | null; assigned_on: string }[];
  check_ins: { week_start: string; weight: number; weight_unit: string; energy: number; notes: string | null; submitted_at: string }[];
  consent_records: { version: string; accepted_at: string }[];
};

export const CHECK_IN_HEADERS = ['Week of', 'Weight', 'Unit', 'Energy (1 to 5)', 'Notes', 'Submitted'];

// Every weekly check-in the app received, oldest first, as the export lists them.
export function checkInsCsv(data: ClientExport): string {
  return csvText(
    CHECK_IN_HEADERS,
    data.check_ins.map((checkIn) => [checkIn.week_start, checkIn.weight, checkIn.weight_unit, checkIn.energy, checkIn.notes ?? '', checkIn.submitted_at]),
  );
}

// The most recent check-ins, newest first, for the printed report.
export function latestCheckIns(data: ClientExport, count: number): ClientExport['check_ins'] {
  return [...data.check_ins].sort((a, b) => (a.week_start < b.week_start ? 1 : a.week_start > b.week_start ? -1 : 0)).slice(0, count);
}
