import { describe, expect, it } from 'vitest';
import { EDIT_WINDOW_MS, MESSAGE_BODY_MAX, isWithinEditWindow, messageLength, validateMessageBody } from '@/lib/messages';

describe('message body', () => {
  it('is required: a blank or spaces-only body is refused', () => {
    expect(validateMessageBody('')).toBe('Write a message first.');
    expect(validateMessageBody('   \n  ')).toBe('Write a message first.');
  });

  it('accepts one character and exactly 5000, and refuses 5001', () => {
    expect(validateMessageBody('a')).toBeNull();
    expect(validateMessageBody('a'.repeat(MESSAGE_BODY_MAX))).toBeNull();
    expect(validateMessageBody('a'.repeat(MESSAGE_BODY_MAX + 1))).toBe('Keep the message to 5000 characters.');
  });

  it('counts characters, not UTF-16 units: 2500 emoji are 2500 characters and fit', () => {
    const emoji = '\u{1F600}'.repeat(2500);
    expect(emoji.length).toBe(5000);
    expect(messageLength(emoji)).toBe(2500);
    expect(validateMessageBody('\u{1F600}'.repeat(MESSAGE_BODY_MAX))).toBeNull();
    expect(validateMessageBody('\u{1F600}'.repeat(MESSAGE_BODY_MAX + 1))).not.toBeNull();
  });

  it('is judged after trimming, so surrounding spaces do not count', () => {
    expect(validateMessageBody(`  ${'a'.repeat(MESSAGE_BODY_MAX)}  `)).toBeNull();
  });
});

describe('15-minute edit and delete window', () => {
  const sent = new Date('2026-11-12T10:00:00.000Z');
  const at = (ms: number) => new Date(sent.getTime() + ms);

  it('is 15 minutes', () => {
    expect(EDIT_WINDOW_MS).toBe(15 * 60 * 1000);
  });

  it('is open right after sending and well inside the window', () => {
    expect(isWithinEditWindow(sent, at(0))).toBe(true);
    expect(isWithinEditWindow(sent, at(14 * 60 * 1000))).toBe(true);
  });

  it('is still open at exactly 15 minutes (the boundary is inclusive)', () => {
    expect(isWithinEditWindow(sent, at(15 * 60 * 1000))).toBe(true);
  });

  it('is closed one millisecond after 15 minutes', () => {
    expect(isWithinEditWindow(sent, at(15 * 60 * 1000 + 1))).toBe(false);
  });

  it('takes the sent time as an ISO string from the database', () => {
    expect(isWithinEditWindow('2026-11-12T10:00:00.000Z', at(15 * 60 * 1000))).toBe(true);
    expect(isWithinEditWindow('2026-11-12T10:00:00.000Z', at(16 * 60 * 1000))).toBe(false);
  });
});
