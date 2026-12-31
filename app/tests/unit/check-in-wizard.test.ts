import { describe, expect, it } from 'vitest';
import {
  checkInAnswers,
  checkInFromAnswers,
  checkInSummary,
  cmFromDisplay,
  coachNumberText,
  emptyCheckIn,
  keyedQuestions,
  kgFromDisplay,
  parseCheckInValues,
  WIZARD_KEYS,
  type KeyedQuestion,
  type Units,
} from '@/lib/check-in-wizard';
import { dailyAnswers, dailyFromAnswers, dailySummary, DAILY_KEYS, emptyDaily, parseDailyValues, trackerList } from '@/lib/daily-log-trackers';
import { checkInStatus, dueAfter, firstDueOn } from '@/lib/clients/schedule';
import { checkInSchedule, nextCheckIn } from '@/lib/client-home';

const q = (key: string, type: string, extra: Partial<KeyedQuestion> = {}): KeyedQuestion => ({
  id: `q-${key}`,
  type,
  label: key,
  options: [],
  min: null,
  max: null,
  config: { key },
  ...extra,
});

const WIZARD: KeyedQuestion[] = [
  q('weight', 'number', { min: 20, max: 500 }),
  ...['energy', 'sleep_quality', 'stress', 'digestion', 'recovery'].map((key) => q(key, 'scale', { min: 1, max: 10 })),
  q('sleep_hours', 'number', { min: 0, max: 12 }),
  q('symptoms', 'multiple_choice', { options: ['Bloating', 'Fatigue'] }),
  q('workout', 'short_text'),
  q('meal_plan', 'single_choice', { options: ['Fully', 'Mostly', 'Partly', 'Not following a plan'] }),
  q('photos', 'photo', { options: ['Front', 'Side', 'Back', 'Misc'] }),
  ...['waist', 'hips', 'chest'].map((key) => q(key, 'number', { min: 20, max: 300 })),
  ...['arms', 'legs'].map((key) => q(key, 'number', { min: 10, max: 150 })),
  q('notes', 'text'),
];
const questions = keyedQuestions(WIZARD, WIZARD_KEYS)!;
const LB: Units = { weight: 'lb', body: 'in' };
const KG: Units = { weight: 'kg', body: 'cm' };

describe('keyedQuestions', () => {
  it('maps every key, and is null for a form without them (a coach form)', () => {
    expect(questions.weight.id).toBe('q-weight');
    expect(keyedQuestions(WIZARD.slice(1), WIZARD_KEYS)).toBeNull();
    expect(keyedQuestions([{ ...WIZARD[0], config: {} }], ['weight'])).toBeNull();
  });
});

describe('units', () => {
  it('stores pounds and inches as kg and cm that come back as the same number', () => {
    expect(kgFromDisplay(165, 'lb')).toBe(74.84);
    expect(kgFromDisplay(72.5, 'kg')).toBe(72.5);
    expect(cmFromDisplay(33.5, 'in')).toBe(85.09);
    const values = { ...emptyCheckIn(), weight: '165', measurements: { ...emptyCheckIn().measurements, waist: '33.5' } };
    const saved = checkInAnswers(values, questions, LB);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const rows = Object.entries(saved.answers).map(([question_id, value]) => ({
      question_id,
      value_number: typeof value === 'number' ? value : null,
      value_text: typeof value === 'string' ? value : null,
      value_json: typeof value === 'object' ? value : null,
    }));
    const back = checkInFromAnswers(rows, questions, LB);
    expect(back.weight).toBe('165');
    expect(back.measurements.waist).toBe('33.5');
  });
});

describe('checkInAnswers', () => {
  it('sends the sliders, sleep and only the answers given', () => {
    const result = checkInAnswers({ ...emptyCheckIn(), symptoms: ['Fatigue'], mealPlan: 'Mostly', notes: '  Good week  ' }, questions, KG);
    expect(result).toEqual({
      ok: true,
      answers: {
        'q-energy': 5,
        'q-sleep_quality': 5,
        'q-stress': 5,
        'q-digestion': 5,
        'q-recovery': 5,
        'q-sleep_hours': 7,
        'q-symptoms': ['Fatigue'],
        'q-meal_plan': 'Mostly',
        'q-notes': 'Good week',
      },
    });
  });

  it('refuses a weight out of range in the client unit, a half score, odd sleep and unknown options', () => {
    const values = parseCheckInValues({
      weight: '20',
      scales: { energy: 7.5, sleep_quality: 5, stress: 5, digestion: 5, recovery: 5 },
      sleepHours: 7.25,
      symptoms: ['Flu'],
      mealPlan: 'Always',
    });
    const result = checkInAnswers(values, questions, LB);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.weight).toBe('Enter a weight from 45 to 1102 lb.');
    expect(Object.keys(result.errors).sort()).toEqual(['energy', 'meal_plan', 'sleep_hours', 'symptoms', 'weight']);
  });

  it('takes one photo per spot', () => {
    const two = checkInAnswers({ ...emptyCheckIn(), photos: [{ slot: 'Front', path: 'a' }, { slot: 'Front', path: 'b' }] }, questions, KG);
    expect(two.ok).toBe(false);
    const fine = checkInAnswers({ ...emptyCheckIn(), photos: [{ slot: 'Side', path: 'a' }] }, questions, KG);
    expect(fine.ok && fine.answers['q-photos']).toEqual([{ slot: 'Side', path: 'a' }]);
  });

  it('reads junk from the browser as empty values', () => {
    const values = parseCheckInValues({ weight: 5, scales: 'x', photos: [1, { slot: 'Back', path: 'p' }], notes: ['x'] });
    expect(values.weight).toBe('');
    expect(Number.isNaN(values.scales.energy)).toBe(true);
    expect(values.photos).toEqual([{ slot: 'Back', path: 'p' }]);
    expect(values.notes).toBe('');
  });

  it('writes the one-line summary', () => {
    expect(checkInSummary({ ...emptyCheckIn(), weight: '165', sleepHours: 7.5 }, LB)).toBe('Energy 5/10 · Sleep 7.5h · Stress 5/10 · 165 lb');
  });
});

