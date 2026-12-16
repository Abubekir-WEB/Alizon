// The voice assistant's providers (Milestone 8, docs/milestone-8-plan.md §4).
// Gemini today (gemini.ts); another provider is one new file with these two
// shapes. No `server-only` and only relative imports: the evaluation script
// (scripts/voice-eval.ts) runs this code with Node directly.

export type VoiceLocale = 'am' | 'om' | 'en';

/** A tool the model may call: JSON Schema parameters (definitions.ts). */
export type ToolDeclaration = { name: string; description: string; parameters: Record<string, unknown> };

export type ToolCall = { id: string; name: string; arguments: unknown };

export interface SpeechProvider {
  /** Languages it can transcribe (speech in). */
  readonly listenLocales: readonly VoiceLocale[];
  /** Languages it can speak (speech out). */
  readonly voiceLocales: readonly VoiceLocale[];
  transcribe(input: { audio: Uint8Array; mimeType: string; locale: VoiceLocale; vocabulary: string[] }): Promise<{ text: string }>;
  synthesize(input: { text: string; locale: VoiceLocale }): Promise<{ audio: Uint8Array; mimeType: string }>;
}

export interface VoiceLLMProvider {
  /**
   * One model turn. `input` is the whole turn so far (stateless): the user's
   * words, then the model's own steps and our tool results. The returned
   * `steps` go back into `input` unchanged, as the provider requires.
   */
  generate(input: { system: string; input: unknown[]; tools: ToolDeclaration[] }): Promise<{
    text: string;
    calls: ToolCall[];
    steps: unknown[];
  }>;
  /** The step that hands a tool's result back to the model. */
  toolResult(call: ToolCall, result: unknown): unknown;
  /** The step with the shopper's words. */
  userInput(text: string): unknown;
}

/** Too many requests at the provider (HTTP 429): voice pauses, typing still works. */
export class ProviderBusy extends Error {
  constructor() {
    super('voice provider busy (429)');
  }
}

/** Any other provider failure (network, timeout, 4xx/5xx). Never carries the request or response body. */
export class ProviderFailed extends Error {
  readonly status: number | 'network' | 'timeout' | 'bad_response';
  constructor(status: number | 'network' | 'timeout' | 'bad_response') {
    super(`voice provider failed (${status})`);
    this.status = status;
  }
}
