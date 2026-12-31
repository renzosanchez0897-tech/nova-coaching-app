import { headers } from 'next/headers';
import { isUuid } from '@/lib/input';
import { CLIENT_VIEW_HEADER } from './paths';

// The client a coach is viewing in this request, or null on every other page. Only the proxy sets the header: it removes
// one that comes in from outside.
export async function viewedClientId(): Promise<string | null> {
  const value = (await headers()).get(CLIENT_VIEW_HEADER);
  return value && isUuid(value) ? value : null;
}
