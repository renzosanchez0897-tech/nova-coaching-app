'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { installHintPlatform, type InstallHintPlatform } from '@/lib/install-hint';
import { buttonClass, cardClass, secondaryButtonClass } from './styles';
import { useT } from '#language';

const DISMISS_KEY = 'install-hint-dismissed';
const subscribeToNothing = () => () => {};

type InstallPrompt = { prompt: () => Promise<unknown> };

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    // Storage is blocked. Treat the hint as not dismissed, so it shows again.
    return false;
  }
}

function readPlatform(dismissedInThisVisit: boolean): InstallHintPlatform | null {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return installHintPlatform({
    userAgent: navigator.userAgent,
    standalone,
    dismissed: dismissedInThisVisit || readDismissed(),
  });
}

// Shown on phone browsers outside the home-screen app. Dismissal is kept in localStorage.
// If storage fails, the hint shows again next time.
export function InstallHint() {
  const t = useT();
  const [dismissedInThisVisit, setDismissedInThisVisit] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const platform = useSyncExternalStore(
    subscribeToNothing,
    () => readPlatform(dismissedInThisVisit),
    () => null,
  );

  useEffect(() => {
    // Android Chrome offers this event when the app can be installed. Keep it for the Install button.
    function onPrompt(event: Event) {
      event.preventDefault();
      setPrompt(event as unknown as InstallPrompt);
    }
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  if (!platform) return null;

  function dismiss() {
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Storage failed. The hint hides for this visit and comes back on the next one.
    }
    setDismissedInThisVisit(true);
  }

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    setPrompt(null);
  }

  return (
    <section aria-labelledby="install-title" className={cardClass}>
      <h2 id="install-title" className="text-base font-semibold text-neutral-900">
        {t('Add this app to your home screen')}
      </h2>
      {platform === 'ios' ? (
        <p className="mt-2 text-sm text-neutral-700">{t('In Safari, tap Share, then Add to Home Screen.')}</p>
      ) : (
        <div className="mt-2 space-y-3 text-sm text-neutral-700">
          {prompt ? (
            <button type="button" onClick={install} className={buttonClass}>
              {t('Install app')}
            </button>
          ) : (
            <p>{t('Use your browser menu, then choose Install app or Add to Home screen.')}</p>
          )}
        </div>
      )}
      <button type="button" onClick={dismiss} className={`${secondaryButtonClass} mt-3`}>
        {t('Not now')}
      </button>
    </section>
  );
}
