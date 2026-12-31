import { describe, expect, it } from 'vitest';
import { validateRpe } from '@/lib/set-log';
import {
  exerciseSummary,
  firstWeekdayOnOrAfter,
  groupLetter,
  newDayDraft,
  newExerciseDraft,
  rowLabel,
  scheduleDates,
  suggestedWeekdays,
  trackFor,
  validateNewExercise,
  validateTemplate,
  weeklySets,
  WEEKDAY_NAMES,
  type DayDraft,
  type ExerciseDraft,
  type LibraryExercise,
  type TemplateDraft,
} from '@/lib/workout-templates';

const squat: LibraryExercise = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Back squat',
  muscle_group: 'Legs',
  type: 'strength',
  equipment: 'Barbell',
  description: null,
  thumbnail_url: null,
  video_url: null,
};
const bike: LibraryExercise = { ...squat, id: '22222222-2222-4222-8222-222222222222', name: 'Bike', muscle_group: 'Cardio', type: 'cardio' };
const curl: LibraryExercise = { ...squat, id: '33333333-3333-4333-8333-333333333333', name: 'Curl', muscle_group: 'Arms', type: 'strength' };

function exercise(key: string, library: LibraryExercise, patch: Partial<ExerciseDraft> = {}): ExerciseDraft {
  return { ...newExerciseDraft(key, library), reps: '6-8', ...patch };
}

function day(key: string, patch: Partial<DayDraft> = {}): DayDraft {
  return { ...newDayDraft(key, 0), name: `Day ${key}`, exercises: [exercise(`${key}-a`, squat)], ...patch };
}

function template(days: DayDraft[], patch: Partial<TemplateDraft> = {}): TemplateDraft {
  return { name: 'Hypertrophy Phase 1', notes: '', days, ...patch };
}

describe('tracks and summaries', () => {
  it('starts an exercise on the track of its type', () => {
    expect(trackFor('strength')).toBe('strength');
    expect(trackFor('cardio')).toBe('cardio');
    expect(trackFor('timed')).toBe('timed');
    expect(trackFor('mobility')).toBe('timed');
  });

  it('sums up an exercise in one line', () => {
    const row = exercise('a', squat, { warmupSets: '2', workingSets: '4', reps: '6-8', intensity: 'RPE 8', rest: '90s' });
    expect(exerciseSummary(row)).toBe('2 warm-up + 4 × 6-8 · RPE 8 · rest 90s');
    const plain = exercise('b', squat, { warmupSets: '0', workingSets: '3', reps: '10', intensity: '', rest: '' });
    expect(exerciseSummary(plain)).toBe('3 × 10');
  });

  it('labels groups A, B and rows inside them A1, A2', () => {
    expect(groupLetter(0)).toBe('A');
    expect(groupLetter(1)).toBe('B');
    expect(rowLabel(0, 0)).toBe('A1');
    expect(rowLabel(0, 1)).toBe('A2');
    expect(rowLabel(1, 0)).toBe('B1');
  });
});

describe('weekly sets', () => {
  it('counts working sets per workout day, per week and per muscle group, and skips rest days', () => {
    const days = [
      day('1', { exercises: [exercise('x', squat, { workingSets: '4' }), exercise('y', curl, { workingSets: '3' })] }),
      day('2', { kind: 'rest', exercises: [exercise('z', squat, { workingSets: '9' })] }),
      day('3', { exercises: [exercise('w', squat, { workingSets: '2' })] }),
    ];
    const summary = weeklySets(days);
    expect(summary.perDay.map((item) => item.sets)).toEqual([7, 2]);
    expect(summary.total).toBe(9);
    expect(summary.byMuscle).toEqual([
      { muscle: 'Legs', sets: 6 },
      { muscle: 'Arms', sets: 3 },
    ]);
  });
});

