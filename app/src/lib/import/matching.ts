// How the importer matches a name to the library. Two names match when they are equal after the spaces at their ends
// are removed, their inner runs of spaces are made one, and the letters are lower case. Exercises match the starter
// library and this account's own library. Foods match the food library: that table is shared, so it has no account.
export function matchKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

// The name kept for a new row: the spaces at its ends removed, and its inner runs of spaces made one.
export function tidyName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}
