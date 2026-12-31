// Where a menu that opens from a button goes on the screen, in window pixels (position: fixed). Below the button when
// it fits; above it when it does not fit below but fits above; otherwise on the side with more room, kept inside the
// window (the menu then scrolls). Lined up with the button's right edge ('end') or left edge ('start'), and never past
// the window's sides.

export type Box = { top: number; bottom: number; left: number; right: number };
export type Size = { width: number; height: number };
export type MenuAlign = 'start' | 'end';

export const MENU_GAP = 4;
export const MENU_MARGIN = 8;

export function placeMenu(anchor: Box, menu: Size, viewport: Size, align: MenuAlign = 'end'): { top: number; left: number; above: boolean } {
  const belowTop = anchor.bottom + MENU_GAP;
  const aboveTop = anchor.top - MENU_GAP - menu.height;
  const fitsBelow = belowTop + menu.height <= viewport.height - MENU_MARGIN;
  const fitsAbove = aboveTop >= MENU_MARGIN;
  const roomBelow = viewport.height - MENU_MARGIN - belowTop;
  const roomAbove = anchor.top - MENU_GAP - MENU_MARGIN;
  const above = !fitsBelow && (fitsAbove || roomAbove > roomBelow);

  let top = above ? aboveTop : belowTop;
  top = Math.min(top, viewport.height - MENU_MARGIN - menu.height);
  top = Math.max(top, MENU_MARGIN);

  let left = align === 'end' ? anchor.right - menu.width : anchor.left;
  left = Math.min(left, viewport.width - MENU_MARGIN - menu.width);
  left = Math.max(left, MENU_MARGIN);

  return { top, left, above };
}
