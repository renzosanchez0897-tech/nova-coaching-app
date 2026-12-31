import { describe, expect, it } from 'vitest';
import { listChatHref, listHref } from '@/lib/clients/filters';

describe('listChatHref', () => {
  it('opens the chat on the plain list', () => {
    expect(listChatHref({}, 'abc')).toBe('/coach?chat=abc');
  });

  it('keeps the filters in the address, so closing the chat returns to the same view', () => {
    expect(listChatHref({ q: 'ana', view: 'table' }, 'abc')).toBe('/coach?q=ana&view=table&chat=abc');
    expect(listHref({ q: 'ana', view: 'table' })).toBe('/coach?q=ana&view=table');
  });

  it('encodes the client id', () => {
    expect(listChatHref({}, 'a b')).toBe('/coach?chat=a%20b');
  });
});
