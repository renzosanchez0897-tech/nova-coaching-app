'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { recordLabUpload, startLabUpload } from '@/app/_actions/labs';
import { buttonClass, inputClass } from '@/components/styles';
import { useT } from '#language';

// The file types match the server's list (PDF, JPEG, PNG). The list is written out here because the server module that
// holds it cannot be bundled into the browser.
const ACCEPT = 'application/pdf,image/jpeg,image/png';

// Sends one blood-work file: the server gives a signed upload address, the browser sends the bytes there, and the server
// checks the stored file before it keeps the row.
export function LabUploadForm() {
  const t = useT();
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [takenOn, setTakenOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setError('Choose a PDF, JPEG or PNG file.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const details = { title, takenOn, mime: file.type, size: file.size };

    const started = await startLabUpload(details);
    if (!started.ok) {
      setError(started.message);
      setBusy(false);
      return;
    }

    let sent = false;
    try {
      const response = await fetch(started.url, {
        method: 'PUT',
        headers: { 'content-type': file.type, 'x-upsert': 'false' },
        body: file,
      });
      sent = response.ok;
    } catch {
      sent = false;
    }
    if (!sent) {
      setError('The file did not upload. Check the connection and try again.');
      setBusy(false);
      return;
    }

    const saved = await recordLabUpload({ ...details, path: started.path });
    setBusy(false);
    if (!saved.ok) {
      setError(saved.message);
      return;
    }
    setTitle('');
    setTakenOn('');
    setFile(null);
    setFileKey((key) => key + 1);
    setNotice('Uploaded. Your coach can see it now.');
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" aria-label={t('Upload blood work')}>
      <div>
        <label htmlFor="lab-title" className="block text-sm font-medium text-neutral-900">
          {t('Name')}
        </label>
        <input
          id="lab-title"
          type="text"
          required
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t('Blood test, March')}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="lab-taken" className="block text-sm font-medium text-neutral-900">
          {t('Date the test was taken')}
        </label>
        <input
          id="lab-taken"
          type="date"
          required
          value={takenOn}
          onChange={(event) => setTakenOn(event.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="lab-file" className="block text-sm font-medium text-neutral-900">
          {t('File (PDF, JPEG or PNG, up to 15 MB)')}
        </label>
        <input
          key={fileKey}
          id="lab-file"
          type="file"
          required
          accept={ACCEPT}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="mt-1 block w-full text-sm text-neutral-900"
        />
      </div>
      <button type="submit" disabled={busy} className={buttonClass}>
        {busy ? t('Uploading…') : t('Upload')}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-neutral-900">
          {t(notice)}
        </p>
      ) : null}
    </form>
  );
}
