// Deleting a client needs the client's name typed exactly. The typed text is not trimmed and not
// case-folded, so 'Client One ' and 'client one' do not confirm 'Client One'. An empty name never confirms.
export function nameConfirmed(clientName: string, typedName: string): boolean {
  return clientName !== '' && typedName === clientName;
}
