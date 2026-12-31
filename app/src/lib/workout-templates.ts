import { makeTranslate, type Translate } from './language/translate';
import { addDays } from './dates';

// Workout templates: one program with several days, each a workout or a rest day, each with its own exercises. The
// builder edits a TemplateDraft in the browser. Saving checks it here and sends the payload to save_workout_template.

export const TEMPLATE_NAME_MAX = 80;
export const TEMPLATE_NOTES_MAX = 1000;
export const DAY_NAME_MAX = 80;
export const DAY_NOTES_MAX = 1000;
export const SETS_LIMIT = 10;
export const REPS_MAX = 20;
export const SHORT_MAX = 40;
export const TEMPO_MAX = 20;
export const REST_MAX = 20;
export const INSTRUCTIONS_MAX = 500;
export const GROUP_LABEL_MAX = 40;
export const GROUP_ROUNDS_MAX = 20;

export const TRACKS = ['strength', 'cardio', 'timed'] as const;
export type Track = (typeof TRACKS)[number];
export type ExerciseType = 'strength' | 'cardio' | 'timed' | 'mobility';
export type DayKind = 'workout' | 'rest';

export const GROUP_PRESETS = ['Warm-up', 'Superset', 'Triset', 'Giant set', 'Circuit', 'AMRAP'] as const;
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export type ExerciseDraft = {
  key: string;
  exerciseId: string;
  name: string;
  muscleGroup: string;
  exerciseType: ExerciseType;
  thumbnailUrl: string | null;
  track: Track;
  warmupSets: string;
  workingSets: string;
  reps: string;
  distanceOrTime: string;
  intensity: string;
  tempo: string;
  rest: string;
  askRpe: boolean;
  instructions: string;
  alternativeId: string;
  alternativeName: string;
  groupKey: string;
};

export type GroupDraft = { key: string; label: string; rounds: string };

export type DayDraft = {
  key: string;
  name: string;
  kind: DayKind;
  notes: string;
  groups: GroupDraft[];
  exercises: ExerciseDraft[];
};

export type TemplateDraft = { name: string; notes: string; days: DayDraft[] };

export const LIBRARY_PAGE = 50;

export type LibraryExercise = {
  id: string;
  name: string;
  muscle_group: string;
  type: ExerciseType;
  equipment: string | null;
  description: string | null;
  thumbnail_url: string | null;
  video_url: string | null;
};

// The track a new exercise starts on, from the exercise's type.
export function trackFor(type: ExerciseType): Track {
  if (type === 'cardio') return 'cardio';
  if (type === 'timed' || type === 'mobility') return 'timed';
  return 'strength';
}

export function newExerciseDraft(key: string, exercise: LibraryExercise, groupKey = ''): ExerciseDraft {
  return {
    key,
    exerciseId: exercise.id,
    name: exercise.name,
    muscleGroup: exercise.muscle_group,
    exerciseType: exercise.type,
    thumbnailUrl: exercise.thumbnail_url,
    track: trackFor(exercise.type),
    warmupSets: '0',
    workingSets: '3',
    reps: '',
    distanceOrTime: '',
    intensity: '',
    tempo: '',
    rest: '90s',
    askRpe: false,
    instructions: '',
    alternativeId: '',
    alternativeName: '',
    groupKey,
  };
}

export function newDayDraft(key: string, position: number): DayDraft {
  return { key, name: `Day ${position + 1}`, kind: 'workout', notes: '', groups: [], exercises: [] };
}

// One line that sums up an exercise in the collapsed row: "2 warm-up + 4 × 6-8 · RPE 8 · rest 90s".
export function exerciseSummary(exercise: ExerciseDraft, t: Translate = makeTranslate('en')): string {
  const warmup = Number(exercise.warmupSets) > 0 ? t('{0} warm-up + ', exercise.warmupSets) : '';
  const target = exercise.track === 'strength' ? exercise.reps || '-' : exercise.distanceOrTime || '-';
  const parts = [`${warmup}${exercise.workingSets || '0'} × ${target}`];
  if (exercise.intensity.trim() !== '') parts.push(exercise.intensity.trim());
  if (exercise.rest.trim() !== '') parts.push(t('rest {0}', exercise.rest.trim()));
  return parts.join(' · ');
}

// Letters for the groups in a day: A, B, C… and the row labels inside a group: A1, A2…
export function groupLetter(index: number): string {
  return String.fromCharCode(65 + (index % 26));
}

