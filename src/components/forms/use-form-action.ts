'use client';

import { unstable_rethrow } from 'next/navigation';
import { type FormEvent, useActionState, useState, useTransition } from 'react';

/**
 * A form wired to a Server Action that works without JavaScript and survives
 * a lost connection with it.
 *
 * - Without JavaScript (or before it loads), `formAction` makes the browser
 *   post the form; the server runs the action and sends the page back with
 *   the new state (React's progressive enhancement, useActionState). On pages
 *   that stream part of their content, the action redirects instead (see
 *   isPlainFormPost in src/actions/request.ts).
 * - With JavaScript, `onSubmit` calls the action itself inside a transition.
 *   A failed request (no network, server error) shows `failed(state)` instead
 *   of the error page, and a second tap while the first is on its way is ignored.
 *
 * A redirect from the action is passed on to Next.js, which is already
 * opening the new page.
 *
 * `submit` replaces the action when JavaScript runs (default: the action
 * itself), e.g. a fetch to a route handler with a smaller answer, or a check
 * in the browser before the action. `update` replaces the shown state (e.g.
 * to clear a field's error once it is fixed).
 */
export function useFormAction<State>(
  action: (state: Awaited<State>, formData: FormData) => Promise<State>,
  initialState: Awaited<State>,
  failed: (state: Awaited<State>) => Awaited<State>,
  submit: (state: Awaited<State>, formData: FormData) => Promise<State> = action,
) {
  const [serverState, formAction] = useActionState(action, initialState);
  const [clientState, setClientState] = useState<Awaited<State> | null>(null);
  const [pending, startTransition] = useTransition();
  const state = clientState ?? serverState;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    // React skips the form's action when onSubmit prevents the default.
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    // The button that was tapped, as a browser would send it.
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    if ((submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) && submitter.name) {
      formData.append(submitter.name, submitter.value);
    }
    startTransition(async () => {
      let next: Awaited<State>;
      try {
        next = await submit(state, formData);
      } catch (error) {
        unstable_rethrow(error);
        next = failed(state);
      }
      startTransition(() => setClientState(next));
    });
  }

  return { state, formAction, onSubmit, pending, update: setClientState };
}
