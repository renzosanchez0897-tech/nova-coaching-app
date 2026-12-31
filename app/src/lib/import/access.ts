// Who may import. Only the account owner: an active membership with role owner. Coaches on the team cannot import.
// Every import action and the command-line import check this before anything else.

export type ImportViewer = { role: 'coach' | 'client' | 'none'; isOwner: boolean } | null;

export type ImportAccess = { ok: true } | { ok: false; code: 'not_a_coach' | 'owner_only' };

export const OWNER_ONLY_MESSAGE = 'Only the account owner can import.';

export function canUseImport(viewer: ImportViewer): ImportAccess {
  if (!viewer || viewer.role !== 'coach') return { ok: false, code: 'not_a_coach' };
  if (!viewer.isOwner) return { ok: false, code: 'owner_only' };
  return { ok: true };
}