export function rowLabel(groupIndex: number, positionInGroup: number): string {
  return `${groupLetter(groupIndex)}${positionInGroup + 1}`;
}

export type WeeklySets = {
  perDay: { key: string; name: string; sets: number }[];
  total: number;
  byMuscle: { muscle: string; sets: number }[];
};

// Working sets for the week: each workout day, the total, and the total for each muscle group. Rest days count nothing.
export function weeklySets(days: DayDraft[]): WeeklySets {
  const perDay: WeeklySets['perDay'] = [];
  const muscle = new Map<string, number>();
  let total = 0;
  for (const day of days) {
    if (day.kind !== 'workout') continue;
    let daySets = 0;
    for (const exercise of day.exercises) {
      const sets = Number(exercise.workingSets);
      const count = Number.isInteger(sets) && sets > 0 ? sets : 0;
      daySets += count;
      if (exercise.muscleGroup !== '') muscle.set(exercise.muscleGroup, (muscle.get(exercise.muscleGroup) ?? 0) + count);
    }
    perDay.push({ key: day.key, name: day.name, sets: daySets });
    total += daySets;
  }
  const byMuscle = [...muscle.entries()].map(([name, sets]) => ({ muscle: name, sets })).sort((a, b) => b.sets - a.sets);
  return { perDay, total, byMuscle };
}

export type TemplateErrors = {
  nameError?: string;
  notesError?: string;
  formError?: string;
  dayErrors: Record<string, string>;
  exerciseErrors: Record<string, string>;
};

export type TemplatePayload = {
  name: string;
  notes: string | null;
  days: {
    name: string;
    kind: DayKind;
    notes: string | null;
    groups: { key: string; label: string; rounds: number; position: number }[];
    exercises: {
      exercise_id: string;
      track: Track;
      warmup_sets: number;
      working_sets: number;
      reps: string | null;
      distance_or_time: string | null;
      intensity: string | null;
      tempo: string | null;
      rest: string | null;
      ask_rpe: boolean;
      instructions: string | null;
      alternative_exercise_id: string | null;
      group_key: string;
    }[];
  }[];
};

export type TemplateValidation =
  | { ok: true; value: TemplatePayload }
  | { ok: false; errors: TemplateErrors; firstDayKey: string | null };

