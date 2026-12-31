import { deviceStorage } from '@/lib/client-view/device-storage';
import type { RestTimer, WorkoutClock } from '@/lib/workout-session';

// The running workout and its sets, kept on the device (localStorage). The logger writes here on every change, so a
// closed tab or a lost signal loses nothing; sets that have not reached the server yet are marked unsynced and are
// sent again later. The floating pill reads the running workout from here on every other page.

export type ActiveWorkout = {
  id: string;
  date: string;
  name: string;
  guided: boolean;
  clock: WorkoutClock;
  rest: RestTimer | null;
  muted: boolean;
  // A set was ticked or typed in this session. Leaving keeps the workout running only then.
  touched: boolean;
};

export type DraftSet = { reps: string; weight: string; rpe: string; done: boolean; synced: boolean };
export type Draft = Record<string, DraftSet>;

const ACTIVE_KEY = 'nova.workout.active';
const draftKey = (id: string) => `nova.workout.draft.${id}`;
const EVENT = 'nova-workout-change';

export const setKey = (exerciseId: string, setNumber: number) => `${exerciseId}:${setNumber}`;

function read<T>(key: string): T | null {
  try {
    const raw = deviceStorage().getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) deviceStorage().removeItem(key);
    else deviceStorage().setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked (private mode): the server copy is still saved set by set.
  }
}

export function writeActive(value: ActiveWorkout | null) {
  write(ACTIVE_KEY, value);
  window.dispatchEvent(new Event(EVENT));
}

export function readDraft(id: string): Draft {
  return read<Draft>(draftKey(id)) ?? {};
}

export function writeDraft(id: string, draft: Draft) {
  write(draftKey(id), draft);
}

export function clearDraft(id: string) {
  write(draftKey(id), null);
}

// For useSyncExternalStore: the snapshot is cached by its raw text, so React sees the same object until it changes.
let lastRaw: string | null = null;
let lastValue: ActiveWorkout | null = null;

export function activeSnapshot(): ActiveWorkout | null {
  let raw: string | null = null;
  try {
    raw = deviceStorage().getItem(ACTIVE_KEY);
  } catch {
    raw = null;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    try {
      lastValue = raw ? (JSON.parse(raw) as ActiveWorkout) : null;
    } catch {
      lastValue = null;
    }
  }
  return lastValue;
}

export function subscribeActive(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

export function loggerHref(active: Pick<ActiveWorkout, 'id' | 'date' | 'guided'>): string {
  return `/app/workouts/${active.id}/log?date=${active.date}${active.guided ? '&mode=guided' : ''}`;
}

// A short beep twice, for the end of a rest. The audio context is made on a tap (browsers allow sound only after one).
export function makeBeeper(): { unlock: () => void; beep: () => void } {
  let context: AudioContext | null = null;
  return {
    unlock() {
      if (context) {
        void context.resume();
        return;
      }
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) context = new Ctor();
    },
    beep() {
      if (!context) return;
      for (const offset of [0, 0.25]) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 880;
        const start = context.currentTime + offset;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.2);
      }
    },
  };
}
