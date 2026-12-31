'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { recordPhoto, startPhotoUpload } from '@/app/_actions/check-in-photos';
import { getPhotoViewUrl } from '@/app/_actions/import';
import { buttonClass, secondaryButtonClass } from '@/components/styles';
import { localPhotoProblem, PHOTO_ACCEPT } from '@/lib/media/check-in-photos';
import { SECTION_UNAVAILABLE } from '@/lib/section-read';
import { useT } from '#language';

// The photos of one imported check-in, and the form that adds one. Only the owner gets the form. A photo is shown
// on request, from a view link that expires after a few minutes.

export type CheckInPhotosProps = {
  submissionId: string;
  checkInDate: string;
  photoIds: string[] | null;
  canUpload: boolean;
};

export function CheckInPhotos({ submissionId, checkInDate, photoIds, canUpload }: CheckInPhotosProps) {
  const t = useT();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('photo') as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) {
      setMessage('Choose a photo first.');
      return;
    }
    const problem = localPhotoProblem({ size: file.size, type: file.type });
    if (problem) {
      setMessage(problem);
      return;
    }

    setBusy(true);
    setMessage('Uploading...');
    const start = await startPhotoUpload({ submissionId, mime: file.type, size: file.size });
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
    if (!put || !put.ok) {
      setBusy(false);
      setMessage('The upload failed. Try again.');
      return;
    }
    const recorded = await recordPhoto({ submissionId, path: start.path, mime: file.type, size: file.size });
    setBusy(false);
    if (!recorded.ok) {
      setMessage(recorded.message);
      return;
    }
    formRef.current?.reset();
    setMessage('Photo saved.');
    router.refresh();
  }

  return (
    <div className="mt-3 space-y-3 border-t border-neutral-200 pt-3">
      <p className="text-sm font-medium text-neutral-900">{t('Photos')}</p>
      {photoIds === null ? (
        <p className="text-sm text-neutral-700">{t(SECTION_UNAVAILABLE)}</p>
      ) : photoIds.length === 0 ? (
        <p className="text-sm text-neutral-700">{t('No photos for this check-in yet.')}</p>
      ) : (
        <ul className="space-y-2">
          {photoIds.map((photoId, index) => (
            <li key={photoId}>
              <PhotoView
                mediaId={photoId}
                label={t('Show photo {0}', index + 1)}
                alt={t('Photo {0} from the check-in on {1}', index + 1, checkInDate)}
              />
            </li>
          ))}
        </ul>
      )}
      {canUpload ? (
        <form ref={formRef} onSubmit={upload} className="space-y-2">
          <label htmlFor={`photo-${submissionId}`} className="block text-sm font-medium text-neutral-900">
            {t('Add a photo to this check-in')}
          </label>
          <input
            id={`photo-${submissionId}`}
            name="photo"
            type="file"
            accept={PHOTO_ACCEPT}
            required
            disabled={busy}
            className="block w-full text-sm text-neutral-900"
          />
          <p className="text-sm text-neutral-700">{t('JPEG, PNG or WebP, up to 15 MB.')}</p>
          <button type="submit" disabled={busy} className={buttonClass}>
            {busy ? t('Uploading...') : t('Upload photo')}
          </button>
        </form>
      ) : null}
      {message ? (
        <p role="status" aria-live="polite" className="text-sm text-neutral-800">
          {t(message)}
        </p>
      ) : null}
    </div>
  );
}

function PhotoView({ mediaId, label, alt }: { mediaId: string; label: string; alt: string }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (url !== null) {
    // The URL is a signed link to private storage, so the image is shown as it is and not run through the optimiser.
    return (
      <Image
        src={url}
        alt={alt}
        width={1200}
        height={900}
        unoptimized
        className="h-auto max-h-96 w-auto max-w-full rounded-lg border border-neutral-200"
      />
    );
  }

  async function show() {
    setLoading(true);
    setMessage(null);
    const result = await getPhotoViewUrl(mediaId);
    setLoading(false);
    if (result.ok) setUrl(result.url);
    else setMessage(result.message);
  }

  return (
    <div className="space-y-1">
      <button type="button" onClick={show} disabled={loading} className={secondaryButtonClass}>
        {loading ? t('Opening...') : label}
      </button>
      {message ? <p className="text-sm text-neutral-800">{t(message)}</p> : null}
    </div>
  );
}
