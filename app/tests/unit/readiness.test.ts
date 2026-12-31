import { describe, expect, it } from 'vitest';
import {
  APP_NAME_MAX,
  cleanSettings,
  clientReadiness,
  INTAKE_DECISIONS,
  isIntakeDecision,
  readinessChecklist,
  readinessModel,
  readyForClients,
  settingsErrors,
  switchOver,
  WELCOME_MAX,
  type ReadinessRows,
} from '@/lib/readiness';

const DONE = { app_name: 'Coach Co', welcome_message: 'Welcome aboard', intake_decision: 'none' };

describe('the checklist', () => {
  it('is all done when the forms and the owner settings exist', () => {
    const items = readinessChecklist({ checkInQuestions: 3, habitQuestions: 2, settings: DONE });
    expect(items.every((item) => item.done)).toBe(true);
    expect(readyForClients(items)).toBe(true);
  });

  it('is not ready with no check-in form, and nothing set', () => {
    const items = readinessChecklist({ checkInQuestions: 0, habitQuestions: 0, settings: null });
    expect(items.map((item) => [item.key, item.done])).toEqual([
      ['check_in_form', false],
      ['habits_form', false],
      ['intake', false],
      ['welcome', false],
      ['branding', false],
    ]);
    expect(readyForClients(items)).toBe(false);
  });

  it('does not hold readiness up for the optional daily habits form', () => {
    const items = readinessChecklist({ checkInQuestions: 1, habitQuestions: 0, settings: DONE });
    expect(items.find((item) => item.key === 'habits_form')).toMatchObject({ done: false, optional: true });
    expect(readyForClients(items)).toBe(true);
  });

  it('counts a blank welcome message or app name as not done', () => {
    const items = readinessChecklist({ checkInQuestions: 1, habitQuestions: 0, settings: { ...DONE, welcome_message: '   ', app_name: '' } });
    expect(items.find((item) => item.key === 'welcome')?.done).toBe(false);
    expect(items.find((item) => item.key === 'branding')?.done).toBe(false);
    expect(readyForClients(items)).toBe(false);
  });

  it('does not count an intake decision that is not one of the options', () => {
    const items = readinessChecklist({ checkInQuestions: 1, habitQuestions: 0, settings: { ...DONE, intake_decision: 'maybe' } });
    expect(items.find((item) => item.key === 'intake')?.done).toBe(false);
  });
});

describe('the intake choice and the owner text', () => {
  it('knows the three decisions', () => {
    expect(INTAKE_DECISIONS).toEqual(['repeat', 'shorter', 'none']);
    expect(isIntakeDecision('shorter')).toBe(true);
    expect(isIntakeDecision('longer')).toBe(false);
    expect(isIntakeDecision(null)).toBe(false);
  });

  it('refuses an app name or welcome message that is too long, and an unknown decision', () => {
    expect(settingsErrors({ app_name: 'x'.repeat(APP_NAME_MAX + 1), welcome_message: '', intake_decision: '' })).toEqual({
      app_name: `Keep the app name to ${APP_NAME_MAX} characters.`,
    });
    expect(settingsErrors({ app_name: '', welcome_message: 'y'.repeat(WELCOME_MAX + 1), intake_decision: '' })).toEqual({
      welcome_message: `Keep the welcome message to ${WELCOME_MAX} characters.`,
    });
    expect(settingsErrors({ app_name: '', welcome_message: '', intake_decision: 'longer' })).toEqual({
      intake_decision: 'Choose one of the options.',
    });
  });

  it('accepts a blank intake choice, which means not yet chosen', () => {
    expect(settingsErrors({ app_name: '', welcome_message: '', intake_decision: '' })).toEqual({});
  });

  it('trims the text, stores blanks as no value, and keeps only a known decision', () => {
    expect(cleanSettings({ app_name: '  Coach Co  ', welcome_message: '   ', intake_decision: 'repeat' })).toEqual({
      app_name: 'Coach Co',
      welcome_message: null,
      intake_decision: 'repeat',
    });
    expect(cleanSettings({ app_name: '', welcome_message: 'Hi', intake_decision: 'bogus' })).toEqual({
      app_name: null,
      welcome_message: 'Hi',
      intake_decision: null,
    });
  });
});

