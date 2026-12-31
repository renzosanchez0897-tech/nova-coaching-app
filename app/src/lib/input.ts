const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function readString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

// A whole number with no sign and no decimal point. Returns null if the text is not one.
export function parseWhole(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  return Number(value);
}

// An unsigned decimal with at most maxDecimals digits after the point. Returns null if it does not match.
export function parseDecimal(value: string, maxDecimals: number): number | null {
  const pattern = new RegExp(`^\\d+(\\.\\d{1,${maxDecimals}})?$`);
  if (!pattern.test(value)) return null;
  return Number(value);
}

// Only allow in-app paths (starting with a single slash) as the destination after sign-in.
export function safeNextPath(value: string | null | undefined, fallback = '/'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  return value;
}
