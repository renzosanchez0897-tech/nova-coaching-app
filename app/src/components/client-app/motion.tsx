'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { greetingFor } from '@/lib/today';
import { useT } from '#language';

// A number that counts up to its value when it first shows or changes. Shown at once when the device asks for less
// motion. Screen readers get the final value.
export function CountUp({ value, suffix = '' }: { value: number; suffix?: string }) {
  const { locale } = useT();
  const [shown, setShown] = useState(value);
  const from = useRef(0);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = from.current;
    from.current = value;
    if (reduce || start === value) {
      setShown(value);
      return;
    }
    let frame = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - began) / 700);
      const eased = 1 - (1 - t) ** 3;
      setShown(Math.round(start + (value - start) * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return (
    <>
      <span aria-hidden="true">
        {shown.toLocaleString(locale)}
        {suffix}
      </span>
      <span className="sr-only">
        {value.toLocaleString(locale)}
        {suffix}
      </span>
    </>
  );
}

const noSubscribe = () => () => {};

// "Good morning", "Good afternoon" or "Good evening" by the device's clock. The server, which cannot know the hour,
// draws "Hello"; the browser swaps in the right words as soon as it loads.
export function TimeGreeting() {
  const t = useT();
  const words = useSyncExternalStore(
    noSubscribe,
    () => greetingFor(new Date().getHours()),
    () => 'Hello',
  );
  return <>{t(words)}</>;
}
