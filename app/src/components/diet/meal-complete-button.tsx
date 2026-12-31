import { setMealComplete } from '@/app/app/_actions/diet';
import { focusRing } from '@/components/ui/classes';
import { useT } from '#language';

// The circle for one meal. Filled with a tick when the meal is complete. It is a plain form, so it works without script.
// Outside the editable days it is shown but cannot be pressed.
export function MealCompleteButton({
  mealId,
  mealName,
  logDate,
  done,
  editable,
}: {
  mealId: string;
  mealName: string;
  logDate: string;
  done: boolean;
  editable: boolean;
}) {
  const t = useT();
  const circle = `flex h-16 w-16 items-center justify-center rounded-full border-2 transition-colors ${
    done ? 'border-accent bg-accent text-white' : 'border-line bg-surface text-muted'
  }`;
  const icon = done ? (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <span className="h-4 w-4 rounded-full border-2 border-current" aria-hidden="true" />
  );

  if (!editable) {
    return (
      <div className="flex flex-col items-center gap-1" aria-label={`${done ? t('Complete') : t('Not complete')}: ${mealName}`}>
        <span className={`${circle} opacity-60`}>{icon}</span>
        <span className="text-xs font-medium text-muted">{done ? t('Complete') : t('Not complete')}</span>
      </div>
    );
  }

  return (
    <form action={setMealComplete} className="flex flex-col items-center gap-1">
      <input type="hidden" name="mealId" value={mealId} />
      <input type="hidden" name="logDate" value={logDate} />
      <input type="hidden" name="done" value={done ? 'off' : 'on'} />
      <button
        type="submit"
        aria-pressed={done}
        aria-label={`${done ? t('Mark not complete') : t('Mark complete')}: ${mealName}`}
        className={`${circle} ${done ? 'hover:brightness-95' : 'hover:border-accent hover:text-accent'} ${focusRing}`}
      >
        {icon}
      </button>
      <span className="text-xs font-medium text-muted">{done ? t('Complete') : t('Mark complete')}</span>
    </form>
  );
}
