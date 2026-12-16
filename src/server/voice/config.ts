import 'server-only';
import { geminiProviders } from './gemini';
import type { SpeechProvider, VoiceLLMProvider } from './provider';

// Voice settings from the environment (.env.example, "Voice assistant").
// GEMINI_API_KEY is read here only, on the server, and only sent to Google in
// a request header (gemini.ts). Never logged, never sent to the browser.

const GEMINI_BASE = 'https://generativelanguage.googleapis.com';
const DEFAULT_DAILY_BUDGET = 250;

const text = (name: string) => process.env[name]?.trim() ?? '';

/** Voice in test mode: GEMINI_API_BASE (the end-to-end stand-in) is honoured only then. */
export function voiceTestMode(): boolean {
  return text('VOICE_MODE') === 'test';
}

/** Off with VOICE_ENABLED=false, or without a key. */
export function voiceConfigured(): boolean {
  return text('VOICE_ENABLED') !== 'false' && text('GEMINI_API_KEY') !== '';
}

/** Gemini requests a day for the whole shop (all calls: speech in, model, speech out). */
export function voiceDailyBudget(): number {
  const value = Number(text('VOICE_DAILY_REQUEST_BUDGET') || DEFAULT_DAILY_BUDGET);
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_DAILY_BUDGET;
}

let providers: { speech: SpeechProvider; llm: VoiceLLMProvider } | null = null;

export function voiceProviders(): { speech: SpeechProvider; llm: VoiceLLMProvider } {
  providers ??= geminiProviders({
    apiKey: text('GEMINI_API_KEY'),
    base: (voiceTestMode() && text('GEMINI_API_BASE').replace(/\/+$/, '')) || GEMINI_BASE,
    sttModel: text('GEMINI_STT_MODEL') || 'gemini-transcribe-1',
    llmModel: text('GEMINI_LLM_MODEL') || 'gemini-3.5-flash-lite',
    ttsModel: text('GEMINI_TTS_MODEL') || 'gemini-3.8-flash-lite-tts',
    ttsVoice: text('GEMINI_TTS_VOICE') || 'Kore',
  });
  return providers;
}
