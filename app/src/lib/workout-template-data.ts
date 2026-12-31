import type { createClient } from './supabase/server';
import {
  LIBRARY_PAGE,
  newDayDraft,
  type DayDraft,
  type ExerciseDraft,
  type ExerciseType,
  type LibraryExercise,
  type TemplateDraft,
  type Track,
} from './workout-templates';

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

// The template as the builder edits it: days in order, each with its groups and exercises. The keys are fresh strings
// for the browser; the database ids are not needed to edit.
export async function loadTemplateDraft(
  supabase: ServerSupabase,
  templateId: string,
): Promise<{ draft: TemplateDraft; updatedAt: string } | null> {
  const templateResult = await supabase.from('workout_templates').select('id, name, notes, updated_at').eq('id', templateId).maybeSingle();
  if (templateResult.error) throw templateResult.error;
  const template = templateResult.data as { id: string; name: string; notes: string | null; updated_at: string } | null;
  if (!template) return null;

  const daysResult = await supabase
    .from('template_days')
    .select('id, position, name, kind, notes')
    .eq('template_id', templateId)
    .order('position');
  if (daysResult.error) throw daysResult.error;
  const days = (daysResult.data ?? []) as { id: string; position: number; name: string; kind: 'workout' | 'rest'; notes: string | null }[];
  const dayIds = days.map((day) => day.id);

  const [groupsResult, exercisesResult] = await Promise.all([
    dayIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase.from('exercise_groups').select('id, day_id, label, rounds, position').in('day_id', dayIds).order('position'),
    dayIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from('template_exercises')
          .select(
            'id, day_id, exercise_id, position, group_id, track, warmup_sets, working_sets, reps, distance_or_time, intensity, tempo, rest, ask_rpe, instructions, alternative_exercise_id, exercises!template_exercises_exercise_id_fkey(name, muscle_group, type, thumbnail_url), alternative:exercises!template_exercises_alternative_exercise_id_fkey(name)',
          )
          .in('day_id', dayIds)
          .order('position'),
  ]);
  if (groupsResult.error) throw groupsResult.error;
  if (exercisesResult.error) throw exercisesResult.error;

  const groupRows = (groupsResult.data ?? []) as { id: string; day_id: string; label: string; rounds: number }[];
  const exerciseRows = (exercisesResult.data ?? []) as unknown as {
    id: string;
    day_id: string;
    exercise_id: string;
    group_id: string | null;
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
    exercises: { name: string; muscle_group: string; type: ExerciseType; thumbnail_url: string | null } | null;
    alternative: { name: string } | null;
  }[];

  const draftDays: DayDraft[] = days.map((day) => {
    const groups = groupRows
      .filter((group) => group.day_id === day.id)
      .map((group) => ({ key: group.id, label: group.label, rounds: String(group.rounds) }));
    const exercises: ExerciseDraft[] = exerciseRows
      .filter((row) => row.day_id === day.id)
      .map((row) => ({
        key: row.id,
        exerciseId: row.exercise_id,
        name: row.exercises?.name ?? 'Exercise',
        muscleGroup: row.exercises?.muscle_group ?? '',
        exerciseType: row.exercises?.type ?? 'strength',
        thumbnailUrl: row.exercises?.thumbnail_url ?? null,
        track: row.track,
        warmupSets: String(row.warmup_sets),
        workingSets: String(row.working_sets),
        reps: row.reps ?? '',
        distanceOrTime: row.distance_or_time ?? '',
        intensity: row.intensity ?? '',
        tempo: row.tempo ?? '',
        rest: row.rest ?? '',
        askRpe: row.ask_rpe,
        instructions: row.instructions ?? '',
        alternativeId: row.alternative_exercise_id ?? '',
        alternativeName: row.alternative?.name ?? '',
        groupKey: row.group_id ?? '',
      }));
    return { key: day.id, name: day.name, kind: day.kind, notes: day.notes ?? '', groups, exercises };
  });

  return {
    draft: { name: template.name, notes: template.notes ?? '', days: draftDays.length > 0 ? draftDays : [newDayDraft('day-0', 0)] },
    updatedAt: template.updated_at,
  };
}

// One page of the exercise library the coach can see (the starter list and the coach's own), with the total that matches.
export async function loadLibraryPage(
  supabase: ServerSupabase,
  options: { query: string; type: string; muscle: string; offset: number },
): Promise<{ rows: LibraryExercise[]; total: number }> {
  let request = supabase
    .from('exercises')
    .select('id, name, muscle_group, type, equipment, description, thumbnail_url, video_url', { count: 'exact' })
    .order('name')
    .range(options.offset, options.offset + LIBRARY_PAGE - 1);
  const query = options.query.trim().replace(/[%_\\,()]/g, ' ');
  if (query !== '') request = request.ilike('name', `%${query}%`);
  if (options.type !== '' && options.type !== 'all') request = request.eq('type', options.type);
  if (options.muscle !== '' && options.muscle !== 'all') request = request.eq('muscle_group', options.muscle);
  const { data, error, count } = await request;
  if (error) throw error;
  return { rows: (data ?? []) as LibraryExercise[], total: count ?? 0 };
}

export async function loadRoster(supabase: ServerSupabase): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase.from('clients').select('id, name').order('name');
  if (error) throw error;
  return (data ?? []) as { id: string; name: string }[];
}
