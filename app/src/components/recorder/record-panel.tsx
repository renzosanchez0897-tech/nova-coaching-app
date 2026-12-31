'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { discardMessageVideo, sendMessageVideo, startMessageVideoUpload } from '@/app/_actions/message-videos';
import { RecordedVideo } from '@/components/recorded-video';
import { Button } from '@/components/ui/button';
import { buttonBase, buttonVariants, cardSurface, focusRing, monoLabel } from '@/components/ui/classes';
import { formatSize } from '@/lib/documents';
import { CAMERA_SIZES, CAMERA_SIZE_NAMES, MESSAGE_VIDEO_MAX_BYTES, formatClock, videoExtension, type CameraSize } from '@/lib/message-video';
import { useRecorder, type Recording } from './recorder-provider';
import { useT } from '#language';

export type RecordClient = { id: string; name: string; joined: boolean };

const SIZE_LABELS: Record<CameraSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

const fieldClass = `w-full rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-sm text-ink ${focusRing}`;

// The bytes go straight to storage. XMLHttpRequest, not fetch, so the coach sees how far the upload is.
function upload(url: string, recording: Recording, onProgress: (share: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('content-type', recording.type);
    request.setRequestHeader('x-upsert', 'false');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => resolve(request.status >= 200 && request.status < 300);
    request.onerror = () => resolve(false);
    request.send(recording.blob);
  });
}

function fileName(recording: Recording): string {
  const at = recording.recordedAt;
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}-${pad(at.getMinutes())}`;
  return `NOVA recording ${stamp}.${videoExtension(recording.type)}`;
}

function CameraSizeChoice() {
  const t = useT();
  const { cameraSize, setCameraSize } = useRecorder();
  return (
    <fieldset className="space-y-3">
      <legend className={monoLabel}>{t('Camera size')}</legend>
      <div className="flex flex-wrap gap-2">
        {CAMERA_SIZE_NAMES.map((size) => {
          const chosen = size === cameraSize;
          const dot = Math.round(CAMERA_SIZES[size] / 8);
          return (
            <label
              key={size}
              className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-[var(--radius-control)] border px-4 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
                chosen ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink hover:bg-canvas'
              }`}
            >
              <input type="radio" name="camera-size" value={size} checked={chosen} onChange={() => setCameraSize(size)} className="sr-only" />
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center">
                <span className={`rounded-full ${chosen ? 'bg-accent' : 'bg-muted/50'}`} style={{ width: dot, height: dot }} />
              </span>
              {t(SIZE_LABELS[size])}
            </label>
          );
        })}
      </div>
      <p className="text-xs text-muted">{t('You can change the size while you record. Drag the bubble to move it.')}</p>
    </fieldset>
  );
}

export function RecordPanel({ clients }: { clients: RecordClient[] }) {
  const t = useT();
  const { status, elapsed, error, notice, recording, start, discard } = useRecorder();
  const [sent, setSent] = useState<RecordClient | null>(null);

  if (status === 'ready' && recording) {
    return <SendRecording key={recording.url} recording={recording} clients={clients} notice={notice} onSent={(client) => { setSent(client); discard(); }} onDiscard={discard} />;
  }

  return (
    <div className="space-y-6">
      {sent && status === 'idle' ? (
        <div role="status" className={`${cardSurface} flex flex-wrap items-center justify-between gap-3 border-accent/40 bg-accent-soft p-4`}>
          <p className="text-sm font-medium text-ink">{t('Sent to {0}. It is in their Messages.', sent.name)}</p>
          <Link href={`/coach/messages?client=${sent.id}`} className={`${buttonBase} ${buttonVariants.secondary}`}>
            {t('Open the chat')}
          </Link>
        </div>
      ) : null}

      <section className={`${cardSurface} space-y-6 p-5`}>
        <CameraSizeChoice />

        {status === 'recording' ? (
          <div role="status" className="space-y-1">
            <p className="text-sm font-semibold text-ink">{t('Recording · {0} of {1}', formatClock(elapsed), formatClock(300))}</p>
            <p className="text-sm text-muted">{t('Move to any NOVA page; the recording keeps going. Press Stop above your camera when you are done.')}</p>
          </div>
        ) : status === 'starting' ? (
          <p role="status" className="text-sm text-muted">{t('Allow the camera and microphone, then choose a tab or your entire screen in the browser window.')}</p>
        ) : (
          <div className="space-y-3">
            <Button onClick={() => { setSent(null); void start(); }}>{t('Start recording')}</Button>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
              <li>{t('Your browser asks what to share. Pick this NOVA tab, or your entire screen.')}</li>
              <li>{t('Your camera shows in a round bubble on every NOVA page, and your microphone records your voice.')}</li>
              <li>{t('Move between pages while you talk, then press Stop. Do not reload the page: that ends the recording.')}</li>
              <li>{t('Up to 5 minutes. The video goes to the client in Messages and is kept for 14 days.')}</li>
            </ul>
          </div>
        )}

        {error ? (
          <p role="alert" className="rounded-[var(--radius-control)] border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">
            {t(error)}
          </p>
        ) : null}
      </section>
    </div>
  );
}

