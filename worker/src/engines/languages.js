/**
 * worker/src/engines/languages.js
 * Languages offered by Translate PDF and AI Summarizer, with each service's own code. `deepl`
 * is null where DeepL does not translate into that language (Google does). The API's choice
 * list (server/src/config/tools.js) uses the same codes; a test keeps the two in step.
 */

const LANGUAGES = Object.freeze({
  en: { name: 'English', deepl: 'EN-US', google: 'en' },
  es: { name: 'Spanish', deepl: 'ES', google: 'es' },
  fr: { name: 'French', deepl: 'FR', google: 'fr' },
  de: { name: 'German', deepl: 'DE', google: 'de' },
  it: { name: 'Italian', deepl: 'IT', google: 'it' },
  pt: { name: 'Portuguese', deepl: 'PT-BR', google: 'pt' },
  nl: { name: 'Dutch', deepl: 'NL', google: 'nl' },
  pl: { name: 'Polish', deepl: 'PL', google: 'pl' },
  sv: { name: 'Swedish', deepl: 'SV', google: 'sv' },
  ru: { name: 'Russian', deepl: 'RU', google: 'ru' },
  uk: { name: 'Ukrainian', deepl: 'UK', google: 'uk' },
  tr: { name: 'Turkish', deepl: 'TR', google: 'tr' },
  ar: { name: 'Arabic', deepl: 'AR', google: 'ar' },
  fa: { name: 'Persian', deepl: null, google: 'fa' },
  ur: { name: 'Urdu', deepl: null, google: 'ur' },
  hi: { name: 'Hindi', deepl: null, google: 'hi' },
  bn: { name: 'Bengali', deepl: null, google: 'bn' },
  id: { name: 'Indonesian', deepl: 'ID', google: 'id' },
  zh: { name: 'Chinese (Simplified)', deepl: 'ZH', google: 'zh-CN' },
  ja: { name: 'Japanese', deepl: 'JA', google: 'ja' },
  ko: { name: 'Korean', deepl: 'KO', google: 'ko' },
});

module.exports = { LANGUAGES };