function whole(raw: string, min: number, max: number): number | null {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

function optional(raw: string): string | null {
  const text = raw.trim();
  return text === '' ? null : text;
}

// Checks the whole template. Errors are kept by key so the builder can show each one next to its field, and switch to the
// first day with a problem.
export function validateTemplate(draft: TemplateDraft): TemplateValidation {
  const errors: TemplateErrors = { dayErrors: {}, exerciseErrors: {} };
  const name = draft.name.trim();
  const notes = draft.notes.trim();
  if (name === '') errors.nameError = 'Enter a program name.';
  else if (name.length > TEMPLATE_NAME_MAX) errors.nameError = `Use ${TEMPLATE_NAME_MAX} characters or fewer.`;
  if (notes.length > TEMPLATE_NOTES_MAX) errors.notesError = `Keep the notes to ${TEMPLATE_NOTES_MAX} characters.`;
  if (draft.days.length === 0) errors.formError = 'Add at least one day.';

  let firstDayKey: string | null = null;
  const mark = (key: string) => {
    if (firstDayKey === null) firstDayKey = key;
  };

  const days: TemplatePayload['days'] = [];
  for (const day of draft.days) {
    const dayName = day.name.trim();
    if (dayName === '') {
      errors.dayErrors[day.key] = 'Name this day.';
      mark(day.key);
    } else if (dayName.length > DAY_NAME_MAX) {
      errors.dayErrors[day.key] = `Use ${DAY_NAME_MAX} characters or fewer.`;
      mark(day.key);
    }
    if (day.notes.trim().length > DAY_NOTES_MAX) {
      errors.dayErrors[day.key] = `Keep the day notes to ${DAY_NOTES_MAX} characters.`;
      mark(day.key);
    }
    if (day.kind === 'workout' && day.exercises.length === 0) {
      errors.dayErrors[day.key] = `${dayName || 'This day'} needs at least one exercise, or switch it to a rest day.`;
      mark(day.key);
    }

    const usedGroups = new Set(day.exercises.map((exercise) => exercise.groupKey).filter((key) => key !== ''));
    const groups: TemplatePayload['days'][number]['groups'] = [];
    day.groups.forEach((group, position) => {
      if (!usedGroups.has(group.key)) return;
      const label = group.label.trim();
      const rounds = whole(group.rounds, 1, GROUP_ROUNDS_MAX);
      if (label === '' || label.length > GROUP_LABEL_MAX) {
        errors.dayErrors[day.key] = `Name each group, up to ${GROUP_LABEL_MAX} characters.`;
        mark(day.key);
      } else if (rounds === null) {
        errors.dayErrors[day.key] = `Rounds must be a whole number from 1 to ${GROUP_ROUNDS_MAX}.`;
        mark(day.key);
      } else {
        groups.push({ key: group.key, label, rounds, position });
      }
    });

    const exercises: TemplatePayload['days'][number]['exercises'] = [];
    for (const exercise of day.exercises) {
      const working = whole(exercise.workingSets, 1, SETS_LIMIT);
      const warmup = whole(exercise.warmupSets, 0, SETS_LIMIT);
      const reps = optional(exercise.reps);
      const distance = optional(exercise.distanceOrTime);
      const problem =
        working === null
          ? `Working sets must be a whole number from 1 to ${SETS_LIMIT}.`
          : warmup === null
            ? `Warm-up sets must be a whole number from 0 to ${SETS_LIMIT}.`
            : exercise.track === 'strength' && reps === null
              ? 'Enter the reps, such as 8 or 6-8.'
              : reps !== null && reps.length > REPS_MAX
                ? `Keep the reps to ${REPS_MAX} characters.`
                : distance !== null && distance.length > SHORT_MAX
                  ? `Keep the distance or time to ${SHORT_MAX} characters.`
                  : exercise.intensity.trim().length > SHORT_MAX
                    ? `Keep the intensity to ${SHORT_MAX} characters.`
                    : exercise.tempo.trim().length > TEMPO_MAX
                      ? `Keep the tempo to ${TEMPO_MAX} characters.`
                      : exercise.rest.trim().length > REST_MAX
                        ? `Keep the rest to ${REST_MAX} characters.`
                        : exercise.instructions.trim().length > INSTRUCTIONS_MAX
                          ? `Keep the instructions to ${INSTRUCTIONS_MAX} characters.`
                          : null;
      if (problem !== null) {
        errors.exerciseErrors[exercise.key] = problem;
        mark(day.key);
        continue;
      }
      exercises.push({
        exercise_id: exercise.exerciseId,
        track: exercise.track,
        warmup_sets: warmup ?? 0,
        working_sets: working ?? 1,
        reps,
        distance_or_time: distance,
        intensity: optional(exercise.intensity),
        tempo: optional(exercise.tempo),
        rest: optional(exercise.rest),
        ask_rpe: exercise.askRpe,
        instructions: optional(exercise.instructions),
        alternative_exercise_id: exercise.alternativeId === '' ? null : exercise.alternativeId,
        group_key: usedGroups.has(exercise.groupKey) ? exercise.groupKey : '',
      });
    }

    days.push({
      name: dayName,
      kind: day.kind,
      notes: optional(day.notes),
      groups,
      exercises: day.kind === 'rest' ? [] : exercises,
    });
  }

  const hasErrors =
    errors.nameError !== undefined ||
    errors.notesError !== undefined ||
    errors.formError !== undefined ||
    Object.keys(errors.dayErrors).length > 0 ||
    Object.keys(errors.exerciseErrors).length > 0;
  if (hasErrors) return { ok: false, errors, firstDayKey };

  return { ok: true, value: { name, notes: notes === '' ? null : notes, days } };
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// Why Duplicate cannot copy a program as it is, naming the days to fix. A workout day loses its last exercise when that
// exercise is deleted from the library, and the copy would be refused for it.
export function copyBlockedMessage(draft: TemplateDraft, errors: TemplateErrors): string {
  const empty: string[] = [];
  const other: string[] = [];
  draft.days.forEach((day, index) => {
    const label = `“${day.name.trim() || 'Unnamed day'}” (day ${index + 1})`;
    if (day.kind === 'workout' && day.exercises.length === 0) empty.push(label);
    else if (errors.dayErrors[day.key] !== undefined || day.exercises.some((exercise) => errors.exerciseErrors[exercise.key] !== undefined)) {
      other.push(label);
    }
  });
  const parts: string[] = [];
  if (empty.length === 1) parts.push(`${empty[0]} has no exercises. Press Edit, then add an exercise to it or make it a rest day.`);
  else if (empty.length > 1) parts.push(`${joinNames(empty)} have no exercises. Press Edit, then add an exercise to each or make them rest days.`);
  if (other.length > 0) parts.push(`Press Edit and fix what it shows on ${joinNames(other)}.`);
  if (parts.length === 0) parts.push('Press Edit and fix what it shows.');
  return `This program cannot be copied yet. ${parts.join(' ')} Save it, then press Duplicate again.`;
}

// The weekdays for a program of 1 to 7 workout days with no rest day between them, with Monday as 0. Short programs leave
// days free between workouts. Every row runs forward, so the client trains in the order the program was written.
const WEEKDAY_SPREAD = [
  [0],
  [0, 2],
  [0, 2, 4],
  [0, 1, 3, 4],
  [0, 1, 2, 3, 4],
  [0, 1, 2, 3, 4, 5],
  [0, 1, 2, 3, 4, 5, 6],
];

// The weekday the assign form suggests for each workout day, until the coach picks another. `positions` are the workout
// days' places in the program, counting from 0. A gap is a rest day, so it stays free: day 4 of the program is a Thursday.
export function suggestedWeekdays(positions: number[]): number[] {
  const hasRestBetween = positions.some((position, index) => position !== index);
  const spread = WEEKDAY_SPREAD[positions.length - 1];
  return hasRestBetween || !spread ? positions.map((position) => position % 7) : spread;
}

// The first date on a weekday (Monday is 0) on or after the start date.
export function firstWeekdayOnOrAfter(start: string, weekday: number): string {
  const monday = (new Date(`${start}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(start, (weekday - monday + 7) % 7);
}

// The dates a day lands on for the weeks asked, one per week.
export function scheduleDates(start: string, weeks: number, weekday: number): string[] {
  const first = firstWeekdayOnOrAfter(start, weekday);
  return Array.from({ length: weeks }, (_, index) => addDays(first, index * 7));
}

export const EXERCISE_TYPES = ['strength', 'cardio', 'timed', 'mobility'] as const;
const LIBRARY_NAME_MAX = 80;
const LIBRARY_EQUIPMENT_MAX = 80;
const LIBRARY_DESCRIPTION_MAX = 1000;
const LIBRARY_URL_MAX = 500;

export type NewExerciseInput = {
  name: string;
  type: string;
  muscleGroup: string;
  equipment: string;
  description: string;
  videoUrl: string;
};

// Checks a new library exercise. A video must be a secure (https) link.
export function validateNewExercise(input: NewExerciseInput): { ok: true; value: NewExerciseInput } | { ok: false; errors: Partial<Record<keyof NewExerciseInput, string>> } {
  const errors: Partial<Record<keyof NewExerciseInput, string>> = {};
  const name = input.name.trim();
  const equipment = input.equipment.trim();
  const description = input.description.trim();
  const videoUrl = input.videoUrl.trim();
  if (name === '' || name.length > LIBRARY_NAME_MAX) errors.name = `Enter a name, up to ${LIBRARY_NAME_MAX} characters.`;
  if (!(EXERCISE_TYPES as readonly string[]).includes(input.type)) errors.type = 'Choose a type.';
  if (input.muscleGroup.trim() === '') errors.muscleGroup = 'Choose a muscle group.';
  if (equipment.length > LIBRARY_EQUIPMENT_MAX) errors.equipment = `Keep the equipment to ${LIBRARY_EQUIPMENT_MAX} characters.`;
  if (description.length > LIBRARY_DESCRIPTION_MAX) errors.description = `Keep the description to ${LIBRARY_DESCRIPTION_MAX} characters.`;
  if (videoUrl !== '' && (videoUrl.length > LIBRARY_URL_MAX || !/^https:\/\/\S+$/.test(videoUrl))) {
    errors.videoUrl = 'Use a secure link that starts with https://.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { name, type: input.type, muscleGroup: input.muscleGroup, equipment, description, videoUrl },
  };
}

// Words for the group chips and the two rest-day texts, kept with the rules so the builder and the tests agree.
export const REST_DAY_TEXT = 'Rest day: no exercises needed.';
export const SWITCH_TO_WORKOUT_TEXT = 'Switch this day to Workout to add exercises.';
