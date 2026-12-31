// What the phone tells the panel around it. Both are pages of this app, on the same address.
export const CLIENT_VIEW_MESSAGE = 'nova-client-view';

export type ClientViewNews = { type: typeof CLIENT_VIEW_MESSAGE; clientId: string; welcomeWaiting: boolean };

export function isClientViewNews(value: unknown): value is ClientViewNews {
  if (typeof value !== 'object' || value === null) return false;
  const news = value as Partial<ClientViewNews>;
  return news.type === CLIENT_VIEW_MESSAGE && typeof news.clientId === 'string' && typeof news.welcomeWaiting === 'boolean';
}
