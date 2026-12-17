// Gemini through its Interactions API (POST /v1beta/interactions), with plain
// fetch: no SDK. Shapes from the docs read on 2026-12-16 (aistudio.google.com/docs:
// transcribe, speech-generation, function-calling, audio). The key goes only in
// the x-goog-api-key header, from the server. Every request sets store: false,
// so Google keeps no interaction we could load again (free-tier data use is
// still Google's: see the privacy page). No `server-only` and only relative
// imports: scripts/voice-eval.ts runs this file with Node.
import {
  ProviderBusy,
  ProviderFailed,
  type SpeechProvider,
  type ToolCall,
  type ToolDeclaration,
  type VoiceLLMProvider,
  type VoiceLocale,
} from './provider.ts';

export type GeminiOptions = {
  apiKey: string;
  /** https://generativelanguage.googleapis.com, or the test stand-in. */
  base: string;
  sttModel: string;
  llmModel: string;
  ttsModel: string;
  ttsVoice: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/** Gemini Transcribe 1 lists Amharic (am-ET) and English; Afaan Oromoo is not listed. */
const TRANSCRIBE_LANGUAGES: Partial<Record<VoiceLocale, string>> = { am: 'am-ET', en: 'en-US' };
/** Gemini TTS lists Amharic and English; Afaan Oromoo is not listed. */
const SPEECH_LOCALES: readonly VoiceLocale[] = ['am', 'en'];
const MAX_VOCABULARY = 1000;

type Step = { type?: string; id?: string; name?: string; arguments?: unknown; content?: unknown };
type Content = { type?: string; text?: unknown; data?: unknown; mime_type?: unknown };

/** Raw 16-bit mono PCM ("audio/L16;rate=24000") gets a WAV header; a WAV stays as it is. */
function asWav(bytes: Uint8Array, mime: unknown): Uint8Array {
  const isWav = Buffer.from(bytes.subarray(0, 4)).toString('latin1') === 'RIFF';
  if (isWav || typeof mime !== 'string' || !/l16|pcm/i.test(mime)) return bytes;
  const rate = Number(/rate=(\d+)/i.exec(mime)?.[1] ?? 24_000);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + bytes.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(bytes.length, 40);
  return Buffer.concat([header, bytes]);
}

export function geminiProviders(options: GeminiOptions): { speech: SpeechProvider; llm: VoiceLLMProvider } {
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;

  async function interact(body: Record<string, unknown>): Promise<Step[]> {
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await doFetch(`${options.base}/v1beta/interactions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': options.apiKey },
          body: JSON.stringify({ ...body, store: false }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        throw new ProviderFailed(error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network');
      }
      if (response.status === 429) throw new ProviderBusy();
      // One retry on a passing server error; never on 429 (that only uses up more quota).
      if ((response.status === 500 || response.status === 503) && attempt === 0) continue;
      if (!response.ok) throw new ProviderFailed(response.status);
      const json = (await response.json().catch(() => null)) as { steps?: unknown } | null;
      if (!json || !Array.isArray(json.steps)) throw new ProviderFailed('bad_response');
      return json.steps as Step[];
    }
  }

  const outputs = (steps: Step[], type: string): Content[] =>
    steps
      .filter((step) => step.type === 'model_output' && Array.isArray(step.content))
      .flatMap((step) => step.content as Content[])
      .filter((item) => item?.type === type);
  const textOf = (steps: Step[]) =>
    outputs(steps, 'text')
      .map((item) => (typeof item.text === 'string' ? item.text : ''))
      .join(' ')
      .trim();

  const speech: SpeechProvider = {
    listenLocales: ['am', 'en'],
    voiceLocales: SPEECH_LOCALES,
    async transcribe({ audio, mimeType, locale, vocabulary }) {
      const language = TRANSCRIBE_LANGUAGES[locale];
      const steps = await interact({
        model: options.sttModel,
        input: [{ type: 'audio', data: Buffer.from(audio).toString('base64'), mime_type: mimeType }],
        generation_config: {
          transcription_config: {
            // Empty: the model detects the language (used by the evaluation for Afaan Oromoo).
            language_codes: language ? [language] : [],
            ...(vocabulary.length > 0 && { custom_vocabulary: vocabulary.slice(0, MAX_VOCABULARY) }),
          },
        },
      });
      return { text: textOf(steps) };
    },
    async synthesize({ text, locale }) {
      if (!SPEECH_LOCALES.includes(locale)) throw new ProviderFailed(400);
      const steps = await interact({
        model: options.ttsModel,
        input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
        // No sample_rate: the 3.x speech models reject it (400). They answer with WAV; older ones with raw 24 kHz PCM.
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: options.ttsVoice }] },
      });
      const audio = outputs(steps, 'audio').at(-1);
      if (typeof audio?.data !== 'string') throw new ProviderFailed('bad_response');
      return { audio: asWav(new Uint8Array(Buffer.from(audio.data, 'base64')), audio.mime_type), mimeType: 'audio/wav' };
    },
  };

  const llm: VoiceLLMProvider = {
    async generate({ system, input, tools }: { system: string; input: unknown[]; tools: ToolDeclaration[] }) {
      const steps = await interact({
        model: options.llmModel,
        system_instruction: system,
        input,
        tools: tools.map((tool) => ({ type: 'function', ...tool })),
      });
      const calls: ToolCall[] = steps
        .filter((step) => step.type === 'function_call' && typeof step.name === 'string')
        .map((step) => ({ id: String(step.id ?? ''), name: step.name as string, arguments: step.arguments ?? {} }));
      return { text: textOf(steps), calls, steps };
    },
    toolResult(call, result) {
      return { type: 'function_result', name: call.name, call_id: call.id, result: [{ type: 'text', text: JSON.stringify(result) }] };
    },
    userInput(text) {
      return { type: 'user_input', content: text };
    },
  };

  return { speech, llm };
}
