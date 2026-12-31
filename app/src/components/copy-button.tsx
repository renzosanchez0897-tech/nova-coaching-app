'use client';

import { useState } from 'react';
import { secondaryButtonClass } from './styles';
import { useT } from '#language';

// Copies a join code or invite link. Shows a short confirmation. If the clipboard is blocked, it says so.
export function CopyButton({ text, label }: { text: string; label: string }) {
  const t = useT();
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={copy} className={secondaryButtonClass}>
        {label}
      </button>
      {status === 'copied' ? <span role="status" className="text-sm text-primary">{t('Copied.')}</span> : null}
      {status === 'failed' ? (
        <span role="status" className="text-sm text-red-700">{t('Copy did not work. Select the text and copy it.')}</span>
      ) : null}
    </span>
  );
}
