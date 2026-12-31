// The first word of a name for the sidebar greeting. The first usable name wins, in the order given.
// A name is skipped when it is empty, when it is an email address, or when it is only the part of the signed-in email
// before the @. The app stores that part as a placeholder name when nobody has given a name, so it is never shown.
export function greetingFirstName(names: unknown[], email: string | null | undefined): string | null {
  const emailName = (email ?? '').split('@')[0].trim().toLowerCase();
  for (const raw of names) {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (name === '' || name.includes('@') || name.toLowerCase() === emailName) continue;
    const first = name.split(/\s+/)[0];
    return first.charAt(0).toUpperCase() + first.slice(1);
  }
  return null;
}
