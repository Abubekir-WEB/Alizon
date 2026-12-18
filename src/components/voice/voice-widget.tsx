'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { PhoneIcon, SendIcon } from '@/components/ui/icons';
import { MicIcon, StopIcon } from './icons';
import { inputField, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { CART_CHANGED_EVENT } from '@/lib/cart-cookie';
import { type ChoosableLocale, saveLocaleChoice } from '@/lib/locale-choice';
import { formatEthiopianMobile } from '@/lib/phone';

// The shopping helper (Milestone 8, docs/milestone-8-plan.md §2). Loaded only
// when the header's Talk button is tapped (tour-loader.tsx). The microphone is
// asked for only after "Start"; recordings go to /api/voice/stt and are never
// kept; replies are shown as captions first and spoken after (am and en only:
// Gemini lists no Afaan Oromoo speech, so Oromoo is typed). Every cart change
// and the way to checkout wait for a tap on Yes (or a spoken yes).

type Labels = Record<string, string> & { errors: Record<string, string> };
type Status = { on: boolean; reason?: 'disabled' | 'busy' | 'budget'; listen: boolean; speak: boolean; labels: Labels };
type Turn = { role: 'shopper' | 'assistant'; text: string };
type Slot = { id: number; label: string };
type Action =
  | { type: 'products'; products: { id: number; name: string; size: string; price: string; inStock: boolean; href: string }[] }
  | { type: 'zones'; zones: { id: number; name: string; fee: string }[] }
  | { type: 'slots'; slots: Slot[] }
  | { type: 'slot'; slot: Slot }
  | { type: 'navigate'; href: string }
  | { type: 'cart-changed' }
  | { type: 'language'; locale: ChoosableLocale }
  | { type: 'tour' }
  | { type: 'contact'; phone: string | null; telegram: string | null };
type Panel = Extract<Action, { type: 'products' | 'zones' | 'slots' | 'contact' }>;
type Reply = { status?: string; reply?: string; actions?: Action[]; confirm?: { summary: string; token: string } };
type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';

/** Words from the Talk button (voice-button.tsx), for before the helper's own words arrive. */
export type VoiceWidgetProps = { locale: string; onClose: () => void };

const MAX_SECONDS = 15;
/** Quiet for this long after speech: the recording stops by itself. */
const SILENCE_MS = 1200;
const MUTE_KEY = 'alizon.voice.muted';
const MIC_KEY = 'alizon.voice.mic';

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
};

