import { Badge, type BadgeTone } from '@/components/ui/badge';
import { CHECKIN_STATE_LABEL, type CheckInState } from '@/lib/clients/schedule';
import { useT } from '#language';

// The check-in state as a badge, with the same words on the list and the overview.
const TONE: Record<CheckInState, BadgeTone> = {
  on_time: 'good',
  due: 'warn',
  overdue: 'bad',
  no_check_in: 'neutral',
  not_scheduled: 'neutral',
  off: 'neutral',
};

export function CheckInBadge({ state }: { state: CheckInState }) {
  const t = useT();
  return <Badge tone={TONE[state]}>{t(CHECKIN_STATE_LABEL[state])}</Badge>;
}
