// The role a coach has in the tool registry: the owner, or a coach on the team. Kept in one place for the web and MCP.
export function isOwnerRole(isOwner: boolean): boolean {
  return isOwner === true;
}
