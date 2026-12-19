'use client';

import { type ReactNode, useActionState, useSyncExternalStore } from 'react';
import { csvImportAction, type ImportState } from '@/actions/admin/catalog';
import type { PreviewRow } from '@/server/admin/product-import';

export type CsvImportLabels = {
  file: string;
  fileHint: string;
  check: string;
  checking: string;
  save: string;
  saving: string;
  failed: string;
  /** Raw text with {created} and {updated}. */
  saved: string;
  hasErrors: string;
  /** Raw text with {line}. */
  line: string;
  changes: string;
  kinds: Record<PreviewRow['kind'], string>;
  badFile: Record<string, string>;
  problems: Record<string, string>;
};

const subscribeNever = () => () => {};

/**
 * The CSV import (needs JavaScript): choose a file, see what each row would
 * do, then save all rows at once. The server checks the file again when it
 * saves. Text comes translated from the page (next-intl runs on the server).
 *
 * "Check the file" stays disabled until this component runs: posted before
 * the JavaScript files arrive (a slow network), an action-state form gets a
 * server error from Next 16 instead of the preview.
 */
export function CsvImport({ locale, labels }: { locale: string; labels: CsvImportLabels }) {
  const [state, send, pending] = useActionState<ImportState, FormData>(csvImportAction, { step: 'start' });
  // false in the server's HTML and while hydrating, true once React runs here.
  const running = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );

  return (
    <div className="flex flex-col gap-4">
      <form action={send} className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="intent" value="preview" />
        <div className="flex flex-col gap-1">
          <label htmlFor="csv-file" className="font-semibold">
            {labels.file}
          </label>
          <p id="csv-file-hint" className="text-sm text-on-surface-variant">
            {labels.fileHint}
          </p>
          <input
            id="csv-file"
            name="file"
            type="file"
            accept=".csv,text/csv"
            required
            aria-describedby="csv-file-hint"
            className="min-h-12 w-full rounded-md border border-outline bg-surface px-3 py-2 file:me-3 file:min-h-10 file:rounded-md file:border-0 file:bg-surface-container-low file:px-3 file:font-semibold file:text-primary"
          />
        </div>
        <button
          type="submit"
          disabled={!running}
          aria-disabled={pending || undefined}
          className="inline-flex min-h-12 items-center justify-center rounded-md border-2 border-primary bg-surface px-3 font-semibold text-primary hover:bg-surface-container-low disabled:cursor-wait disabled:opacity-60 aria-disabled:cursor-wait"
        >
          {pending ? labels.checking : labels.check}
        </button>
      </form>

      <div aria-live="polite" className="flex flex-col gap-4">
        {state.step === 'failed' && <Message tone="problem">{labels.failed}</Message>}
        {state.step === 'saved' && (
          <Message tone="done">
            {labels.saved.replace('{created}', String(state.created)).replace('{updated}', String(state.updated))}
          </Message>
        )}
        {state.step === 'preview' && state.preview.status === 'bad_file' && (
          <Message tone="problem">
            {labels.badFile[state.preview.problem]}
            {state.preview.columns && ` ${state.preview.columns.join(', ')}`}
          </Message>
        )}
        {state.step === 'preview' && state.preview.status === 'ok' && (
          <>
            <p role="status" className="font-semibold">
              {(['new', 'update', 'same', 'error'] as const)
                .map((kind) => `${labels.kinds[kind]}: ${state.preview.status === 'ok' ? state.preview.counts[kind] : 0}`)
                .join(' · ')}
            </p>
            {state.preview.counts.error > 0 ? (
              <Message tone="problem">{labels.hasErrors}</Message>
            ) : (
              <form action={send}>
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="intent" value="import" />
                <input type="hidden" name="csv" value={state.csv} />
                <button
                  type="submit"
                  aria-disabled={pending || undefined}
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 font-semibold text-white hover:bg-primary-container aria-disabled:cursor-wait"
                >
                  {pending ? labels.saving : labels.save}
                </button>
              </form>
            )}
            <ol className="flex flex-col divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface">
              {state.preview.rows.map((row) => (
                <li key={row.line} className="flex flex-col gap-1 p-3">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm text-on-surface-variant">{labels.line.replace('{line}', String(row.line))}</span>
                    <span className="font-semibold wrap-anywhere">{row.name || row.slug}</span>
                    <span
                      className={`rounded-md border-2 px-2 text-sm font-semibold ${row.kind === 'error' ? 'border-error text-error' : 'border-primary text-primary'}`}
                    >
                      {labels.kinds[row.kind]}
                    </span>
                  </p>
                  {row.problems.map((problem, index) => (
                    <p key={index} className="text-sm font-semibold text-error">
                      <span translate="no">{problem.column}</span>: {labels.problems[problem.problem] ?? problem.problem}
                    </p>
                  ))}
                  {row.changes.length > 0 && (
                    <p className="text-sm">
                      {labels.changes} <span translate="no">{row.changes.join(', ')}</span>
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

function Message({ tone, children }: { tone: 'done' | 'problem'; children: ReactNode }) {
  return (
    <p
      role={tone === 'problem' ? 'alert' : 'status'}
      className={`rounded-md border-2 bg-surface p-3 font-semibold ${tone === 'problem' ? 'border-error' : 'border-primary'}`}
    >
      {children}
    </p>
  );
}
