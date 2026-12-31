'use client';

import Image from 'next/image';
import { useState, type ChangeEvent } from 'react';
import { removeFormMedia, startFormMediaUpload } from '@/app/_actions/form-media';
import { inputClass, secondaryButtonClass } from '@/components/styles';
import { FORM_LIMITS } from '@/lib/forms';
import { localMediaProblem, PHOTO_ACCEPT, VIDEO_ACCEPT, type MediaKind } from '@/lib/media/check-in-photos';
import { useT } from '#language';

// A photo or video question on a form. The client adds files one by one: each goes straight to storage, then its path is
// kept in one hidden field, as a JSON list of {slot, path, caption}, which the form sends with the other answers.

type Upload = { slot: string; path: string; caption: string; preview?: string };

export function MediaField({
  name,
  questionId,
  kind,
  label,
  required,
  spots,
  captions,
  count,
  initial,
  error,
}: {
  name: string;
  questionId: string;
  kind: MediaKind;
  label: string;
  required: boolean;
  spots: string[];
  captions: 'off' | 'optional' | 'required';
  count: number;
  initial: string;
  error?: string;
}) {
  const t = useT();
  const [uploads, setUploads] = useState<Upload[]>(() => parseInitial(initial));
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choices = spots.length > 0 ? spots : [''];
  const limit = kind === 'video' ? FORM_LIMITS.videos : FORM_LIMITS.photos;
  const noun = kind === 'video' ? 'video' : 'photo';
  const full = uploads.length >= limit;

  async function add(slot: string, file: File) {
    const problem = localMediaProblem(kind, { size: file.size, type: file.type });
    if (problem) {
      setMessage(problem);
      return;
    }
    setBusy(true);
    setMessage('Uploading...');
    const start = await startFormMediaUpload({ questionId, mime: file.type, size: file.size });
    if (!start.ok) {
      setBusy(false);
      setMessage(start.message);
      return;
    }
    const put = await fetch(start.url, {
      method: 'PUT',
      headers: { 'content-type': file.type, 'x-upsert': 'false' },
      body: file,
    }).catch(() => null);
    setBusy(false);
    if (!put || !put.ok) {
      setMessage('The upload failed. Try again.');
      return;
    }
    setUploads((current) => [...current, { slot, path: start.path, caption: '', preview: URL.createObjectURL(file) }]);
    setMessage(null);
  }

  async function remove(index: number) {
    const upload = uploads[index];
    setUploads((current) => current.filter((_, position) => position !== index));
    if (upload.preview) URL.revokeObjectURL(upload.preview);
    await removeFormMedia({ path: upload.path });
  }

  function setCaption(index: number, caption: string) {
    setUploads((current) => current.map((upload, position) => (position === index ? { ...upload, caption } : upload)));
  }

  const value = JSON.stringify(
    uploads.map((upload) => ({
      ...(upload.slot === '' ? {} : { slot: upload.slot }),
      path: upload.path,
      ...(captions === 'off' || upload.caption.trim() === '' ? {} : { caption: upload.caption.trim() }),
    })),
  );

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-neutral-800">
        {label}
        {required ? ` ${t('(required)')}` : ''}
      </legend>
      <p className="text-sm text-neutral-700">
        {count > 0 ? t('Add at least {0} {1}. ', count, count === 1 ? t(noun) : `${t(noun)}s`) : ''}
        {kind === 'video' ? t('Videos up to 100 MB are sent privately to your coach.') : t('Photos are sent privately to your coach.')}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}
      <input type="hidden" name={name} value={value} />

      <ul className="space-y-3">
        {uploads.map((upload, index) => (
          <li key={`${upload.path}-${index}`} className="flex flex-wrap items-center gap-3 rounded-lg border border-neutral-200 bg-white p-3">
            {upload.preview ? (
              kind === 'video' ? (
                <video src={upload.preview} controls playsInline muted preload="metadata" aria-label={upload.slot ? t('{0} video', upload.slot) : t('Video')} className="h-24 w-32 rounded-md bg-black object-cover" />
              ) : (
                <Image src={upload.preview} alt={upload.slot ? t('{0} photo', upload.slot) : t('Photo')} width={96} height={96} unoptimized className="h-24 w-24 rounded-md object-cover" />
              )
            ) : (
              <span className="flex h-24 w-24 items-center justify-center rounded-md bg-neutral-100 text-xs text-neutral-700">{t('Saved')}</span>
            )}
            <div className="min-w-0 flex-1 space-y-2">
              {upload.slot ? <p className="text-sm font-medium text-neutral-900">{upload.slot}</p> : null}
              {captions === 'off' ? null : (
                <input
                  type="text"
                  aria-label={t('Caption for {0} {1}', t(noun), index + 1)}
                  maxLength={200}
                  value={upload.caption}
                  onChange={(event) => setCaption(index, event.target.value)}
                  placeholder={captions === 'required' ? t('Caption (required)') : t('Caption (optional)')}
                  className={inputClass}
                />
              )}
              <button type="button" onClick={() => remove(index)} className={`${secondaryButtonClass} min-h-11`}>
                {t('Remove {0}', t(noun))}
              </button>
            </div>
          </li>
        ))}
      </ul>

      {full ? null : (
        <div className="space-y-3">
          {choices.map((slot) => {
            const accept = kind === 'video' ? VIDEO_ACCEPT : PHOTO_ACCEPT;
            const onPick = (event: ChangeEvent<HTMLInputElement>) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void add(slot, file);
            };
            return (
              <div key={slot || 'any'} className="space-y-2">
                {slot ? <p className="text-sm font-medium text-neutral-900">{t(slot)}</p> : null}
                {/* On a phone, "Take" opens the camera straight away; the second button picks a file already on the phone. */}
                <div className="flex flex-wrap gap-2">
                  <label className={`${secondaryButtonClass} min-h-11 cursor-pointer ${busy ? 'opacity-60' : ''}`}>
                    {kind === 'video' ? t('Record a video') : t('Take a photo')}
                    <input
                      type="file"
                      accept={accept}
                      capture="environment"
                      disabled={busy}
                      aria-label={slot ? t('{0} for {1}', kind === 'video' ? t('Record a video') : t('Take a photo'), t(slot)) : undefined}
                      onChange={onPick}
                      className="sr-only"
                    />
                  </label>
                  <label className={`${secondaryButtonClass} min-h-11 cursor-pointer ${busy ? 'opacity-60' : ''}`}>
                    {t('Choose from your files')}
                    <input
                      type="file"
                      accept={accept}
                      disabled={busy}
                      aria-label={slot ? t('Choose a {0} for {1} from your files', t(noun), t(slot)) : t('Choose a {0} from your files', t(noun))}
                      onChange={onPick}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {message ? (
        <p role="status" className="text-sm text-neutral-800">
          {t(message)}
        </p>
      ) : null}
    </fieldset>
  );
}

// The uploads saved for this day, as the form opened them. Their pictures are not shown here, only that they are saved.
function parseInitial(initial: string): Upload[] {
  try {
    const parsed: unknown = JSON.parse(initial);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (typeof item !== 'object' || item === null) return [];
      const upload = item as { slot?: unknown; path?: unknown; caption?: unknown };
      if (typeof upload.path !== 'string') return [];
      return [
        {
          slot: typeof upload.slot === 'string' ? upload.slot : '',
          path: upload.path,
          caption: typeof upload.caption === 'string' ? upload.caption : '',
        },
      ];
    });
  } catch {
    return [];
  }
}
