import { describe, expect, it } from 'vitest';
import { CLIENT_EXERCISE_SELECT, CLIENT_WORKOUT_SELECT, flattenWorkoutVideos, type RawWorkout } from '@/lib/client-today';

// PostgREST refuses an embed that matches two foreign keys (PGRST201). assignment_exercises has two to exercises, so the
// embed must name the main one. This keeps that name from being dropped.
describe('the exercise embed in the client’s queries', () => {
  it('names the foreign key of the main exercise', () => {
    expect(CLIENT_EXERCISE_SELECT).toContain('exercise:exercises!assignment_exercises_exercise_id_fkey(video_url, thumbnail_url)');
  });

  it('the workout query uses the same exercise select', () => {
    expect(CLIENT_WORKOUT_SELECT).toContain(CLIENT_EXERCISE_SELECT);
  });
});

// One workout as PostgREST returns it: each exercise carries its library exercise as a nested object, or null when the
// client cannot see that library exercise.
function rawWorkout(exercises: RawWorkout['assignment_exercises']): RawWorkout {
  return {
    id: 'w1',
    workout_name: 'Lower A',
    workout_notes: null,
    assigned_on: '2026-12-08',
    program_name: null,
    program_notes: null,
    assignment_exercises: exercises,
  };
}

const baseExercise = {
  id: 'e1',
  position: 0,
  exercise_name: 'Hip thrust',
  cue: null,
  sets: 3,
  reps: '8-10',
  rest_seconds: 90,
  track: 'strength' as const,
  warmup_sets: 0,
  distance_or_time: null,
  intensity: null,
  tempo: null,
  rest_text: null,
  ask_rpe: false,
  instructions: null,
  alternative_exercise_name: null,
  group_label: null,
  group_rounds: null,
  set_logs: [],
};

describe('flattenWorkoutVideos', () => {
  it('moves the clip and thumbnail of the library exercise beside the exercise', () => {
    const [workout] = flattenWorkoutVideos([
      rawWorkout([
        {
          ...baseExercise,
          exercise: { video_url: 'https://example.com/hip-thrust.mp4', thumbnail_url: 'https://example.com/hip-thrust.jpg' },
        },
      ]),
    ]);
    const [exercise] = workout.assignment_exercises;
    expect(exercise.video_url).toBe('https://example.com/hip-thrust.mp4');
    expect(exercise.thumbnail_url).toBe('https://example.com/hip-thrust.jpg');
    expect('exercise' in exercise).toBe(false);
  });

  it('keeps the exercise and its plan when the library exercise is hidden (null)', () => {
    const [workout] = flattenWorkoutVideos([rawWorkout([{ ...baseExercise, exercise: null }])]);
    const [exercise] = workout.assignment_exercises;
    expect(exercise.video_url).toBeNull();
    expect(exercise.thumbnail_url).toBeNull();
    expect(exercise.exercise_name).toBe('Hip thrust');
    expect(exercise.sets).toBe(3);
  });

  it('keeps the workout fields and the order of the exercises', () => {
    const [workout] = flattenWorkoutVideos([
      rawWorkout([
        { ...baseExercise, id: 'a', exercise_name: 'First', exercise: null },
        { ...baseExercise, id: 'b', exercise_name: 'Second', exercise: { video_url: null, thumbnail_url: null } },
      ]),
    ]);
    expect(workout.workout_name).toBe('Lower A');
    expect(workout.assignment_exercises.map((exercise) => exercise.id)).toEqual(['a', 'b']);
  });
});