export function VoiceWidget({ locale, onClose }: VoiceWidgetProps) {
  const router = useRouter();
  // Shown before the status (and its labels) arrives: the Talk button carries them (voice-button.tsx).
  const [first] = useState(() => ({ ...(document.querySelector<HTMLElement>('[data-voice-start]')?.dataset ?? {}) }));
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [secondsLeft, setSecondsLeft] = useState(MAX_SECONDS);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [confirm, setConfirm] = useState<Reply['confirm'] | null>(null);
  const [chosenSlot, setChosenSlot] = useState<Slot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [muted, setMuted] = useState(() => read(MUTE_KEY) === '1');
  const [micExplained, setMicExplained] = useState(() => read(MIC_KEY) === '1');
  const recorder = useRef<MediaRecorder | null>(null);
  const stopTapped = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const main = useRef<HTMLButtonElement | null>(null);
  const captions = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    fetch(`/api/voice/status?locale=${locale}`)
      .then((response) => (response.ok ? (response.json() as Promise<Status>) : Promise.reject(new Error('status'))))
      .then((value) => {
        setStatus(value);
        if (!value.listen) setTyping(true);
      })
      .catch(() => setFailed(true));
  }, [locale]);

  // Braces: an effect may return only a cleanup, and Chrome's scrollIntoView now returns a Promise.
  useEffect(() => {
    main.current?.focus();
  }, [status]);
  useEffect(() => {
    captions.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [turns]);

  const stopAll = useCallback(() => {
    if (recorder.current?.state === 'recording') {
      recorder.current.onstop = () => recorder.current?.stream.getTracks().forEach((track) => track.stop());
      recorder.current.stop();
    }
    audio.current?.pause();
    audio.current = null;
    setPhase('idle');
  }, []);

  const close = useCallback(() => {
    stopAll();
    onClose();
  }, [onClose, stopAll]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  useEffect(() => () => stopAll(), [stopAll]);

  if (!status) {
    return (
      <Sheet locale={locale}>
        <p role="status">{failed ? first.failed : first.loading}</p>
        <div className="flex flex-wrap gap-2">
          {failed && (
            <Link href={`/${locale}/search`} className={outlineButton}>
              {first.search}
            </Link>
          )}
          <button type="button" onClick={close} className={outlineButton}>
            {first.close}
          </button>
        </div>
      </Sheet>
    );
  }
  const labels = status.labels;

  async function speak(text: string) {
    if (muted || !status?.speak) return setPhase('idle');
    setPhase('speaking');
    try {
      const response = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, locale }),
      });
      if (!response.ok) return setPhase('idle');
      const player = new Audio(URL.createObjectURL(await response.blob()));
      audio.current = player;
      player.onended = () => setPhase('idle');
      await player.play();
    } catch {
      setPhase('idle');
    }
  }

  function act(actions: Action[]) {
    for (const action of actions) {
      switch (action.type) {
        case 'products':
        case 'zones':
        case 'slots':
        case 'contact':
          setPanel(action);
          break;
        case 'slot':
          setChosenSlot(action.slot);
          setPanel(null);
          break;
        case 'navigate':
          router.push(action.href);
          break;
        case 'cart-changed':
          window.dispatchEvent(new Event(CART_CHANGED_EVENT));
          router.refresh();
          break;
        case 'language':
          saveLocaleChoice(action.locale);
          stopAll();
          location.assign(location.pathname.replace(/^\/(am|om|en)(?=\/|$)/, `/${action.locale}`) + location.search);
          break;
        case 'tour':
          stopAll();
          // The Help menu's "Show me how to order" link: the tour loader opens the tour (and closes this).
          document.querySelector<HTMLElement>('[data-tour-start]')?.click();
          break;
      }
    }
  }

  /** Shows the reply as a caption at once, then speaks it. */
  async function handle(response: Response) {
    const data = (await response.json().catch(() => ({}))) as Reply;
    if (!response.ok || data.status === 'disabled' || data.status === 'budget' || data.status === 'busy') {
      setError(data.reply ?? labels.errors.failed);
      if (data.status === 'busy' || response.status === 503) setTyping(true);
      return setPhase('idle');
    }
    setError(null);
    setConfirm(data.confirm ?? null);
    if (data.reply) setTurns((all) => [...all, { role: 'assistant', text: data.reply! }]);
    act(data.actions ?? []);
    if (data.reply) await speak(data.reply);
    else setPhase('idle');
  }

  async function ask(body: Record<string, unknown>, said?: string) {
    if (said) setTurns((all) => [...all, { role: 'shopper', text: said }]);
    setPhase('thinking');
    setError(null);
    try {
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          locale,
          history: turns.slice(-6).map((turn) => ({ role: turn.role, text: turn.text.slice(0, 300) })),
          chosenSlotId: chosenSlot?.id ?? null,
          ...(confirm && !body.confirm && { pending: confirm.token }),
          ...body,
        }),
      });
      await handle(response);
    } catch {
      setError(labels.errors.network);
      setPhase('idle');
    }
  }

  async function sendRecording(blob: Blob) {
    setPhase('thinking');
    const form = new FormData();
    form.set('locale', locale);
    form.set('audio', blob, 'speech');
    try {
      const response = await fetch('/api/voice/stt', { method: 'POST', body: form });
      const data = (await response.json().catch(() => ({}))) as { text?: string; reply?: string; error?: string };
      if (!response.ok) {
        setError(data.reply ?? labels.errors.failed);
        setTyping(true);
        return setPhase('idle');
      }
      if (data.text) setTurns((all) => [...all, { role: 'shopper', text: data.text! }]);
      if (data.reply) {
        setTurns((all) => [...all, { role: 'assistant', text: data.reply! }]);
        return speak(data.reply);
      }
      await ask({ text: data.text });
    } catch {
      setError(labels.errors.network);
      setPhase('idle');
    }
  }

  async function listen() {
    setMicExplained(true);
    write(MIC_KEY, '1');
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(labels.errors.unsupported);
      return setTyping(true);
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (problem) {
      const name = (problem as DOMException).name;
      setError(name === 'NotAllowedError' || name === 'SecurityError' ? labels.errors.denied : name === 'NotFoundError' ? labels.errors.noMic : labels.errors.unsupported);
      return setTyping(true);
    }
    const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
    const rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 24_000 });
    const chunks: Blob[] = [];
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const startedAt = performance.now();
    let heard = false;
    let quietSince = startedAt;
    let shown = MAX_SECONDS;

    rec.ondataavailable = (event) => chunks.push(event.data);
    rec.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
      // A quiet voice may not reach the level meter: a tapped Stop always sends.
      if (!heard && !stopTapped.current) {
        setTurns((all) => [...all, { role: 'assistant', text: labels.sayAgain }]);
        return setPhase('idle');
      }
      void sendRecording(new Blob(chunks, { type: rec.mimeType }));
    };
    // Stops after SILENCE_MS of quiet once the shopper has spoken, or at MAX_SECONDS.
    const tick = () => {
      if (rec.state !== 'recording') return;
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
      const now = performance.now();
      if (peak > 12) {
        heard = true;
        quietSince = now;
      }
      if ((heard && now - quietSince > SILENCE_MS) || now - startedAt > MAX_SECONDS * 1000) return rec.stop();
      const left = Math.ceil(MAX_SECONDS - (now - startedAt) / 1000);
      if (left !== shown) setSecondsLeft((shown = left));
      requestAnimationFrame(tick);
    };
    recorder.current = rec;
    stopTapped.current = false;
    rec.start();
    setSecondsLeft(MAX_SECONDS);
    setPhase('listening');
    requestAnimationFrame(tick);
  }

  function onType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem('question') as HTMLInputElement;
    const text = field.value.trim();
    if (!text || phase === 'thinking') return;
    field.value = '';
    void ask({ text }, text);
  }

  const off = !status.on;
  const busy = phase === 'thinking';
  const phaseText =
    phase === 'listening'
      ? labels.listening.replace('{seconds}', String(secondsLeft))
      : phase === 'thinking'
        ? labels.thinking
        : phase === 'speaking'
          ? labels.speaking
          : '';
  const offText = status.reason ? labels.errors[status.reason] : labels.errors.disabled;

  return (
    <Sheet locale={locale}>
      <div className="flex items-start justify-between gap-2">
        <h2 id="voice-title" className="text-xl font-semibold text-primary-container">
          {labels.title}
        </h2>
        <button type="button" onClick={close} className={outlineButton}>
          {labels.close}
        </button>
      </div>
      <p className="text-sm">
        {labels.notice}{' '}
        <Link href={`/${locale}/privacy#voice`} className={`${textLink} align-middle`}>
          {labels.privacy}
        </Link>
      </p>

      {turns.length === 0 && !off && <p>{labels.intro}</p>}
      {turns.length > 0 && (
        <ol ref={captions} aria-live="polite" className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          {turns.map((turn, index) => (
            <li key={index} className={turn.role === 'shopper' ? 'self-end rounded-md bg-surface-container-low px-3 py-2' : 'px-1'}>
              <span className="font-semibold">{turn.role === 'shopper' ? labels.you : labels.helper}: </span>
              {turn.text}
            </li>
          ))}
        </ol>
      )}

      {panel && <PanelView panel={panel} labels={labels} onTap={(tap) => ask({ tap })} disabled={busy} />}
      {chosenSlot && !confirm && (
        <button type="button" disabled={busy} onClick={() => ask({ tap: { tool: 'go_to_checkout', args: {} } })} className={outlineButton}>
          {labels.goToCheckout}
        </button>
      )}

      {confirm && (
        <div className="flex flex-col gap-2 rounded-md border-2 border-primary p-3">
          <p className="font-semibold">{confirm.summary}</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => ask({ confirm: { token: confirm.token, answer: 'yes' } }, labels.yes)} className={`${primaryButton} flex-1`}>
              {labels.yes}
            </button>
            <button type="button" disabled={busy} onClick={() => ask({ confirm: { token: confirm.token, answer: 'no' } }, labels.no)} className={`${outlineButton} flex-1`}>
              {labels.no}
            </button>
          </div>
        </div>
      )}

      {(error || off) && (
        <div role="alert" className="flex flex-col items-start gap-2 rounded-md border-2 border-error p-3">
          <p>{error ?? offText}</p>
          {off && (
            <Link href={`/${locale}/search`} className={outlineButton}>
              {labels.searchInstead}
            </Link>
          )}
        </div>
      )}

      <p role="status" className="min-h-6 text-sm font-semibold">
        {phaseText}
      </p>

      {!off &&
        (typing ? (
          <form onSubmit={onType} className="flex flex-col gap-2">
            {!status.listen && <p className="text-sm">{labels.typeOnly}</p>}
            <div className="flex gap-2">
              <input
                name="question"
                aria-label={labels.typeLabel}
                placeholder={labels.typePlaceholder}
                maxLength={300}
                autoComplete="off"
                enterKeyHint="send"
                className={inputField}
              />
              <button ref={main} type="submit" disabled={busy} className={confirm ? outlineButton : `${primaryButton} shrink-0`}>
                <SendIcon className="size-5" />
                {labels.send}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-2">
            {!micExplained && <p className="text-sm">{labels.micExplain}</p>}
            {phase === 'listening' || phase === 'speaking' ? (
              <button ref={main} type="button" onClick={
                  phase === 'listening'
                    ? () => {
                        stopTapped.current = true;
                        recorder.current?.stop();
                      }
                    : stopAll
                } className={primaryButton}>
                <StopIcon className="size-5" />
                {labels.stop}
              </button>
            ) : (
              <button ref={main} type="button" disabled={busy} onClick={() => void listen()} className={confirm ? outlineButton : primaryButton}>
                <MicIcon className="size-5" />
                {micExplained ? labels.tapToTalk : labels.start}
              </button>
            )}
          </div>
        ))}

      <div className="flex flex-wrap gap-x-4">
        {!off && status.listen && (
          <button type="button" onClick={() => setTyping(!typing)} className={textLink}>
            {typing ? labels.tapToTalk : labels.typeInstead}
          </button>
        )}
        {status.speak && (
          <button
            type="button"
            aria-pressed={muted}
            onClick={() => {
              write(MUTE_KEY, muted ? null : '1');
              if (!muted) audio.current?.pause();
              setMuted(!muted);
            }}
            className={textLink}
          >
            {muted ? labels.unmute : labels.mute}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => ask({ tap: { tool: 'contact_store', args: {} } })} className={textLink}>
          {labels.contact}
        </button>
      </div>
    </Sheet>
  );
}

