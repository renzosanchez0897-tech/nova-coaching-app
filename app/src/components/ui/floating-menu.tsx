'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { placeMenu, type MenuAlign } from '@/lib/menu-position';

// A menu that opens from a button (the ⋯ menus). It is drawn at the end of the page, not inside the card that holds the
// button: every frosted-glass card is its own layer (backdrop-filter), so a menu drawn inside a card goes under the next
// card on the page, however high its z-index. It opens below the button, or above it when there is no room below, and
// follows the button when the page scrolls. Its background is solid, so the rows behind it do not show through.
// Keyboard: the first item gets the focus, arrow keys move between items, Escape closes it and Tab leaves it, both back
// to the button. A click outside closes it.
export function FloatingMenu({
  open,
  onClose,
  anchorRef,
  label,
  align = 'end',
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  label?: string;
  align?: MenuAlign;
  className?: string;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const { top, left } = placeMenu(
      anchor.getBoundingClientRect(),
      { width: menu.offsetWidth, height: menu.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      align,
    );
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    menu.style.visibility = 'visible';
  }, [anchorRef, align]);

  // Placed before the browser paints, so the menu never shows at the top left corner first.
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const menu = menuRef.current;
    if (menu) itemsOf(menu)[0]?.focus({ preventScroll: true });
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
      anchorRef.current?.focus();
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    // The menu can change size while open (the check-in menu shows its delete question in place).
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    if (menuRef.current) observer?.observe(menuRef.current);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      observer?.disconnect();
    };
  }, [open, onClose, place, anchorRef]);

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
      anchorRef.current?.focus();
      return;
    }
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const items = itemsOf(event.currentTarget);
    if (items.length === 0) return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowDown' ? (at + 1) % items.length
      : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  }

  if (!open) return null;
  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      onKeyDown={onMenuKeyDown}
      className={`menu-surface invisible fixed left-0 top-0 z-[60] max-h-[calc(100dvh-16px)] overflow-y-auto rounded-lg ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
}

function itemsOf(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
}
