/**
 * worker/src/engines/translate.js
 * Machine translation for Translate PDF (SRS T32): DeepL or Google Cloud Translation, chosen
 * with TRANSLATE_PROVIDER (deepl | google) and keyed with TRANSLATE_API_KEY. Without them the
 * tool reports that it is unavailable. Texts are sent in batches; the source language is
 * detected by the service.
 */

const { ProcessingError } = require('../errors');
const { postJson } = require('./externalApi');
const { LANGUAGES } = require('./languages');

const SERVICE_NAMES = Object.freeze({
  deepl: 'The translation service (DeepL)',
  google: 'The translation service (Google)',
});
/** Per request: at most this many texts and characters (both services accept more). */
const BATCH = Object.freeze({
  deepl: { texts: 50, chars: 25_000 },
  google: { texts: 100, chars: 25_000 },
});

const unavailable = () =>
  new ProcessingError(
    'TRANSLATION_UNAVAILABLE',
    'Translate PDF is not available right now. Please try again later.'
  );

function batches(texts, limit) {
  const out = [];
  let current = [];
  let size = 0;
  for (const text of texts) {
    if (current.length > 0 && (current.length >= limit.texts || size + text.length > limit.chars)) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(text);
    size += text.length;
  }
  if (current.length > 0) out.push(current);
  return out;
}

const decodeEntities = (text) =>
  text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/**
 * @param {{ provider?: string|null, apiKey?: string|null, fetchImpl?: typeof fetch,
 *   retryDelayMs?: number }} settings
 */
function createTranslator({
  provider = null,
  apiKey = null,
  fetchImpl = fetch,
  retryDelayMs,
} = {}) {
  const ready = Boolean(SERVICE_NAMES[provider] && apiKey);
  return {
    provider: ready ? provider : null,
    supports(language) {
      const entry = LANGUAGES[language];
      return Boolean(entry && (provider !== 'deepl' || entry.deepl));
    },
    /** @param {string[]} texts @returns {Promise<string[]>} same order */
    async translate(texts, language, { signal, onBatch } = {}) {
      if (!ready) throw unavailable();
      const entry = LANGUAGES[language];
      if (!entry || (provider === 'deepl' && !entry.deepl)) {
        throw new ProcessingError(
          'LANGUAGE_UNSUPPORTED',
          `Translating into ${entry?.name ?? 'that language'} is not available with the current translation service.`
        );
      }
      const groups = batches(texts, BATCH[provider]);
      const results = [];
      for (const [index, group] of groups.entries()) {
        const json =
          provider === 'deepl'
            ? await postJson({
                // DeepL's free keys end in ":fx" and use their own address.
                url: apiKey.endsWith(':fx')
                  ? 'https://api-free.deepl.com/v2/translate'
                  : 'https://api.deepl.com/v2/translate',
                headers: { Authorization: `DeepL-Auth-Key ${apiKey}` },
                body: { text: group, target_lang: entry.deepl },
                signal,
                fetchImpl,
                retryDelayMs,
                service: SERVICE_NAMES.deepl,
                code: 'TRANSLATION_UNAVAILABLE',
              })
            : await postJson({
                url: 'https://translation.googleapis.com/language/translate/v2',
                headers: { 'x-goog-api-key': apiKey },
                body: { q: group, target: entry.google, format: 'text' },
                signal,
                fetchImpl,
                retryDelayMs,
                service: SERVICE_NAMES.google,
                code: 'TRANSLATION_UNAVAILABLE',
              });
        const list =
          provider === 'deepl'
            ? (json?.translations ?? []).map((t) => t?.text)
            : (json?.data?.translations ?? []).map((t) => t?.translatedText);
        if (list.length !== group.length || list.some((t) => typeof t !== 'string')) {
          throw new ProcessingError(
            'TRANSLATION_UNAVAILABLE',
            `${SERVICE_NAMES[provider]} sent an incomplete answer. Please try again.`
          );
        }
        results.push(...(provider === 'google' ? list.map(decodeEntities) : list));
        await onBatch?.(index + 1, groups.length);
      }
      return results;
    },
  };
}

module.exports = { createTranslator, batches };
