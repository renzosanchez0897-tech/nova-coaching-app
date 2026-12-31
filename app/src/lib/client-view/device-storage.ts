import { isClientViewPath } from './paths';

// Where the client app keeps a running workout or a half-filled check-in. For a client it is the device's own storage. In
// Client view it is memory that goes away with the phone panel, so a coach's look around leaves nothing behind.
const memory = new Map<string, string>();
const inMemory = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, value),
  removeItem: (key: string) => void memory.delete(key),
};

export function deviceStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  return isClientViewPath(window.location.pathname) ? inMemory : window.localStorage;
}
