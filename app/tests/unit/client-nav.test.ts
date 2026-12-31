import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clientNav } from '@/lib/client-nav';

const APP = path.resolve(process.cwd(), 'src', 'app');

describe('the client menu', () => {
  const items = clientNav(0).flatMap((group) => group.items);

  it('has every link once, and a page file behind each one', () => {
    const hrefs = items.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const missing = hrefs.filter((href) => !existsSync(path.join(APP, href, 'page.tsx')));
    expect(missing).toEqual([]);
  });

  it('shows the unread count on Notifications only when there is something unread', () => {
    const label = (unread: number) => clientNav(unread).flatMap((group) => group.items).find((item) => item.href === '/app/notifications')?.label;
    expect(label(0)).toBe('Notifications');
    expect(label(3)).toBe('Notifications (3)');
  });
});