describe('Daily Log trackers', () => {
  const daily = keyedQuestions(
    [
      q('weight', 'number', { min: 20, max: 500 }),
      q('sleep', 'number', { min: 0, max: 24 }),
      q('energy', 'rating', { min: 1, max: 10 }),
      q('mood', 'rating', { min: 1, max: 10 }),
      q('notes', 'long_text'),
      q('hrv', 'number', { min: 1, max: 300 }),
      q('workout', 'short_text'),
      q('meal_plan', 'single_choice', { options: ['Fully', 'Mostly'] }),
    ],
    DAILY_KEYS,
  )!;

  it('keeps the trackers in a fixed order and drops unknown ones', () => {
    expect(trackerList(['meals', 'weight', 'steps'])).toEqual(['weight', 'meals']);
    expect(trackerList(null)).toHaveLength(9);
  });

  it('sends only the trackers the coach turned on, and the notes', () => {
    const values = { ...emptyDaily(), weight: '150', hrv: '55', energy: 7, notes: 'Tired' };
    const result = dailyAnswers(values, daily, 'lb', ['hrv', 'energy']);
    expect(result).toEqual({ ok: true, answers: { 'q-hrv': 55, 'q-energy': 7, 'q-notes': 'Tired' } });
  });

  it('refuses an HRV out of range', () => {
    const result = dailyAnswers({ ...emptyDaily(), hrv: '900' }, daily, 'kg', ['hrv']);
    expect(result.ok).toBe(false);
  });

  it('reads saved answers back in the client unit and sums them up', () => {
    const values = dailyFromAnswers(
      [
        { question_id: 'q-weight', value_number: '68.04', value_text: null, value_json: null },
        { question_id: 'q-hrv', value_number: 55, value_text: null, value_json: null },
        { question_id: 'q-workout', value_number: null, value_text: 'Upper A', value_json: null },
      ],
      daily,
      'lb',
    );
    expect(dailySummary(values, 'lb')).toBe('150 lb · HRV 55 ms · Upper A');
    expect(dailySummary(parseDailyValues({ notes: 'x' }), 'lb')).toBe('Notes only');
  });
});

describe('schedule with a start date and No check-ins', () => {
  it('finds the first check-in day on or after the start date', () => {
    expect(firstDueOn('2026-12-09', 'fri')).toBe('2026-12-11'); // a Wednesday start, Friday check-ins
    expect(firstDueOn('2026-12-12', 'fri')).toBe('2026-12-18'); // Friday already gone that week
  });

  it('is due from the start date until a check-in comes after it', () => {
    expect(dueAfter(null, 'mon', 2, '2026-12-14')).toBe('2026-12-14');
    expect(dueAfter('2026-12-01', 'mon', 2, '2026-12-14')).toBe('2026-12-14');
    expect(dueAfter('2026-12-14', 'mon', 2, '2026-12-14')).toBe('2026-12-28');
    expect(dueAfter(null, 'mon', 2, null)).toBeNull();
  });

  it('shows off when check-ins are off, and on time before the start', () => {
    expect(checkInStatus({ day: 'mon', everyWeeks: 1, lastCheckIn: null, today: '2026-12-10', enabled: false }).state).toBe('off');
    expect(checkInStatus({ day: 'mon', everyWeeks: 1, lastCheckIn: null, today: '2026-12-10', startOn: '2026-12-14' })).toEqual({
      state: 'on_time',
      dueOn: '2026-12-14',
      lastCheckIn: null,
    });
  });

  it("puts the client's next check-in on the start date", () => {
    const schedule = checkInSchedule('mon', 1, '2026-12-21')!;
    expect(nextCheckIn(schedule, '2026-12-10', null).dueOn).toBe('2026-12-21');
    expect(nextCheckIn(schedule, '2026-12-10', null).dueNow).toBe(false);
  });
});

describe('coachNumberText', () => {
  it('shows weight and measurements in the account units, scores out of their maximum', () => {
    expect(coachNumberText(74.84, { type: 'number', unit: 'kg', max: 500, key: 'weight' }, 'lb')).toBe('165 lb');
    expect(coachNumberText(85.09, { type: 'number', unit: 'cm', max: 300, key: 'waist' }, 'lb')).toBe('33.5 in');
    expect(coachNumberText(85.09, { type: 'number', unit: 'cm', max: 300, key: 'waist' }, 'kg')).toBe('85.1 cm');
    expect(coachNumberText(7, { type: 'scale', unit: null, max: 10, key: 'energy' }, 'kg')).toBe('7/10');
    expect(coachNumberText(4, { type: 'rating', unit: null, max: 5, key: null }, 'kg')).toBe('4/5');
    expect(coachNumberText(7.5, { type: 'number', unit: 'hours', max: 12, key: 'sleep_hours' }, 'kg')).toBe('7.5 hours');
  });
});
