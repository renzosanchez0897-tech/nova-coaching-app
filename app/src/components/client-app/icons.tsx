// Line icons for the client app, drawn on a 24 by 24 grid with a 2 px stroke in the current text colour.
// Decorative by default: the button or link around an icon carries its name.

const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  system: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18',
  home: 'M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5M10 20v-5.5h4V20',
  plans: 'M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6zM6 3.5v17M9.5 8h5.5M9.5 11.5h5.5M4 7h2M4 12h2M4 17h2',
  checkin: 'M8 4.5H6.5A1.5 1.5 0 0 0 5 6v13.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H16M9 3h6v3H9zM9.5 16.5l5-5 1.5 1.5-5 5H9.5z',
  todo: 'M4 6.5l1.5 1.5L8.5 5M11 6.5h9M4 13h4v4H4zM11 15h9',
  messages: 'M4 5.5h16v10H9l-4 3.5v-3.5H4z',
  list: 'M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01',
  calendar: 'M5 5.5h14V20H5zM5 10h14M9 3.5v4M15 3.5v4M9 14h.01M12 14h.01M15 14h.01M9 17h.01M12 17h.01',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  chevronRight: 'M9 6l6 6-6 6',
  chevronDown: 'M6 9l6 6 6-6',
  footprints:
    'M8 3.5c1.7 0 2.5 1.8 2.5 4.2S9.7 12 8.5 12 6 10.6 6 8.2 6.3 3.5 8 3.5zM6.3 14.5h4.4l-.3 2.3a2 2 0 0 1-3.9 0zM16 6.5c1.7 0 2 4.7 2 7.1s-1.3 3.4-2.5 3.4-2-1.9-2-4.3.8-6.2 2.5-6.2zM13.3 18.5h4.4l-.3 1.2a2 2 0 0 1-3.8 0z',
  camera: 'M4 8h3.5l1.5-2.5h6L16.5 8H20v11H4zM12 10.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  scale: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.5 9.5a5 5 0 0 1 7 0M12 9.5l1.2-1.6',
  flame: 'M12 21c-3.6 0-6-2.3-6-5.6 0-3.2 2.4-4.8 3.2-7.9.9 1.3 1.6 2.4 1.8 3.7C12.6 9.6 13.6 6.6 13 3c3.2 2.2 5 5.9 5 9.9 0 4.6-2.4 8.1-6 8.1z',
  trend: 'M4 17l5.5-5.5 3.5 3.5L20 8M15 8h5v5',
  clipboard: 'M8 4.5H6.5A1.5 1.5 0 0 0 5 6v13.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H16M9 3h6v3H9zM8.5 11h7M8.5 15h5',
  utensils: 'M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 3c-1.7 0-3 2.2-3 5s1.3 4 3 4M16 3v18',
  dumbbell: 'M3 10v4M6 7.5v9M18 7.5v9M21 10v4M6 12h12',
  folder: 'M3.5 6.5h6l2 2h9v10.5h-17z',
  close: 'M6 6l12 12M18 6L6 18',
  alert: 'M12 4l9 16H3zM12 10v4.5M12 17.5h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  photo: 'M4 5h16v14H4zM4 15.5l4.5-4.5 4 4 2.5-2.5 5 5M15.5 8.5h.01',
  settings:
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 13.5l1.6 1-1.7 3-1.9-.6a7 7 0 0 1-1.7 1l-.4 2h-3.4l-.4-2a7 7 0 0 1-1.7-1l-1.9.6-1.7-3 1.6-1a7 7 0 0 1 0-3l-1.6-1 1.7-3 1.9.6a7 7 0 0 1 1.7-1l.4-2h3.4l.4 2a7 7 0 0 1 1.7 1l1.9-.6 1.7 3-1.6 1a7 7 0 0 1 0 3z',
  shield: 'M12 3l7.5 3v5.5c0 4.5-3.2 8.3-7.5 9.5-4.3-1.2-7.5-5-7.5-9.5V6z',
  lab: 'M9.5 3h5M10.5 3v6L5 19.5A1 1 0 0 0 5.9 21h12.2a1 1 0 0 0 .9-1.5L13.5 9V3M7.5 15h9',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22, className = '', label }: { name: IconName; size?: number; className?: string; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