function Sheet({ locale, children }: { locale: string; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="false" aria-labelledby="voice-title" lang={locale} className="fixed inset-x-0 bottom-0 z-50 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-h-[85dvh] max-w-xl flex-col gap-3 overflow-y-auto rounded-md border border-outline-variant bg-surface p-4 shadow-md">
        {children}
      </div>
    </div>
  );
}

function PanelView({
  panel,
  labels,
  onTap,
  disabled,
}: {
  panel: Panel;
  labels: Labels;
  onTap: (tap: { tool: string; args: Record<string, number> }) => void;
  disabled: boolean;
}) {
  const choice = `${outlineButton} w-full justify-start text-left`;
  switch (panel.type) {
    case 'products':
      return (
        <ul className="flex flex-col gap-2">
          {panel.products.map((product) => (
            <li key={product.id}>
              <Link href={product.href} className={`${choice} flex-wrap py-2`}>
                <span>
                  {product.name} · {product.size}
                </span>
                <span className="font-normal text-on-surface">{product.inStock ? product.price : labels.outOfStock}</span>
              </Link>
            </li>
          ))}
        </ul>
      );
    case 'zones':
      return (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold">{labels.chooseArea}</legend>
          {panel.zones.map((zone) => (
            <button key={zone.id} type="button" disabled={disabled} onClick={() => onTap({ tool: 'list_delivery_slots', args: { zoneId: zone.id } })} className={choice}>
              {zone.name} · {zone.fee}
            </button>
          ))}
        </fieldset>
      );
    case 'slots':
      return (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold">{labels.chooseTime}</legend>
          {panel.slots.slice(0, 8).map((slot) => (
            <button key={slot.id} type="button" disabled={disabled} onClick={() => onTap({ tool: 'choose_delivery_slot', args: { slotId: slot.id } })} className={choice}>
              {slot.label}
            </button>
          ))}
        </fieldset>
      );
    case 'contact':
      return (
        <div className="flex flex-wrap gap-2">
          {panel.phone && (
            <a href={`tel:${panel.phone}`} className={outlineButton}>
              <PhoneIcon className="size-5" />
              {labels.call.replace('{phone}', formatEthiopianMobile(panel.phone))}
            </a>
          )}
          {panel.telegram && (
            <a href={`https://t.me/${panel.telegram}`} rel="noopener noreferrer" className={outlineButton}>
              <SendIcon className="size-5" />
              {labels.telegram}
            </a>
          )}
        </div>
      );
  }
}
