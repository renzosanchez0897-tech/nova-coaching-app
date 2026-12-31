// Readiness, as pure rules over rows the page has already read. Nothing here writes, and nothing here sends a message.
// Three parts: the checklist before any client gets access, the readiness of each client, and the switch-over state
// (who has joined and who has checked in). The owner's choices are in account_settings.

export const INTAKE_DECISIONS = ['repeat', 'shorter', 'none'] as const;
export type IntakeDecision = (typeof INTAKE_DECISIONS)[number];

export const INTAKE_DECISION_LABELS: Record<IntakeDecision, string> = {
  repeat: 'Existing clients fill in the intake again',
  shorter: 'Existing clients fill in a shorter intake',
  none: 'No intake for existing clients',
};

export const APP_NAME_MAX = 40;
export const WELCOME_MAX = 2000;

export type AccountSettings = {
  app_name: string | null;
  welcome_message: string | null;
  intake_decision: string | null;
};

export function isIntakeDecision(value: unknown): value is IntakeDecision {
  return typeof value === 'string' && (INTAKE_DECISIONS as readonly string[]).includes(value);
}

// The checklist. "Done" means the thing exists: an active check-in form with a question, the owner's choice recorded,
// and the owner's text written. The daily habits form is optional and does not hold up readiness.
export type ChecklistKey = 'check_in_form' | 'habits_form' | 'intake' | 'welcome' | 'branding';

export type ChecklistItem = { key: ChecklistKey; label: string; done: boolean; optional: boolean };

export function readinessChecklist(input: {
  checkInQuestions: number;
  habitQuestions: number;
  settings: AccountSettings | null;
}): ChecklistItem[] {
  const settings = input.settings;
  return [
    { key: 'check_in_form', label: 'Check-in form, with at least one question', done: input.checkInQuestions > 0, optional: false },
    {
      key: 'habits_form',
      label: 'Daily habits form (only if you track something every day)',
      done: input.habitQuestions > 0,
      optional: true,
    },
    { key: 'intake', label: 'Intake decision for existing clients', done: isIntakeDecision(settings?.intake_decision), optional: false },
    { key: 'welcome', label: 'Welcome message', done: (settings?.welcome_message ?? '').trim() !== '', optional: false },
    { key: 'branding', label: 'App name', done: (settings?.app_name ?? '').trim() !== '', optional: false },
  ];
}

// Ready when every item that is not optional is done.
export function readyForClients(items: ChecklistItem[]): boolean {
  return items.every((item) => item.optional || item.done);
}

export type ClientReadinessInput = {
  birthDate: string | null;
  needsDob: boolean;
  startDate: string | null;
  goal: string | null;
  checkInDay: string | null;
  // Imported rows for this client: check-ins, weights, programs and meal plans.
  importedRows: number;
  workoutAssignments: number;
  currentNutritionPlans: number;
};

export type ClientReadiness = {
  detailsComplete: boolean;
  checkInDaySet: boolean;
  historyImported: boolean;
  plansLive: boolean;
};

export function clientReadiness(input: ClientReadinessInput): ClientReadiness {
  return {
    // The birth date is complete when it is set and the client has not been asked for it again.
    detailsComplete: input.birthDate !== null && !input.needsDob && input.startDate !== null && (input.goal ?? '').trim() !== '',
    checkInDaySet: (input.checkInDay ?? '').trim() !== '',
    historyImported: input.importedRows > 0,
    plansLive: input.workoutAssignments > 0 || input.currentNutritionPlans > 0,
  };
}

export type SwitchOverInput = { status: string; joinedAt: string | null; firstCheckInAt: string | null };

// A client has joined once the join code has been used: the status turns active.
export function switchOver(input: SwitchOverInput): { joined: boolean; joinedAt: string | null; firstCheckInAt: string | null } {
  return {
    joined: input.status === 'active',
    joinedAt: input.joinedAt,
    firstCheckInAt: input.firstCheckInAt,
  };
}

