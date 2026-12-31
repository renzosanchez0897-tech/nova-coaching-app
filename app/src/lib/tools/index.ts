import { createRegistry } from './registry';
import { getClient, getClientNotes, getClientSummary, getInstructions, listClients, listGoals } from './clients';
import { searchApp } from './help';
import {
  addClientNote,
  listPhases,
  setClientPhase,
  setClientTags,
  setIntakeProfileField,
  updateClientNote,
  setClientStepGoal,
  setClientCheckIns,
  setClientDailyLogTrackers,
  updateClientProfile,
  updateInstructions,
  updatePhase,
  upsertGoal,
} from './workspace';

// Every tool the app has. The web pages, the ⌘K search and the MCP server all read this list.
export const TOOLS = [
  listClients,
  getClient,
  getClientSummary,
  listGoals,
  getClientNotes,
  getInstructions,
  listPhases,
  upsertGoal,
  addClientNote,
  updateClientNote,
  updateInstructions,
  setClientTags,
  updateClientProfile,
  setClientStepGoal,
  setClientCheckIns,
  setClientDailyLogTrackers,
  setClientPhase,
  updatePhase,
  setIntakeProfileField,
  searchApp,
];

export const registry = createRegistry(TOOLS);

export { buildToolContext } from './context';
export type { ToolContext, ToolDef, ToolOutcome } from './types';