function SendRecording({
  recording,
  clients,
  notice,
  onSent,
  onDiscard,
}: {
  recording: Recording;
  clients: RecordClient[];
  notice: string | null;
  onSent: (client: RecordClient) => void;
  onDiscard: () => void;
}) {
  const t = useT();
  const suggested = clients.some((client) => client.id === recording.clientId) ? (recording.clientId as string) : '';
  const [clientId, setClientId] = useState(suggested);
  const [note, setNote] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const tooBig = recording.size > MESSAGE_VIDEO_MAX_BYTES;

  function send() {
    const client = clients.find((row) => row.id === clientId);
    if (!client) {
      setMessage('Choose a client.');
      return;
    }
    setMessage(null);
    startTransition(async () => {
      const started = await startMessageVideoUpload({ clientId, type: recording.type, size: recording.size, seconds: recording.seconds });
      if (!started.ok) {
        setMessage(started.error);
        return;
      }
      setProgress(0);
      const uploaded = await upload(started.url, recording, setProgress);
      if (!uploaded) {
        setProgress(null);
        await discardMessageVideo(started.path);
        setMessage('The video could not be uploaded. Check the connection and try again.');
        return;
      }
      const result = await sendMessageVideo({ clientId, path: started.path, seconds: recording.seconds, body: note });
      setProgress(null);
      if (!result.ok) {
        await discardMessageVideo(started.path);
        setMessage(result.error);
        return;
      }
      onSent(client);
    });
  }

  function throwAway() {
    if (window.confirm(t('Delete this recording? NOVA keeps no copy of a video that was not sent.'))) onDiscard();
  }

  return (
    <section className={`${cardSurface} grid gap-6 p-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`} aria-labelledby="recording-title">
      <div className="space-y-2">
        <h2 id="recording-title" className="text-lg font-semibold text-ink">
          {t('Your recording')}
        </h2>
        <RecordedVideo src={recording.url} label={t('Your recording')} />
        <p className="text-sm text-muted">
          {formatClock(recording.seconds)} · {formatSize(recording.size)}
        </p>
        {notice ? <p className="text-sm text-warn">{t(notice)}</p> : null}
      </div>

      <div className="space-y-4">
        <label className="block space-y-1">
          <span className={monoLabel}>{t('Send to')}</span>
          <select value={clientId} onChange={(event) => setClientId(event.target.value)} disabled={pending} className={fieldClass}>
            <option value="">{t('Choose a client')}</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.joined ? client.name : t('{0} (not joined yet)', client.name)}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className={monoLabel}>{t('Note (optional)')}</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            maxLength={5000}
            disabled={pending}
            placeholder={t('For example: your week 3 check-in review')}
            className={fieldClass}
          />
        </label>
        {tooBig ? <p className="text-sm text-warn">{t('The video is over 50 MB, so it cannot be sent. Download it instead.')}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={send} disabled={pending || tooBig}>
            {progress !== null ? t('Uploading… {0}%', Math.round(progress * 100)) : pending ? t('Sending...') : t('Send video')}
          </Button>
          <a href={recording.url} download={fileName(recording)} className={`${buttonBase} ${buttonVariants.secondary}`}>
            {t('Download')}
          </a>
          <Button variant="ghost" onClick={throwAway} disabled={pending}>
            {t('Delete recording')}
          </Button>
        </div>
        {progress !== null ? (
          <div className="h-2 overflow-hidden rounded-full bg-accent-soft" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        ) : null}
        {message ? (
          <p role="alert" className="text-sm text-bad">
            {t(message)}
          </p>
        ) : null}
        <p className="text-xs text-muted">{t('The client gets a notification. The video is removed 14 days after it was sent.')}</p>
      </div>
    </section>
  );
}