describe('a client’s readiness', () => {
  const READY = {
    birthDate: '1990-04-12',
    needsDob: false,
    startDate: '2026-09-01',
    goal: 'Build strength',
    checkInDay: 'mon',
    importedRows: 4,
    workoutAssignments: 1,
    currentNutritionPlans: 0,
  };

  it('is complete when the birth date, start date and goal are set, and nothing is still needed', () => {
    expect(clientReadiness(READY)).toEqual({ detailsComplete: true, checkInDaySet: true, historyImported: true, plansLive: true });
  });

  it('is not complete while the birth date is missing or the client was asked for it again', () => {
    expect(clientReadiness({ ...READY, birthDate: null }).detailsComplete).toBe(false);
    expect(clientReadiness({ ...READY, needsDob: true }).detailsComplete).toBe(false);
    expect(clientReadiness({ ...READY, goal: '  ' }).detailsComplete).toBe(false);
    expect(clientReadiness({ ...READY, startDate: null }).detailsComplete).toBe(false);
  });

  it('needs a check-in day that is not blank', () => {
    expect(clientReadiness({ ...READY, checkInDay: null }).checkInDaySet).toBe(false);
    expect(clientReadiness({ ...READY, checkInDay: ' ' }).checkInDaySet).toBe(false);
  });

  it('counts history as imported only when some imported rows exist', () => {
    expect(clientReadiness({ ...READY, importedRows: 0 }).historyImported).toBe(false);
  });

  it('has plans live with a workout assignment or a current nutrition plan', () => {
    expect(clientReadiness({ ...READY, workoutAssignments: 0, currentNutritionPlans: 0 }).plansLive).toBe(false);
    expect(clientReadiness({ ...READY, workoutAssignments: 0, currentNutritionPlans: 1 }).plansLive).toBe(true);
  });
});

describe('the switch-over state', () => {
  it('has joined only when the status is active', () => {
    expect(switchOver({ status: 'active', joinedAt: '2026-11-01T10:00:00Z', firstCheckInAt: null }).joined).toBe(true);
    expect(switchOver({ status: 'invited', joinedAt: null, firstCheckInAt: null }).joined).toBe(false);
    expect(switchOver({ status: 'imported', joinedAt: null, firstCheckInAt: null }).joined).toBe(false);
  });

  it('keeps the join and first check-in times as they are', () => {
    expect(switchOver({ status: 'active', joinedAt: '2026-11-01T10:00:00Z', firstCheckInAt: '2026-11-07T18:00:00Z' })).toEqual({
      joined: true,
      joinedAt: '2026-11-01T10:00:00Z',
      firstCheckInAt: '2026-11-07T18:00:00Z',
    });
  });
});

describe('the readiness model', () => {
  const rows: ReadinessRows = {
    forms: [
      { id: 'f-check', type: 'check_in' },
      { id: 'f-habits', type: 'daily_habits' },
      { id: 'f-old', type: 'check_in' },
    ],
    questions: [{ form_id: 'f-check' }, { form_id: 'f-check' }, { form_id: 'f-habits' }],
    settings: DONE,
    clients: [
      {
        id: 'c1',
        name: 'Alpha',
        status: 'active',
        joined_at: '2026-11-01T10:00:00Z',
        birth_date: '1990-04-12',
        needs_dob: false,
        start_date: '2026-09-01',
        goal: 'Strength',
        checkin_day: 'mon',
      },
      {
        id: 'c2',
        name: 'Beta',
        status: 'imported',
        joined_at: null,
        birth_date: null,
        needs_dob: true,
        start_date: null,
        goal: null,
        checkin_day: null,
      },
    ],
    imported: [{ client_id: 'c1' }, { client_id: 'c1' }, { client_id: 'c2' }],
    assignments: [{ client_id: 'c1' }],
    nutritionPlans: [],
    checkIns: [
      { client_id: 'c1', submitted_at: '2026-11-08T18:00:00Z' },
      { client_id: 'c1', submitted_at: '2026-11-07T18:00:00Z' },
    ],
  };

  it('counts the questions of the forms by their type, and is ready when those are set', () => {
    const model = readinessModel(rows);
    expect(model.checklist.find((item) => item.key === 'check_in_form')?.done).toBe(true);
    expect(model.checklist.find((item) => item.key === 'habits_form')?.done).toBe(true);
    expect(model.ready).toBe(true);
  });

  it('lists each client with their readiness and switch-over state', () => {
    const model = readinessModel(rows);
    expect(model.clients[0]).toMatchObject({
      name: 'Alpha',
      readiness: { detailsComplete: true, checkInDaySet: true, historyImported: true, plansLive: true },
      switchOver: { joined: true, firstCheckInAt: '2026-11-07T18:00:00Z' },
    });
    expect(model.clients[1]).toMatchObject({
      name: 'Beta',
      readiness: { detailsComplete: false, checkInDaySet: false, historyImported: true, plansLive: false },
      switchOver: { joined: false, firstCheckInAt: null },
    });
  });

  it('counts who has joined and who has checked in', () => {
    const model = readinessModel(rows);
    expect(model).toMatchObject({ clientCount: 2, joinedCount: 1, checkedInCount: 1 });
  });

  it('is not ready when the check-in form has no questions, even if the form exists', () => {
    const model = readinessModel({ ...rows, questions: [{ form_id: 'f-habits' }] });
    expect(model.checklist.find((item) => item.key === 'check_in_form')?.done).toBe(false);
    expect(model.ready).toBe(false);
  });
});
