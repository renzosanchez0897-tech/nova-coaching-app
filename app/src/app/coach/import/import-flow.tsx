'use client';

import { useState } from 'react';
import { createImportUpload, dryRunImport, runImportFromUpload } from '@/app/_actions/import';
import { buttonClass, cardClass, inputClass, secondaryButtonClass, sectionTitleClass } from '@/components/styles';
import { localIsoDate } from '@/lib/dates';
import { reviewProblems, type DryRunSummary } from '@/lib/import/review';
import { TYPE_LABELS } from '@/lib/import/labels';
import type { ImportRunResult } from '@/lib/import/run';
import { useT } from '#language';

const MAX_ZIP_BYTES = 200 * 1024 * 1024;

// A server call that throws, rather than answering, must not leave the page on a working step. The error text is not
// shown: it could carry a value from the file.
const CHECK_STOPPED = 'The check stopped unexpectedly. Nothing was written. Try again.';
const IMPORT_UNCONFIRMED = 'The import may not have finished. Check Past imports before you run it again.';

type Stage =
  | { step: 'start' }
  | { step: 'working'; message: string }
  | { step: 'review'; path: string; source: string; today: string; summary: DryRunSummary; allowed: string[] }
  | { step: 'result'; result: ImportRunResult; source: string };

// The import, in order: upload, dry run, review, confirm, run, result. Nothing is written until the run.
export function ImportFlow() {
  const t = useT();
  const [stage, setStage] = useState<Stage>({ step: 'start' });
  const [message, setMessage] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);

  async function checkFile(form: FormData) {
    setMessage(null);
    const file = form.get('file');
    const source = String(form.get('source') ?? '').trim();
    if (!(file instanceof File) || file.size === 0) return setMessage('Choose the zip file to import.');
    if (file.size > MAX_ZIP_BYTES) return setMessage('The zip is larger than 200 MB.');
    if (source === '') return setMessage('Give the import a name.');
    const today = localIsoDate();
    setStage({ step: 'working', message: 'Uploading the file...' });
    const start = await createImportUpload().catch(() => null);
    if (start === null) {
      setStage({ step: 'start' });
      return setMessage(CHECK_STOPPED);
    }
    if (!start.ok) {
      setStage({ step: 'start' });
      return setMessage(start.message);
    }
    const put = await fetch(start.url, {
      method: 'PUT',
      headers: { 'content-type': 'application/zip', 'x-upsert': 'false' },
      body: file,
    }).catch(() => null);
    if (!put || !put.ok) {
      setStage({ step: 'start' });
      return setMessage('The upload failed. Try again.');
    }
    setStage({ step: 'working', message: 'Checking the file. Nothing is written yet.' });
    const dry = await dryRunImport({ path: start.path, source, today, allowUnder18ExternalIds: [] }).catch(() => null);
    if (dry === null) {
      setStage({ step: 'start' });
      return setMessage(CHECK_STOPPED);
    }
    if (!dry.ok) {
      setStage({ step: 'start' });
      return setMessage(dry.message);
    }
    setConsent(false);
    setStage({ step: 'review', path: start.path, source, today, summary: dry.summary, allowed: [] });
  }

  async function recheck(current: Extract<Stage, { step: 'review' }>, allowed: string[]) {
    setMessage(null);
    setStage({ step: 'working', message: 'Checking again...' });
    const dry = await dryRunImport({ path: current.path, source: current.source, today: current.today, allowUnder18ExternalIds: allowed }).catch(
      () => null,
    );
    if (dry === null) {
      setStage(current);
      return setMessage(CHECK_STOPPED);
    }
    if (!dry.ok) {
      setStage(current);
      return setMessage(dry.message);
    }
    setStage({ ...current, summary: dry.summary, allowed });
  }

  async function run(current: Extract<Stage, { step: 'review' }>) {
    setMessage(null);
    setStage({ step: 'working', message: 'Importing. This can take a minute.' });
    const result = await runImportFromUpload({
      path: current.path,
      source: current.source,
      today: current.today,
      coachConfirmed: consent,
      allowUnder18ExternalIds: current.allowed,
    }).catch(() => null);
    if (result === null) {
      setStage({ step: 'start' });
      return setMessage(IMPORT_UNCONFIRMED);
    }
    setStage({ step: 'result', result, source: current.source });
  }

  if (stage.step === 'working') {
    return (
      <section className={cardClass} aria-live="polite">
        <p className="text-neutral-800">{stage.message}</p>
      </section>
    );
  }

  if (stage.step === 'result') {
    return <ImportResult result={stage.result} onAgain={() => setStage({ step: 'start' })} />;
  }

  if (stage.step === 'review') {
    const problems = reviewProblems(stage.summary, { allowed: stage.allowed, consentTicked: consent });
    return (
      <section className="space-y-4" aria-labelledby="review-title">
        <div className={`${cardClass} space-y-3`}>
          <h2 id="review-title" className={sectionTitleClass}>{t('Review the import')}</h2>
          <p className="text-sm text-neutral-700">{t('Nothing has been written yet. Read this list, tick what you need, then run the import.')}</p>
          {stage.summary.fileProblems.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-red-800">
              {stage.summary.fileProblems.map((item) => (
                <li key={`${item.file}-${item.code}`}>{item.file}: {item.message}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-neutral-800">{t('Every required file is present and readable.')}</p>
          )}
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{t('Counts by type')}</caption>
            <thead>
              <tr className="border-b border-neutral-200">
                <th scope="col" className="py-1 font-medium">{t('Type')}</th>
                <th scope="col" className="py-1 font-medium">{t('Rows')}</th>
                <th scope="col" className="py-1 font-medium">{t('Ready')}</th>
                <th scope="col" className="py-1 font-medium">{t('With errors')}</th>
                <th scope="col" className="py-1 font-medium">{t('Warnings')}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(stage.summary.counts)
                .filter(([, count]) => count.rows > 0)
                .map(([type, count]) => (
                  <tr key={type} className="border-b border-neutral-100">
                    <th scope="row" className="py-1 font-normal">{t(TYPE_LABELS[type as keyof typeof TYPE_LABELS])}</th>
                    <td className="py-1">{count.rows}</td>
                    <td className="py-1">{count.ready}</td>
                    <td className="py-1">{count.errors}</td>
                    <td className="py-1">{count.warnings}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="text-sm text-neutral-800">
            {t('Clients: {0} new, {1} matched to a client already in the import source.', stage.summary.clients.new, stage.summary.clients.matched)}
          </p>
          <p className="text-sm text-neutral-800">
            {t('Exercises: {0} matched to the library, {1} to be created. Foods: {2} matched, {3} matched by alias, {4} kept as text. No food is created.', stage.summary.matching.exercises.matched, stage.summary.matching.exercises.created, stage.summary.matching.foods.matched, stage.summary.matching.foods.matchedByAlias, stage.summary.matching.foods.keptAsText)}
          </p>
        </div>

        {stage.summary.conflicts.length > 0 ? (
          <div className={`${cardClass} space-y-2`}>
            <h3 className="font-medium text-neutral-900">{t('Conflicts: not imported')}</h3>
            <p className="text-sm text-neutral-700">{t('The email belongs to another client. These rows cannot be ticked through. Fix the email in the file, or the existing client, and check again.')}</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-800">
              {stage.summary.conflicts.map((item) => (
                <li key={item.externalId}>{t('Row {0} (code {1})', item.row, item.externalId)}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {stage.summary.under18.length > 0 ? (
          <fieldset className={`${cardClass} space-y-2`}>
            <legend className="font-medium text-neutral-900">{t('Clients under 18')}</legend>
            <p className="text-sm text-neutral-700">{t('A client under 18 is not imported unless you tick their box. Ticking it is your decision.')}</p>
            {stage.summary.under18.map((client) => (
              <label key={client.externalId} className="flex items-center gap-2 text-sm text-neutral-800">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-primary"
                  checked={stage.allowed.includes(client.externalId)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...stage.allowed, client.externalId]
                      : stage.allowed.filter((id) => id !== client.externalId);
                    setStage({ ...stage, allowed: next });
                  }}
                />
                {t('Import code {0} (row {1}) even though the client is under 18', client.externalId, client.row)}
              </label>
            ))}
            <button type="button" className={secondaryButtonClass} onClick={() => recheck(stage, stage.allowed)}>
              {t('Check again with these ticks')}
            </button>
          </fieldset>
        ) : null}

        {stage.summary.missingExercises.length > 0 ? (
          <div className={`${cardClass} space-y-2`}>
            <h3 className="font-medium text-neutral-900">{t('Exercises that will be created')}</h3>
            <p className="text-sm text-neutral-700">{t('These are not in your library. Each is created with the muscle group shown. Check them afterwards.')}</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-800">
              {stage.summary.missingExercises.map((item) => (
                <li key={item.name}>{item.name} · {t(item.muscle_group)}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {stage.summary.unsupported.length > 0 ? (
          <div className={`${cardClass} space-y-2`}>
            <h3 className="font-medium text-neutral-900">{t('Not imported yet')}</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-800">
              {stage.summary.unsupported.map((item) => (
                <li key={item.file}>{item.file}: {item.reason}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className={`${cardClass} space-y-2`}>
          <h3 className="font-medium text-neutral-900">{t('Photos')}</h3>
          <p className="text-sm text-neutral-800">
            {t('{0} found, {1} pass the checks. Videos are not supported yet ({2} skipped).', stage.summary.photos.found, stage.summary.photos.ready, stage.summary.photos.skippedVideo)}
          </p>
        </div>

        {stage.summary.issues.length > 0 ? (
          <div className={`${cardClass} space-y-2`}>
            <h3 className="font-medium text-neutral-900">{t('Every error and warning')}</h3>
            <ul className="space-y-1 text-sm text-neutral-800">
              {stage.summary.issues.map((item, index) => (
                <li key={`${item.file}-${item.row ?? 'file'}-${item.code}-${index}`}>
                  <span className={item.severity === 'error' ? 'text-red-800' : 'text-amber-900'}>
                    {item.severity === 'error' ? t('Error') : t('Warning')}
                  </span>
                  {' · '}
                  {item.file}
                  {item.row === null ? '' : t(', row {0}', item.row)}: {item.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className={`${cardClass} space-y-3`}>
          <label className="flex items-start gap-2 text-sm text-neutral-900">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5 accent-primary"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            <span>
              {t('I confirm that each client agreed to their health data being imported into this account. Required before the import runs.')}
            </span>
          </label>
          {problems.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-700">
              {problems.map((problem) => (
                <li key={problem}>{t(problem)}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} disabled={problems.length > 0 || !stage.summary.canApply} onClick={() => run(stage)}>
              {t('Run the import')}
            </button>
            <button type="button" className={secondaryButtonClass} onClick={() => setStage({ step: 'start' })}>
              {t('Start again')}
            </button>
          </div>
        </div>
        {message ? <p role="alert" className="text-sm text-red-800">{message}</p> : null}
      </section>
    );
  }

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="upload-title">
      <h2 id="upload-title" className={sectionTitleClass}>{t('Upload a zip file')}</h2>
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void checkFile(new FormData(event.currentTarget));
        }}
      >
        <div className="space-y-1">
          <label htmlFor="import-file" className="block text-sm font-medium text-neutral-800">{t('Zip file')}</label>
          <input id="import-file" name="file" type="file" accept=".zip,application/zip" className={inputClass} />
        </div>
        <div className="space-y-1">
          <label htmlFor="import-source" className="block text-sm font-medium text-neutral-800">{t('Name for this import')}</label>
          <input id="import-source" name="source" type="text" maxLength={40} className={inputClass} placeholder={t('for example old-app-2026')} />
          <p className="text-sm text-neutral-600">{t('Letters, digits, spaces, dots, dashes or underscores. Up to 40 characters.')}</p>
        </div>
        <p className="text-sm text-neutral-600">{t("The check uses today's date on this device.")}</p>
        <button type="submit" className={buttonClass}>{t('Upload and check')}</button>
      </form>
      {message ? <p role="alert" className="text-sm text-red-800">{message}</p> : null}
    </section>
  );
}

function ImportResult({ result, onAgain }: { result: ImportRunResult; onAgain: () => void }) {
  const t = useT();
  if (result.status === 'refused') {
    return (
      <section className={`${cardClass} space-y-3`}>
        <h2 className={sectionTitleClass}>{t('Nothing was imported')}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-800">
          {result.fileProblems.map((item) => (
            <li key={`${item.file}-${item.code}`}>{item.file}: {item.message}</li>
          ))}
        </ul>
        <button type="button" className={secondaryButtonClass} onClick={onAgain}>{t('Start again')}</button>
      </section>
    );
  }
  if (result.status === 'failed') {
    return (
      <section className={`${cardClass} space-y-3`}>
        <h2 className={sectionTitleClass}>{t('The import did not finish')}</h2>
        <p className="text-sm text-neutral-800">{result.message}</p>
        <button type="button" className={secondaryButtonClass} onClick={onAgain}>{t('Start again')}</button>
      </section>
    );
  }
  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="result-title">
      <h2 id="result-title" className={sectionTitleClass}>{t('Import finished')}</h2>
      <p className="text-sm text-neutral-800">{t('Batch id:')} <span className="font-mono">{result.batchId}</span>{t('. Keep it if you need to roll this import back.')}</p>
      <ul className="space-y-1 text-sm text-neutral-800">
        {Object.entries(result.counts).map(([table, actions]) => (
          <li key={table}>
            {t(TYPE_LABELS[table as keyof typeof TYPE_LABELS]) ?? table}: {Object.entries(actions).map(([action, n]) => `${n} ${action}`).join(', ')}
          </li>
        ))}
      </ul>
      <p className="text-sm text-neutral-800">
        {t('Exercises: {0} matched to the library, {1} created. Foods: {2} matched, {3} matched by alias, {4} kept as text.', result.matching.exercises.matched, result.matching.exercises.created, result.matching.foods.matched, result.matching.foods.matchedByAlias, result.matching.foods.keptAsText)}
      </p>
      {result.exercisesCreated.length > 0 ? (
        <p className="text-sm text-neutral-800">{t('Exercises created, to check:')} {result.exercisesCreated.map((item) => `${item.name} (${item.muscle_group})`).join(', ')}.</p>
      ) : null}
      <p className="text-sm text-neutral-800">{t('Photos stored: {0}. Failed: {1}.', result.photos.uploaded, result.photos.failed.length)}</p>
      {result.photos.failed.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-red-800">
          {result.photos.failed.map((item) => (
            <li key={`${item.path}-${item.reason}`}>{t('{0}: {1} ({2} attempts)', item.path, item.reason, item.attempts)}</li>
          ))}
        </ul>
      ) : null}
      <button type="button" className={secondaryButtonClass} onClick={onAgain}>{t('Import another file')}</button>
    </section>
  );
}
