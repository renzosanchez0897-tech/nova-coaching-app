// What the open client app compares, once a minute, to know whether anything new arrived for the bell, the Messages
// count or the coach's message pop-up. The page is only refreshed when this changes.
export function notificationSignature(unread: number, unreadMessages: number, newestNoteId: string | null): string {
  return `${unread}:${unreadMessages}:${newestNoteId ?? '-'}`;
}
