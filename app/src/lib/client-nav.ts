import type { NavGroup } from './nav';

// The client app's menu, in groups. The client sidebar draws it. A test checks that every link has a page.
// The notification count goes on the Notifications link, so the label depends on how many are unread.
export function clientNav(unread: number): NavGroup[] {
  return [
    {
      title: 'Main',
      items: [
        { href: '/app/today', label: 'Today' },
        { href: '/app/messages', label: 'Messages' },
        { href: '/app/notifications', label: unread > 0 ? `Notifications (${unread})` : 'Notifications' },
      ],
    },
    {
      title: 'Training and food',
      items: [
        { href: '/app/workouts', label: 'Workouts' },
        { href: '/app/diet', label: 'Diet plan' },
        { href: '/app/daily-log', label: 'Daily habits' },
      ],
    },
    {
      title: 'Check-ins',
      items: [
        { href: '/app/checkin', label: 'Check-in' },
        { href: '/app/progress', label: 'Progress' },
        { href: '/app/labs', label: 'Labs' },
      ],
    },
    {
      title: 'Account',
      items: [
        { href: '/app/privacy', label: 'Privacy' },
        { href: '/app/settings', label: 'Settings' },
      ],
    },
  ];
}