// The owner's text and choice, checked before they are saved. Blank text is stored as no value.
export type SettingsInput = { app_name: string; welcome_message: string; intake_decision: string };

export function settingsErrors(input: SettingsInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.app_name.length > APP_NAME_MAX) errors.app_name = `Keep the app name to ${APP_NAME_MAX} characters.`;
  if (input.welcome_message.length > WELCOME_MAX) errors.welcome_message = `Keep the welcome message to ${WELCOME_MAX} characters.`;
  if (input.intake_decision !== '' && !isIntakeDecision(input.intake_decision)) errors.intake_decision = 'Choose one of the options.';
  return errors;
}

export function cleanSettings(input: SettingsInput): { app_name: string | null; welcome_message: string | null; intake_decision: IntakeDecision | null } {
  return {
    app_name: input.app_name.trim() === '' ? null : input.app_name.trim(),
    welcome_message: input.welcome_message.trim() === '' ? null : input.welcome_message.trim(),
    intake_decision: isIntakeDecision(input.intake_decision) ? input.intake_decision : null,
  };
}

// Everything the readiness page shows, built from the rows it read. A read that failed is passed as null by the page.
export type ReadinessRows = {
  forms: { id: string; type: string }[];
  questions: { form_id: string }[];
  settings: AccountSettings | null;
  clients: {
    id: string;
    name: string;
    status: string;
    joined_at: string | null;
    birth_date: string | null;
    needs_dob: boolean;
    start_date: string | null;
    goal: string | null;
    checkin_day: string | null;
  }[];
  imported: { client_id: string }[];
  assignments: { client_id: string }[];
  nutritionPlans: { client_id: string }[];
  checkIns: { client_id: string; submitted_at: string }[];
};

export type ReadinessModel = {
  checklist: ChecklistItem[];
  ready: boolean;
  clients: { id: string; name: string; readiness: ClientReadiness; switchOver: ReturnType<typeof switchOver> }[];
  clientCount: number;
  joinedCount: number;
  checkedInCount: number;
};

function countBy(rows: { client_id: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.client_id, (counts.get(row.client_id) ?? 0) + 1);
  return counts;
}

export function readinessModel(rows: ReadinessRows): ReadinessModel {
  const questionsByForm = countBy(rows.questions.map((row) => ({ client_id: row.form_id })));
  const questionsOf = (type: string) =>
    rows.forms.filter((form) => form.type === type).reduce((total, form) => total + (questionsByForm.get(form.id) ?? 0), 0);

  const checklist = readinessChecklist({
    checkInQuestions: questionsOf('check_in'),
    habitQuestions: questionsOf('daily_habits'),
    settings: rows.settings,
  });

  const imported = countBy(rows.imported);
  const assignments = countBy(rows.assignments);
  const nutrition = countBy(rows.nutritionPlans);
  const firstCheckIn = new Map<string, string>();
  for (const checkIn of rows.checkIns) {
    const known = firstCheckIn.get(checkIn.client_id);
    if (known === undefined || checkIn.submitted_at < known) firstCheckIn.set(checkIn.client_id, checkIn.submitted_at);
  }

  const clients = rows.clients.map((client) => ({
    id: client.id,
    name: client.name,
    readiness: clientReadiness({
      birthDate: client.birth_date,
      needsDob: client.needs_dob,
      startDate: client.start_date,
      goal: client.goal,
      checkInDay: client.checkin_day,
      importedRows: imported.get(client.id) ?? 0,
      workoutAssignments: assignments.get(client.id) ?? 0,
      currentNutritionPlans: nutrition.get(client.id) ?? 0,
    }),
    switchOver: switchOver({
      status: client.status,
      joinedAt: client.joined_at,
      firstCheckInAt: firstCheckIn.get(client.id) ?? null,
    }),
  }));

  return {
    checklist,
    ready: readyForClients(checklist),
    clients,
    clientCount: clients.length,
    joinedCount: clients.filter((client) => client.switchOver.joined).length,
    checkedInCount: clients.filter((client) => client.switchOver.firstCheckInAt !== null).length,
  };
}
