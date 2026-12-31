'use client';

import { useRef, useState, useTransition, type RefObject } from 'react';
import { createLibraryExercise, discardExerciseVideo, startExerciseVideoUpload } from '@/app/_actions/workout-templates';
import { Field } from '@/components/field';
import { buttonClass, inputClass, secondaryButtonClass } from '@/components/styles';
import { MUSCLE_GROUPS } from '@/lib/constants';
import type { LibraryExercise } from '@/lib/workout-templates';
import { useT } from '#language';

const TYPES = [
  { value: 'strength', label: 'Strength' },
  { value: 'cardio', label: 'Cardio' },
  { value: 'timed', label: 'Timed' },
  { value: 'mobility', label: 'Mobility' },
];

// A new exercise for this account's library. Saved, it is added to the top of the panel.
export function NewExerciseDialog({
  dialogRef,
  onCreated,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  onCreated: (exercise: LibraryExercise) => void;
}) {
  const t = useT();
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function close() {
    dialogRef.current?.close();
    formRef.current?.reset();
    setErrors({});
    setMessage(null);
  }

  function submit(formData: FormData) {
    const input = {
      name: String(formData.get('name') ?? ''),
      type: String(formData.get('type') ?? ''),
      muscleGroup: String(formData.get('muscleGroup') ?? ''),
      equipment: String(formData.get('equipment') ?? ''),
      description: String(formData.get('description') ?? ''),
      videoUrl: String(formData.get('videoUrl') ?? ''),
    };
    const picked = formData.get('videoFile');
    const file = picked instanceof File && picked.size > 0 ? picked : null;
    startTransition(async () => {
      if (file && input.videoUrl.trim() !== '') {
        setErrors({ videoUrl: 'Choose a video file or a link, not both.' });
        return;
      }
      setErrors({});
      setMessage(null);
      // The clip goes to storage first; the exercise then points at it. A clip whose exercise is not saved is removed again.
      let videoPath: string | undefined;
      if (file) {
        const started = await startExerciseVideoUpload({ type: file.type, size: file.size });
        if (!started.ok) {
          setMessage(started.error);
          return;
        }
        const sent = await fetch(started.url, {
          method: 'PUT',
          headers: { 'content-type': file.type, 'x-upsert': 'false' },
          body: file,
        }).catch(() => null);
        if (!sent?.ok) {
          setMessage('The video could not be uploaded. Try again.');
          return;
        }
        videoPath = started.path;
      }
      const result = await createLibraryExercise({ ...input, videoPath });
      if (!result.ok) {
        if (videoPath) await discardExerciseVideo(videoPath);
        setErrors(result.errors ?? {});
        setMessage(result.error ?? null);
        return;
      }
      onCreated(result.exercise);
      close();
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="new-exercise-title"
      className="m-auto w-[min(92vw,32rem)] rounded-lg border border-neutral-200 bg-white p-0 shadow-xl backdrop:bg-black/40"
    >
      <form ref={formRef} action={submit} className="space-y-4 p-5" noValidate>
        <h2 id="new-exercise-title" className="text-lg font-semibold text-neutral-900">
          {t('New exercise')}
        </h2>
        <Field id="ex-name" label={t('Name')} error={errors.name}>
          <input id="ex-name" name="name" type="text" maxLength={80} className={inputClass} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ex-type" label={t('Type')} error={errors.type}>
            <select id="ex-type" name="type" defaultValue="strength" className={inputClass}>
              {TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {t(type.label)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="ex-muscle" label={t('Muscle group')} error={errors.muscleGroup}>
            <select id="ex-muscle" name="muscleGroup" defaultValue="" className={inputClass}>
              <option value="" disabled>
                {t('Choose')}
              </option>
              {MUSCLE_GROUPS.map((group) => (
                <option key={group} value={group}>
                  {t(group)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field id="ex-equipment" label={t('Equipment (optional)')} error={errors.equipment}>
          <input id="ex-equipment" name="equipment" type="text" maxLength={80} className={inputClass} />
        </Field>
        <Field id="ex-description" label={t('Description (optional)')} error={errors.description}>
          <textarea id="ex-description" name="description" rows={3} maxLength={1000} className={inputClass} />
        </Field>
        <Field id="ex-file" label={t('Video file (optional)')} hint={t('MP4, MOV or WebM, up to 100 MB. Or use a link below, not both.')} error={errors.videoFile}>
          <input id="ex-file" name="videoFile" type="file" accept="video/mp4,video/quicktime,video/webm" className={inputClass} />
        </Field>
        <Field id="ex-video" label={t('Video link (optional)')} hint={t('A secure link that starts with https://.')} error={errors.videoUrl}>
          <input id="ex-video" name="videoUrl" type="url" maxLength={500} className={inputClass} />
        </Field>
        {message ? (
          <p role="alert" className="text-sm text-red-700">
            {t(message)}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={close} className={secondaryButtonClass}>
            {t('Cancel')}
          </button>
          <button type="submit" disabled={isPending} className={buttonClass}>
            {isPending ? t('Saving...') : t('Add to library')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
