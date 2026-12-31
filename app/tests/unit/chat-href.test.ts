import { describe, expect, it } from 'vitest';
import { chatCloseHref, chatOpenHref } from '@/lib/chat-href';

describe('the side chat address', () => {
  it('opens the chat on the page the coach is on, and keeps its other settings', () => {
    expect(chatOpenHref('/coach/clients/abc/check-ins', '', 'c1')).toBe('/coach/clients/abc/check-ins?chat=c1');
    expect(chatOpenHref('/coach', 'q=ana&view=table', 'c1')).toBe('/coach?q=ana&view=table&chat=c1');
  });

  it('replaces an earlier chat, so only one client is open', () => {
    expect(chatOpenHref('/coach', 'chat=old&q=ana', 'new')).toBe('/coach?chat=new&q=ana');
  });

  it('closes the chat and leaves the rest of the address', () => {
    expect(chatCloseHref('/coach', 'chat=c1')).toBe('/coach');
    expect(chatCloseHref('/coach', 'q=ana&chat=c1&view=table')).toBe('/coach?q=ana&view=table');
    expect(chatCloseHref('/coach/clients/abc', 'date=2026-12-08')).toBe('/coach/clients/abc?date=2026-12-08');
  });

  it('encodes a client id that needs it', () => {
    expect(chatOpenHref('/coach', '', 'a b')).toBe('/coach?chat=a+b');
  });
});
