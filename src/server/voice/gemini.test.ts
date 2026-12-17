import { describe, expect, it, vi } from 'vitest';
import { geminiProviders } from './gemini';
import { ProviderBusy, ProviderFailed } from './provider';

const KEY = 'test-key-not-real';

function setup(...responses: Response[]) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => responses.shift() ?? new Response('{}', { status: 500 }));
  const providers = geminiProviders({
    apiKey: KEY,
    base: 'https://gemini.test',
    sttModel: 'stt',
    llmModel: 'llm',
    ttsModel: 'tts',
    ttsVoice: 'Kore',
    fetch: fetch as unknown as typeof globalThis.fetch,
  });
  const body = (call = 0) => JSON.parse(String(fetch.mock.calls[call]?.[1]?.body)) as Record<string, unknown>;
  return { ...providers, fetch, body };
}
const steps = (value: unknown[]) => Response.json({ steps: value });

describe('Gemini provider', () => {
  it('sends the key only in the header, never stores the interaction, and reads tool calls and text', async () => {
    const { llm, fetch, body } = setup(
      steps([
        { type: 'thought', signature: 'abc' },
        { type: 'function_call', id: 'c1', name: 'search_products', arguments: { query: 'rice' } },
        { type: 'model_output', content: [{ type: 'text', text: 'Looking.' }] },
      ]),
    );
    const answer = await llm.generate({ system: 'sys', input: [llm.userInput('hi')], tools: [{ name: 't', description: 'd', parameters: {} }] });
    expect(answer.calls).toEqual([{ id: 'c1', name: 'search_products', arguments: { query: 'rice' } }]);
    expect(answer.text).toBe('Looking.');
    expect(answer.steps).toHaveLength(3);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://gemini.test/v1beta/interactions');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY);
    expect(String(init?.body)).not.toContain(KEY);
    expect(body()).toMatchObject({ model: 'llm', store: false, system_instruction: 'sys', tools: [{ type: 'function', name: 't' }] });
    expect(llm.toolResult({ id: 'c1', name: 'search_products', arguments: {} }, { products: [] })).toEqual({
      type: 'function_result',
      name: 'search_products',
      call_id: 'c1',
      result: [{ type: 'text', text: '{"products":[]}' }],
    });
  });

  it('turns 429 into ProviderBusy without retrying, and retries a 503 once', async () => {
    const busy = setup(new Response('{}', { status: 429 }), steps([]));
    await expect(busy.llm.generate({ system: '', input: [], tools: [] })).rejects.toBeInstanceOf(ProviderBusy);
    expect(busy.fetch).toHaveBeenCalledTimes(1);

    const flaky = setup(new Response('{}', { status: 503 }), steps([{ type: 'model_output', content: [{ type: 'text', text: 'ok' }] }]));
    expect((await flaky.llm.generate({ system: '', input: [], tools: [] })).text).toBe('ok');
    expect(flaky.fetch).toHaveBeenCalledTimes(2);

    const down = setup(new Response('{}', { status: 400 }));
    await expect(down.llm.generate({ system: '', input: [], tools: [] })).rejects.toBeInstanceOf(ProviderFailed);
  });

  it('transcribes inline audio with the language hint and our product words', async () => {
    const { speech, body } = setup(steps([{ type: 'model_output', content: [{ type: 'text', text: 'ሩዝ አሳየኝ' }] }]));
    const result = await speech.transcribe({ audio: new Uint8Array([1, 2, 3]), mimeType: 'audio/webm', locale: 'am', vocabulary: ['ሩዝ'] });
    expect(result.text).toBe('ሩዝ አሳየኝ');
    expect(body()).toMatchObject({
      model: 'stt',
      store: false,
      input: [{ type: 'audio', data: 'AQID', mime_type: 'audio/webm' }],
      generation_config: { transcription_config: { language_codes: ['am-ET'], custom_vocabulary: ['ሩዝ'] } },
    });
  });

  it('speaks Amharic and English only, as WAV', async () => {
    const { speech, body } = setup(steps([{ type: 'model_output', content: [{ type: 'audio', data: 'UklGRg==' }] }]));
    const result = await speech.synthesize({ text: 'ሰላም', locale: 'am' });
    expect(result.mimeType).toBe('audio/wav');
    expect(Buffer.from(result.audio).toString()).toBe('RIFF');
    expect(body()).toMatchObject({ model: 'tts', response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: 'Kore' }] } });
    expect(JSON.stringify(body())).not.toContain('sample_rate'); // Google answers 400 to it on the 3.x speech models
    expect(speech.voiceLocales).toEqual(['am', 'en']);
    expect(speech.listenLocales).toEqual(['am', 'en']);
    await expect(speech.synthesize({ text: 'Akkam', locale: 'om' })).rejects.toBeInstanceOf(ProviderFailed);
  });

  it('puts a WAV header on the raw 24 kHz audio older speech models return', async () => {
    const pcm = Buffer.from([1, 0, 2, 0]).toString('base64');
    const { speech } = setup(steps([{ type: 'model_output', content: [{ type: 'audio', data: pcm, mime_type: 'audio/L16;codec=pcm;rate=24000' }] }]));
    const { audio } = await speech.synthesize({ text: 'Hello', locale: 'en' });
    const wav = Buffer.from(audio);
    expect(wav.subarray(0, 4).toString()).toBe('RIFF');
    expect(wav.readUInt32LE(24)).toBe(24_000);
    expect(wav.subarray(44)).toEqual(Buffer.from([1, 0, 2, 0]));
  });

  it('leaves audio that is already WAV alone, whatever its label says', async () => {
    const riff = Buffer.from('RIFF....WAVE').toString('base64');
    const { speech } = setup(steps([{ type: 'model_output', content: [{ type: 'audio', data: riff, mime_type: 'audio/wav;codec=pcm' }] }]));
    const { audio } = await speech.synthesize({ text: 'Hello', locale: 'en' });
    expect(Buffer.from(audio).toString()).toBe('RIFF....WAVE');
  });
});
