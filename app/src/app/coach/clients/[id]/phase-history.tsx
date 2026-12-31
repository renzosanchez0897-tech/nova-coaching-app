import { cardClass } from '@/components/styles';
import { LocalTime } from '@/components/local-time';
import { useT } from '#language';

export type PhaseMove = { changed_at: string; note: string | null; from_phase_id: string | null; to_phase_id: string | null };

// The client's moves between program phases, newest first. The phase names come from the account's own list.
export function PhaseHistory({ moves, names }: { moves: PhaseMove[]; names: Map<string, string> }) {
  const t = useT();
  if (moves.length === 0) return null;
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? 'A phase') : 'No phase');
  return (
    <div className={`${cardClass} space-y-3`}>
      <h3 className="font-medium text-neutral-900">{t('Phase history')}</h3>
      <ul className="space-y-2 text-sm text-neutral-800">
        {moves.map((move) => (
          <li key={`${move.changed_at}-${move.to_phase_id ?? 'none'}`}>
            <LocalTime iso={move.changed_at} /> {t('· {0} to {1}{2}', t(nameOf(move.from_phase_id)), t(nameOf(move.to_phase_id)), move.note ? ` · ${move.note}` : '')}
          </li>
        ))}
      </ul>
    </div>
  );
}
