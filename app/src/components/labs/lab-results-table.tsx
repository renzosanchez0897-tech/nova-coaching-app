import { confirmLabResult } from '@/app/_actions/labs';
import { SubmitButton } from '@/components/submit-button';
import { Badge } from '@/components/ui/badge';
import { LocalTime } from '@/components/local-time';
import { labFlag, LAB_FLAG_LABEL } from '@/lib/labs';
import { useT } from '#language';

export type LabRow = {
  id: string;
  clientId: string;
  clientName: string;
  marker: string;
  value: number;
  unit: string;
  referenceLow: number | null;
  referenceHigh: number | null;
  takenOn: string;
  status: 'pending' | 'confirmed';
  confirmedAt: string | null;
};

// A list of lab results. Pending rows get a Confirm button; confirming is what makes a result count.
export function LabResultsTable({ rows, showClient }: { rows: LabRow[]; showClient: boolean }) {
  const t = useT();
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <caption className="sr-only">{t('Lab results')}</caption>
        <thead className="bg-neutral-50">
          <tr>
            {showClient ? <th scope="col" className="px-3 py-2 font-medium">{t('Client')}</th> : null}
            <th scope="col" className="px-3 py-2 font-medium">{t('Marker')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Value')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Range')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Taken')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Status')}</th>
            <th scope="col" className="px-3 py-2 font-medium">
              <span className="sr-only">{t('Action')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const flag = labFlag(row.value, row.referenceLow, row.referenceHigh);
            const range =
              row.referenceLow === null && row.referenceHigh === null
                ? '-'
                : t('{0} to {1}', row.referenceLow ?? '', row.referenceHigh ?? '');
            return (
              <tr key={row.id} className="border-t border-neutral-200 align-top">
                {showClient ? <td className="px-3 py-2">{row.clientName}</td> : null}
                <td className="px-3 py-2">{row.marker}</td>
                <td className="px-3 py-2">
                  {row.value} {row.unit}
                  <span className="block text-xs text-neutral-600">{t(LAB_FLAG_LABEL[flag])}</span>
                </td>
                <td className="px-3 py-2">{t(range)}</td>
                <td className="px-3 py-2">{row.takenOn}</td>
                <td className="px-3 py-2">
                  {row.status === 'confirmed' ? (
                    <Badge tone="good">
                      {t('Confirmed')}
                      {row.confirmedAt ? (
                        <>
                          {' '}
                          <LocalTime iso={row.confirmedAt} />
                        </>
                      ) : null}
                    </Badge>
                  ) : (
                    <Badge tone="warn">{t('Waiting for you')}</Badge>
                  )}
                </td>
                <td className="px-3 py-2">
                  {row.status === 'pending' ? (
                    <form action={confirmLabResult}>
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="clientId" value={row.clientId} />
                      <SubmitButton label={t('Confirm')} pendingLabel={t('Confirming...')} variant="secondary" />
                    </form>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
