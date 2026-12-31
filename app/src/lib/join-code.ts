// Join codes: 8 characters from a 32-character alphabet with no 0, O, 1 or I.
// 256 is a multiple of 32, so taking each random byte modulo 32 gives every character equal odds.
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_LENGTH = 8;

const JOIN_CODE_PATTERN = new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`);

export function generateJoinCode(
  fillRandomBytes: (bytes: Uint8Array) => Uint8Array = (bytes) => globalThis.crypto.getRandomValues(bytes),
): string {
  const bytes = fillRandomBytes(new Uint8Array(JOIN_CODE_LENGTH));
  let code = '';
  for (const byte of bytes) {
    code += JOIN_CODE_ALPHABET[byte % JOIN_CODE_ALPHABET.length];
  }
  return code;
}

// Trimmed and case-insensitive, as the Join screen promises.
export function normalizeJoinCode(input: string): string {
  return input.trim().toUpperCase();
}

export function isValidJoinCode(code: string): boolean {
  return JOIN_CODE_PATTERN.test(code);
}

// The link in a client's invite email. The code sits after the #, a part browsers never send, so it stays out of server logs.
export function joinLink(origin: string, code: string): string {
  return `${origin}/sign-in#join=${code}`;
}

// The code from that link, or blank when there is none.
export function joinCodeFromHash(hash: string): string {
  const code = normalizeJoinCode(/^#join=([^&]*)/.exec(hash)?.[1] ?? '');
  return isValidJoinCode(code) ? code : '';
}
