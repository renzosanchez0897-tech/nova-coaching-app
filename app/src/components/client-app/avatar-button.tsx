'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { finishAvatarUpload, removeAvatar, startAvatarUpload } from '@/app/app/_actions/avatar';
import { BottomSheet } from './bottom-sheet';
import { Icon } from './icons';
import { useT } from '#language';

const SIDE = 512;

// Crops the photo to a centred square and shrinks it to 512 px, as a JPEG. Phones' large photos (and HEIC on Safari)
// become a small file that loads fast everywhere.
async function squareJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(SIDE, side);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no_canvas');
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no_blob'))), 'image/jpeg', 0.86));
}

function Picture({ url, initials, className }: { url: string | null; initials: string; className: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}>
      {url ? (
        // A signed storage link that changes on each visit, so the image optimiser has nothing to cache.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </span>
  );
}

// The round picture on Home. Tapping it opens a sheet to add, change or remove the client's own photo.
export function AvatarButton({ initialUrl, initials }: { initialUrl: string | null; initials: string }) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(initialUrl);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setMessage('Saving your photo...');
    try {
      const blob = await squareJpeg(file).catch(() => null);
      if (!blob) {
        setMessage('That photo could not be read. Try a jpeg or png.');
        return;
      }
      const start = await startAvatarUpload({ mime: 'image/jpeg', size: blob.size });
      if (!start.ok) {
        setMessage(start.message);
        return;
      }
      const put = await fetch(start.url, { method: 'PUT', headers: { 'content-type': 'image/jpeg', 'x-upsert': 'false' }, body: blob }).catch(() => null);
      if (!put || !put.ok) {
        setMessage('The upload failed. Try again.');
        return;
      }
      const done = await finishAvatarUpload({ path: start.path });
      if (!done.ok) {
        setMessage(done.message);
        return;
      }
      setUrl(done.url);
      setMessage(null);
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function remove() {
    setBusy(true);
    const done = await removeAvatar().catch(() => null);
    setBusy(false);
    if (!done || !done.ok) {
      setMessage('The photo could not be removed. Try again.');
      return;
    }
    setUrl(null);
    setMessage(null);
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={url ? t('Change your profile photo') : t('Add a profile photo')}
        className="relative mt-7 shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <Picture
          url={url}
          initials={initials}
          className="h-[72px] w-[72px] border-[3px] border-[#5eead4]/40 bg-white/10 text-xl font-bold text-white shadow-[0_0_0_6px_rgba(45,212,191,0.12)]"
        />
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--brand-strong)] text-white ring-2 ring-[var(--hero-base)]"
        >
          <Icon name="camera" size={14} />
        </span>
      </button>

      <BottomSheet open={open} onClose={() => setOpen(false)} eyebrow={t('Profile')} title={t('Your photo')}>
        <div className="flex flex-col items-center gap-5 pb-2">
          <Picture
            url={url}
            initials={initials}
            className="h-32 w-32 border-[3px] border-[var(--card-line)] bg-[var(--brand-tint)] text-4xl font-bold text-[var(--brand-text)]"
          />
          <input
            ref={input}
            type="file"
            accept="image/*"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="bg-primary flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-base font-semibold text-white disabled:opacity-60"
          >
            <Icon name="camera" size={18} />
            {url ? t('Change photo') : t('Add a photo')}
          </button>
          {url ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
              className="min-h-11 w-full rounded-full border border-[var(--card-line)] text-sm font-semibold text-[var(--ink-2)] disabled:opacity-60"
            >
              {t('Remove photo')}
            </button>
          ) : null}
          <p role="status" className="min-h-5 text-center text-sm text-[var(--ink-3)]">
            {t.maybe(message) ?? t('Only you and your coach team can see it.')}
          </p>
        </div>
      </BottomSheet>
    </>
  );
}
