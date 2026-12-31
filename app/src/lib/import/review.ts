import type { CreatedExercise, DataType, FileProblem, ImportIssue, ImportPlan, MatchCounts, PhotoCount, TypeCount, UnsupportedItem } from './types';

// The dry run in plain terms: what the coach reviews before the import runs, and the rules for ticking boxes.

export type DryRunSummary = {
  canApply: boolean;
  // Exercises and foods: how many matched the library, how many were created, and how many were kept as text.
  matching: MatchCounts;
  fileProblems: FileProblem[];
  counts: Record<DataType, TypeCount>;
  clients: { new: number; matched: number };
  issues: ImportIssue[];
  // Rows that conflict on email. They cannot be ticked through: they are not imported.
  conflicts: { row: number; externalId: string }[];
  // Clients under 18. Each needs its box ticked to be imported.
  under18: { row: number; externalId: string; allowed: boolean }[];
  missingExercises: CreatedExercise[];
  unsupported: UnsupportedItem[];
  photos: PhotoCount;
};

export function summarizePlan(plan: ImportPlan): DryRunSummary {
  const conflicts: { row: number; externalId: string }[] = [];
  const under18: { row: number; externalId: string; allowed: boolean }[] = [];
  const seenUnder18 = new Set<string>();
  for (const item of plan.issues) {
    if (item.row === null || item.externalId === undefined) continue;
    if (item.code === 'email_conflict') conflicts.push({ row: item.row, externalId: item.externalId });
    if ((item.code === 'under_minimum' || item.code === 'under_18_override') && !seenUnder18.has(item.externalId)) {
      seenUnder18.add(item.externalId);
      under18.push({ row: item.row, externalId: item.externalId, allowed: item.code === 'under_18_override' });
    }
  }
  return {
    canApply: plan.canApply,
    matching: plan.matching,
    fileProblems: plan.fileProblems,
    counts: plan.counts,
    clients: plan.clients,
    issues: plan.issues,
    conflicts,
    under18,
    // Each name with the group it is stored with, from the plan's own rows.
    missingExercises: plan.exercisesToCreate.flatMap((name) => {
      const item = plan.payload.exercises.find((row) => row.name === name);
      return item ? [{ name, muscle_group: item.muscle_group }] : [];
    }),
    unsupported: plan.unsupported,
    photos: plan.photos,
  };
}

// The rules before a run. An empty list means the run may go ahead. Conflicts cannot be ticked through. Only a client
// flagged under 18 can be ticked. The consent box must be ticked.
export function reviewProblems(summary: DryRunSummary, input: { allowed: readonly string[]; consentTicked: boolean }): string[] {
  const problems: string[] = [];
  if (!summary.canApply) problems.push('The file has problems. Fix them and check it again.');
  if (!input.consentTicked) problems.push('Tick the box that confirms the consent before the import runs.');
  const conflictIds = new Set(summary.conflicts.map((conflict) => conflict.externalId));
  const under18Ids = new Set(summary.under18.map((client) => client.externalId));
  for (const id of input.allowed) {
    if (conflictIds.has(id)) problems.push('A conflict cannot be imported. Fix the email in the file, or the existing client, and check again.');
    else if (!under18Ids.has(id)) problems.push('Only a client flagged under 18 can be ticked here.');
  }
  return [...new Set(problems)];
}
