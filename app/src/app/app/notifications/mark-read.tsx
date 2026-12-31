'use client';

import { useEffect } from 'react';
import { markNotificationsRead } from '../_actions/notifications';

// Marks the list as read once it is on screen.
export function MarkRead() {
  useEffect(() => {
    void markNotificationsRead();
  }, []);
  return null;
}
