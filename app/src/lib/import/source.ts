// The rule for the import name, shared by the Import page and the command-line import.
export const SOURCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/;

export const SOURCE_MESSAGE = 'Give the import a name of letters, digits, spaces, dots, dashes or underscores.';

// The problem with an import name, or null when the name is allowed. The name is trimmed first.
export function sourceProblem(name: string): string | null {
  return SOURCE_PATTERN.test(name.trim()) ? null : SOURCE_MESSAGE;
}