describe('validateTemplate', () => {
  it('builds the payload, joining exercises to their groups and keeping the alternative', () => {
    const groupKey = 'g1';
    const result = validateTemplate(
      template([
        day('1', {
          groups: [{ key: groupKey, label: 'Superset', rounds: '3' }, { key: 'unused', label: 'Empty', rounds: '2' }],
          exercises: [
            exercise('x', squat, { groupKey, alternativeId: curl.id, alternativeName: 'Curl', intensity: 'RPE 8', askRpe: true }),
            exercise('y', curl, { groupKey }),
          ],
        }),
        day('2', { kind: 'rest', exercises: [] }),
      ]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [first, rest] = result.value.days;
    expect(first.groups).toEqual([{ key: groupKey, label: 'Superset', rounds: 3, position: 0 }]);
    expect(first.exercises[0]).toMatchObject({
      exercise_id: squat.id,
      group_key: groupKey,
      alternative_exercise_id: curl.id,
      ask_rpe: true,
      intensity: 'RPE 8',
      working_sets: 3,
      warmup_sets: 0,
    });
    expect(rest.kind).toBe('rest');
    expect(rest.exercises).toEqual([]);
  });

  it('needs a program name, and at least one exercise on every workout day', () => {
    const result = validateTemplate(template([day('1', { exercises: [] })], { name: '  ' }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.nameError).toBeDefined();
    expect(result.errors.dayErrors['1']).toMatch(/at least one exercise/);
    expect(result.firstDayKey).toBe('1');
  });

  it('points to the first day with a problem, and marks the exercise that is wrong', () => {
    const result = validateTemplate(
      template([day('1'), day('2', { exercises: [exercise('bad', squat, { workingSets: '0' })] })]),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.exerciseErrors.bad).toMatch(/Working sets/);
    expect(result.firstDayKey).toBe('2');
  });

  it('asks for reps on a strength exercise, and a distance or time on a cardio one', () => {
    const noReps = validateTemplate(template([day('1', { exercises: [exercise('a', squat, { reps: '' })] })]));
    expect(noReps.ok).toBe(false);
    const cardio = validateTemplate(
      template([day('1', { exercises: [{ ...exercise('b', bike, { track: 'cardio', reps: '', distanceOrTime: '20 min' }) }] })]),
    );
    expect(cardio.ok).toBe(true);
  });
});

describe('assignment dates', () => {
  it('finds the first weekday on or after the start, with Monday as 0', () => {
    expect(firstWeekdayOnOrAfter('2026-12-03', 3)).toBe('2026-12-03');
    expect(firstWeekdayOnOrAfter('2026-12-03', 0)).toBe('2026-12-07');
    expect(firstWeekdayOnOrAfter('2026-12-03', 2)).toBe('2026-12-09');
  });

  it('gives one date a week for the weeks asked', () => {
    expect(scheduleDates('2026-12-03', 3, 4)).toEqual(['2026-12-04', '2026-12-11', '2026-12-18']);
  });
});

describe('the weekdays the assign form suggests', () => {
  const names = (positions: number[]) => suggestedWeekdays(positions).map((weekday) => WEEKDAY_NAMES[weekday].slice(0, 3)).join(' ');

  it('follows the program day by day when it fills the week', () => {
    expect(names([0, 1, 2, 3, 4, 5, 6])).toBe('Mon Tue Wed Thu Fri Sat Sun');
    expect(names([0, 1, 2, 3, 4, 5])).toBe('Mon Tue Wed Thu Fri Sat');
    expect(names([0, 1, 2, 3, 4])).toBe('Mon Tue Wed Thu Fri');
  });

  it('keeps the rest days of the program free', () => {
    // Lower, Upper, rest, Lower 2, Upper 2, rest, rest.
    expect(names([0, 1, 3, 4])).toBe('Mon Tue Thu Fri');
    expect(names([1, 3])).toBe('Tue Thu');
  });

  it('spreads a short program over the week', () => {
    expect(names([0])).toBe('Mon');
    expect(names([0, 1])).toBe('Mon Wed');
    expect(names([0, 1, 2])).toBe('Mon Wed Fri');
    expect(names([0, 1, 2, 3])).toBe('Mon Tue Thu Fri');
    expect(names([])).toBe('');
  });

  it('never puts a later day before an earlier one, up to a full week', () => {
    for (let count = 1; count <= 7; count++) {
      const weekdays = suggestedWeekdays(Array.from({ length: count }, (_, index) => index));
      expect(weekdays).toHaveLength(count);
      expect(weekdays).toEqual([...new Set(weekdays)].sort((a, b) => a - b));
    }
  });

  it('starts again on Monday after seven days', () => {
    expect(names([0, 1, 2, 3, 4, 5, 6, 7, 8])).toBe('Mon Tue Wed Thu Fri Sat Sun Mon Tue');
  });
});

describe('new library exercises', () => {
  const base = { name: 'Goblet squat', type: 'strength', muscleGroup: 'Legs', equipment: '', description: '', videoUrl: '' };

  it('accepts a plain exercise and a secure video link', () => {
    expect(validateNewExercise(base).ok).toBe(true);
    expect(validateNewExercise({ ...base, videoUrl: 'https://example.com/squat' }).ok).toBe(true);
  });

  it('refuses an insecure video link, an unknown type and a blank name', () => {
    expect(validateNewExercise({ ...base, videoUrl: 'http://example.com/squat' }).ok).toBe(false);
    expect(validateNewExercise({ ...base, type: 'yoga' }).ok).toBe(false);
    expect(validateNewExercise({ ...base, name: ' ' }).ok).toBe(false);
  });
});

describe('the RPE rating of a set', () => {
  it('accepts blank, and whole numbers from 1 to 10', () => {
    expect(validateRpe('')).toEqual({ ok: true, value: null });
    expect(validateRpe('8')).toEqual({ ok: true, value: 8 });
    expect(validateRpe('10')).toEqual({ ok: true, value: 10 });
  });

  it('refuses 0, 11 and text', () => {
    for (const raw of ['0', '11', 'hard']) {
      expect(validateRpe(raw).ok).toBe(false);
    }
  });
});
