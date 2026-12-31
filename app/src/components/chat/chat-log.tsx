'use client';

import { useEffect, useRef, type ReactNode } from 'react';

// The scrolling part of a chat. It opens at the newest message, and again whenever a message is added.
export function ChatLog({ count, children }: { count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [count]);

  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-y-auto bg-canvas" tabIndex={-1}>
      {children}
    </div>
  );
}
