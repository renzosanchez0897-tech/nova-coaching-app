'use client';

import { useEffect } from 'react';
import { markNotificationsRead } from '../_actions/notifications';

// Opening the thread counts as seeing the coach's messages, so the red dot on Messages clears.
export function MarkNotificationsRead() {
  useEffect(() => {
    void markNotificationsRead();
  }, []);
  return null;
}
