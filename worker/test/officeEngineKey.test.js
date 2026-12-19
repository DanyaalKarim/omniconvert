/**
 * The light Office engine (docker/office-light): its key goes to that engine only, and it gets time
 * to wake up. Also Translate PDF through Gemini, which can share AI Summarizer's key.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProcessors } from '../src/processors/index.js';
import { createTranslator } from '../src/engines/translate.js';
import { loadWorkerConfig } from '../src/config.js';
import { makePdf, reportPdf } from './helpers.mjs';

let workDir;
beforeEach(async () => {
  workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-key-'));
});
afterEach(() => fs.rm(workDir, { recursive: true, force: true }));

const reply = (texts) =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(texts) }] } }] });
const asked = (init) => JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);

describe('the light Office engine', () => {
  it('sends the key to the engine and never to the translation service', async () => {
    const calls = [];
    const pdf = await makePdf([595]);
    const fetchImpl = async (url, init) => {
      calls.push({ url, headers: init.headers });
      return url.startsWith('https://office.test')
        ? new Response(pdf)
        : reply(asked(init).map((text) => `T ${text}`));
    };
    const processors = createProcessors({
      gotenbergUrl: 'https://office.test/',
      officeEngineKey: 'office-key',
      translate: { provider: 'gemini', apiKey: 'gemini-key' },
      fetchImpl,
    });
    const input = path.join(workDir, 'in.pdf');
    await fs.writeFile(input, await reportPdf());
    await processors['translate-pdf']({
      inputs: [{ path: input, name: 'in.pdf', mimeType: 'application/pdf' }],
      options: { language: 'ur', format: 'pdf' },
      workDir,
    });
    const [gemini, office] = [calls[0], calls.at(-1)];
    expect(gemini.url).toContain('generativelanguage.googleapis.com');
    expect(gemini.headers['x-goog-api-key']).toBe('gemini-key');
    expect(JSON.stringify(gemini.headers)).not.toContain('office-key');
    expect(office.headers).toEqual({ Authorization: 'Bearer office-key' });
  });
});

describe('Translate PDF with Gemini', () => {
  it('asks again in halves when the answer has the wrong number of texts', async () => {
    let calls = 0;
    const translator = createTranslator({
      provider: 'gemini',
      apiKey: 'k',
      fetchImpl: async (_url, init) => {
        calls += 1;
        const texts = asked(init);
        return reply(texts.length > 2 ? ['merged'] : texts.map((text) => text.toUpperCase()));
      },
    });
    expect(await translator.translate(['a', 'b', 'c', 'd'], 'fr')).toEqual(['A', 'B', 'C', 'D']);
    expect(calls).toBe(3);
  });

  it('fails plainly when the answer stays unusable', async () => {
    const translator = createTranslator({
      provider: 'gemini',
      apiKey: 'k',
      fetchImpl: async () => reply('nonsense'),
    });
    await expect(translator.translate(['a', 'b'], 'fr')).rejects.toMatchObject({
      code: 'TRANSLATION_UNAVAILABLE',
    });
  });

  it('uses the AI Summarizer’s Gemini key unless another service is chosen', () => {
    const env = {
      DATABASE_URL: 'x',
      REDIS_URL: 'x',
      STORAGE_ENDPOINT: 'x',
      STORAGE_BUCKET: 'x',
      STORAGE_ACCESS_KEY_ID: 'x',
      STORAGE_SECRET_ACCESS_KEY: 'x',
      AI_PROVIDER: 'gemini',
      AI_API_KEY: 'shared',
    };
    expect(loadWorkerConfig(env).translate).toMatchObject({ provider: 'gemini', apiKey: 'shared' });
    const deepl = { ...env, TRANSLATE_PROVIDER: 'deepl', TRANSLATE_API_KEY: 'd' };
    expect(loadWorkerConfig(deepl).translate).toMatchObject({ provider: 'deepl', apiKey: 'd' });
    expect(loadWorkerConfig({ ...env, AI_PROVIDER: 'openai' }).translate.provider).toBeNull();
  });
});
