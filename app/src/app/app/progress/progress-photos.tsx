'use client';

import { useState } from 'react';
import { getOwnFormMediaViewUrl } from '@/app/_actions/form-media';
import { useClientView } from '@/components/client-view/client-view-context';
import { MediaCompare } from '@/components/media-compare';
import type { ProgressMedia } from '@/lib/client-progress';
import { useT } from '#language';

export type PhotoWeek = { date: string; media: ProgressMedia[] };

// Two weeks of photos side by side. The client picks the earlier and the later week; the first and the last are the start.
export function ProgressPhotos({ weeks }: { weeks: PhotoWeek[] }) {
  const t = useT();
  const viewing = useClientView() !== null;
  const [earlier, setEarlier] = useState(0);
  const [later, setLater] = useState(Math.max(0, weeks.length - 1));

  if (viewing) return <p className="text-sm text-neutral-700">{t("Photos are not shown in Client view. Open the client's Check-ins tab to see them.")}</p>;

  if (weeks.length < 2) {
    return <p className="text-sm text-neutral-700">{t('Send at least two check-ins with photos to compare them side by side.')}</p>;
  }

  const earlierWeek = weeks[earlier];
  const laterWeek = weeks[later];
  const photos = (week: PhotoWeek) => week.media.filter((item) => item.kind === 'photo');

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-sm text-neutral-800">
          <span className="block">{t('Earlier week')}</span>
          <select value={earlier} onChange={(event) => setEarlier(Number(event.target.value))} className="min-h-11 w-full rounded-md border border-neutral-300 bg-white px-2">
            {weeks.map((week, index) => (
              <option key={week.date} value={index}>
                {t('Week of {0}', week.date)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm text-neutral-800">
          <span className="block">{t('Later week')}</span>
          <select value={later} onChange={(event) => setLater(Number(event.target.value))} className="min-h-11 w-full rounded-md border border-neutral-300 bg-white px-2">
            {weeks.map((week, index) => (
              <option key={week.date} value={index}>
                {t('Week of {0}', week.date)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {earlier === later ? (
        <p className="text-sm text-neutral-700">{t('Choose two different weeks.')}</p>
      ) : photos(earlierWeek).length === 0 || photos(laterWeek).length === 0 ? (
        <p className="text-sm text-neutral-700">{t('One of these weeks has no photos.')}</p>
      ) : (
        <MediaCompare
          key={`${earlier}-${later}`}
          current={laterWeek.media}
          previous={earlierWeek.media}
          currentLabel={`Week of ${laterWeek.date}`}
          previousLabel={`Week of ${earlierWeek.date}`}
          loadUrl={getOwnFormMediaViewUrl}
        />
      )}
    </div>
  );
}
