// The side chat opens from an address that names the client: ?chat=<client id>. These helpers build the address for the Message
// buttons and the address that closes the panel. The rest of the address (the tab, the filters, the view) stays as it was.
export const CHAT_PARAM = 'chat';

// The page the coach is on, with the chat open for one client.
export function chatOpenHref(pathname: string, search: string, clientId: string): string {
  const params = new URLSearchParams(search);
  params.set(CHAT_PARAM, clientId);
  return `${pathname}?${params.toString()}`;
}

// The same page with the chat closed.
export function chatCloseHref(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(CHAT_PARAM);
  const text = params.toString();
  return text === '' ? pathname : `${pathname}?${text}`;
}
