/**
 * The former "Future" tools: Sign PDF (T30), AI Summarizer (T31) and Translate PDF (T32).
 * Outside services (AI, DeepL, Google, Gotenberg) are stand-ins; every result is read back.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import forge from 'node-forge';
import { PDFDocument, degrees } from 'pdf-lib';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createSignPdf, alreadySigned } from '../src/processors/signPdf.js';
import { createAiSummarizer } from '../src/processors/aiSummarizer.js';
import { createTranslatePdf } from '../src/processors/translatePdf.js';
import { basicSummary, parseAnswer } from '../src/engines/ai.js';
import { batches } from '../src/engines/translate.js';
import { LANGUAGES } from '../src/engines/languages.js';
import { makeSelfSigned } from '../src/engines/signing.js';
import { createProcessors } from '../src/processors/index.js';
import { openDocument, pageText } from '../src/engines/pdfjs.js';
import { reportPdf, scannedPdf, makePdf, fakeGotenberg } from './helpers.mjs';
import serverTools from '../../server/src/config/tools.js';

let workDir;
beforeEach(async () => {
  workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-future-'));
});
afterEach(async () => {
  await fs.rm(workDir, { recursive: true, force: true });
});

async function write(name, bytes) {
  const filePath = path.join(workDir, name);
  await fs.writeFile(filePath, bytes);
  return { path: filePath, name };
}

async function textOf(filePath) {
  const doc = await openDocument({ path: filePath, name: 'out.pdf' });
  try {
    const pages = [];
    for (let n = 1; n <= doc.pdf.numPages; n += 1) {
      const page = await doc.pdf.getPage(n);
      pages.push((await pageText(doc, page)).items.map((item) => item.str).join(' '));
    }
    return pages;
  } finally {
    await doc.close();
  }
}

async function signatureDataUrl() {
  const png = await sharp({
    create: {
      width: 300,
      height: 100,
      channels: 4,
      background: { r: 10, g: 20, b: 120, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

/** Checks a signed PDF the way a reader does: digest of the covered bytes, then the CMS signature. */
function verifySignature(bytes) {
  const text = bytes.toString('latin1');
  const range = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/
    .exec(text)
    .slice(1)
    .map(Number);
  const covered = Buffer.concat([
    bytes.subarray(range[0], range[0] + range[1]),
    bytes.subarray(range[2], range[2] + range[3]),
  ]);
  let hex = bytes.subarray(range[0] + range[1] + 1, range[2] - 1).toString('latin1');
  hex = hex.replace(/(00)+$/, '');
  const message = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(forge.util.hexToBytes(hex)));
  const attributes = message.rawCapture.authenticatedAttributes;
  const digest = attributes
    .map((attribute) =>
      forge.asn1.derToOid(attribute.value[0].value) === forge.pki.oids.messageDigest
        ? attribute.value[1].value[0].value
        : null
    )
    .find(Boolean);
  // The signer signed the DER "SET OF" its authenticated attributes.
  const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attributes);
  const certificate = message.certificates[0];
  const signedAttributes = forge.md.sha256.create().update(forge.asn1.toDer(set).getBytes());
  return {
    coversWholeFile: range[0] === 0 && range[2] + range[3] === bytes.length,
    digestMatches: Buffer.from(digest, 'binary').equals(
      crypto.createHash('sha256').update(covered).digest()
    ),
    signatureValid: certificate.publicKey.verify(
      signedAttributes.digest().bytes(),
      message.rawCapture.signature
    ),
    signer: certificate.subject.getField('CN').value,
  };
}

// ---------------------------------------------------------------------------------------------

describe('Sign PDF (T30)', () => {
  it('places the signature and adds a valid digital signature over the whole file', async () => {
    const source = await PDFDocument.create();
    source.addPage([595, 842]);
    source.addPage([595, 842]).setRotation(degrees(90));
    const input = await write('contract.pdf', Buffer.from(await source.save()));
    const result = await createSignPdf()({
      inputs: [input],
      workDir,
      options: {
        signature: {
          image: await signatureDataUrl(),
          placements: [
            { page: 1, x: 0.6, y: 0.85, w: 0.3, h: 0.1 },
            { page: 2, x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
          ],
        },
        digital: 'yes',
        name: 'Ada Lovelace',
        reason: 'Approved',
      },
    });
    const [out] = result.outputs;
    expect(out.name).toBe('contract-signed.pdf');
    const bytes = await fs.readFile(out.path);
    expect(verifySignature(bytes)).toEqual({
      coversWholeFile: true,
      digestMatches: true,
      signatureValid: true,
      signer: 'OmniConvert (self-signed)',
    });
    expect(bytes.toString('latin1')).toContain('/Name (Ada Lovelace)');
    expect(bytes.toString('latin1')).toContain('/Reason (Approved)');
    // The picture is on both pages (as an image XObject).
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(result.fidelity.notes.join(' ')).toMatch(/placed 2 times.*not verified/s);

    // Any change after signing breaks the digest.
    const tampered = Buffer.from(bytes);
    const at = tampered.indexOf('Ada Lovelace');
    tampered[at] = 'E'.charCodeAt(0);
    expect(verifySignature(tampered).digestMatches).toBe(false);
  });

  it('uses a configured certificate and names its holder', async () => {
    const own = makeSelfSigned();
    const input = await write('a.pdf', await makePdf([595]));
    const result = await createSignPdf({
      p12Base64: own.p12.toString('base64'),
      p12Password: own.passphrase,
    })({
      inputs: [input],
      workDir,
      options: {
        signature: {
          image: await signatureDataUrl(),
          placements: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }],
        },
      },
    });
    const bytes = await fs.readFile(result.outputs[0].path);
    expect(verifySignature(bytes).signatureValid).toBe(true);
    expect(result.fidelity.notes.join(' ')).toMatch(/certificate of OmniConvert \(self-signed\)/);
  });

  it('can add only the picture, and refuses files that are already signed', async () => {
    const input = await write('a.pdf', await makePdf([595]));
    const sign = createSignPdf();
    const options = {
      signature: {
        image: await signatureDataUrl(),
        placements: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }],
      },
    };
    const pictureOnly = await sign({
      inputs: [input],
      workDir,
      options: { ...options, digital: 'no' },
    });
    const plain = await fs.readFile(pictureOnly.outputs[0].path);
    expect(alreadySigned(plain)).toBe(false);
    expect(pictureOnly.engine).toBe('pdf-lib');

    const signed = await sign({ inputs: [input], workDir, options });
    const again = await write('signed.pdf', await fs.readFile(signed.outputs[0].path));
    await expect(sign({ inputs: [again], workDir, options })).rejects.toMatchObject({
      code: 'ALREADY_SIGNED',
    });
  });

  it('reports a missing signature, a bad picture and a page that does not exist', async () => {
    const input = await write('a.pdf', await makePdf([595]));
    const sign = createSignPdf();
    const place = [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }];
    await expect(
      sign({ inputs: [input], workDir, options: { signature: { image: 'x', placements: place } } })
    ).rejects.toMatchObject({ code: 'SIGNATURE_MISSING' });
    await expect(
      sign({
        inputs: [input],
        workDir,
        options: { signature: { image: 'data:image/png;base64,AAAA', placements: place } },
      })
    ).rejects.toMatchObject({ code: 'SIGNATURE_UNREADABLE' });
    await expect(
      sign({
        inputs: [input],
        workDir,
        options: {
          signature: { image: await signatureDataUrl(), placements: [{ ...place[0], page: 3 }] },
        },
      })
    ).rejects.toMatchObject({ code: 'PAGE_OUT_OF_RANGE' });
  });
});

// ---------------------------------------------------------------------------------------------

/** A stand-in AI service: records requests and answers like the chosen provider. */
function fakeAi(provider, answer) {
  const requests = [];
  const content = typeof answer === 'string' ? answer : JSON.stringify(answer);
  const fetchImpl = async (url, init) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    if (typeof answer === 'number') return new Response('{}', { status: answer });
    const json =
      provider === 'openai'
        ? { choices: [{ message: { content } }] }
        : provider === 'gemini'
          ? { candidates: [{ content: { parts: [{ text: content }] } }] }
          : { content: [{ type: 'text', text: content }] };
    return Response.json(json);
  };
  return { fetchImpl, requests };
}

const AI_ANSWER = {
  title: 'Quarterly Report',
  summary: 'Sales grew in every region.\n\nThe north led the growth.',
  keyPoints: ['Sales grew', 'North led'],
};

describe('AI Summarizer (T31)', () => {
  it.each(['openai', 'gemini', 'anthropic'])(
    'asks %s for a summary and writes it as a PDF',
    async (provider) => {
      const ai = fakeAi(provider, AI_ANSWER);
      const input = await write('report.pdf', await reportPdf());
      const result = await createAiSummarizer({
        provider,
        apiKey: 'test-key',
        fetchImpl: ai.fetchImpl,
        retryDelayMs: 0,
      })({ inputs: [input], workDir, options: { length: 'short', language: 'fr' } });

      const [request] = ai.requests;
      // The key travels in a header, never in the address.
      expect(request.url).not.toContain('test-key');
      expect(JSON.stringify(request.headers)).toContain('test-key');
      const sent = JSON.stringify(request.body);
      expect(sent).toContain('<document>');
      expect(sent).toContain('Sales grew steadily');
      expect(sent).toContain('Write in French');

      const [out] = result.outputs;
      expect(out).toMatchObject({ name: 'report-summary.pdf', mimeType: 'application/pdf' });
      const text = (await textOf(out.path)).join(' ');
      expect(text).toContain('Quarterly Report');
      expect(text).toContain('North led');
      expect(text).toContain('The north led the growth.');
      expect(result.engine).toBe(`ai-${provider}`);
      expect(result.fidelity.notes[0]).toMatch(/written by AI/);
    }
  );

  it('writes Word and Markdown, and switches to Word for text a PDF font cannot show', async () => {
    const input = await write('report.pdf', await reportPdf());
    const summarize = (answer, format) =>
      createAiSummarizer({
        provider: 'openai',
        apiKey: 'k',
        fetchImpl: fakeAi('openai', answer).fetchImpl,
      })({
        inputs: [input],
        workDir,
        options: { format },
      });
    const markdown = await summarize(AI_ANSWER, 'markdown');
    const md = await fs.readFile(markdown.outputs[0].path, 'utf8');
    expect(md).toMatch(/^# Quarterly Report/);
    expect(md).toContain('- North led');

    const urdu = await summarize({ ...AI_ANSWER, summary: 'فروخت میں اضافہ ہوا۔' }, 'pdf');
    expect(urdu.outputs[0].name).toBe('report-summary.docx');
    expect(urdu.fidelity.notes.join(' ')).toMatch(/Word document instead/);
    const zip = await JSZip.loadAsync(await fs.readFile(urdu.outputs[0].path));
    expect(await zip.file('word/document.xml').async('string')).toContain('فروخت میں اضافہ ہوا۔');
  });

  it('makes a labelled basic summary without an AI service (development only)', async () => {
    const input = await write('report.pdf', await reportPdf());
    const result = await createAiSummarizer({ production: false })({
      inputs: [input],
      workDir,
      options: { format: 'markdown' },
    });
    expect(result.engine).toBe('basic-summary');
    expect(result.fidelity.notes[0]).toMatch(/no AI service is set up/);
    await expect(
      createAiSummarizer({ production: true })({ inputs: [input], workDir, options: {} })
    ).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  });

  it('explains service failures and unusable answers', async () => {
    const input = await write('report.pdf', await reportPdf());
    const run = (answer) =>
      createAiSummarizer({
        provider: 'gemini',
        apiKey: 'k',
        fetchImpl: fakeAi('gemini', answer).fetchImpl,
        retryDelayMs: 0,
      })({ inputs: [input], workDir, options: {} });
    await expect(run(401)).rejects.toMatchObject({
      code: 'AI_UNAVAILABLE',
      message: expect.stringMatching(/not set up correctly/),
    });
    await expect(run(503)).rejects.toMatchObject({ message: expect.stringMatching(/busy/) });
    await expect(run('not json')).rejects.toMatchObject({ code: 'AI_RESPONSE_INVALID' });
    expect(parseAnswer('```json\n{"summary":"ok","keyPoints":["a",3]}\n```')).toEqual({
      title: '',
      summary: 'ok',
      keyPoints: ['a'],
    });
  });

  it('refuses scanned PDFs with no text', async () => {
    const input = await write('scan.pdf', await scannedPdf());
    await expect(
      createAiSummarizer()({ inputs: [input], workDir, options: {} })
    ).rejects.toMatchObject({ code: 'NO_TEXT_FOUND' });
  });

  it('picks the most important sentences for a basic summary, in document order', () => {
    const text =
      'Solar panels convert sunlight into electricity for homes. ' +
      'The weather was pleasant on Tuesday afternoon. ' +
      'Solar electricity lowers bills for homes with panels. ' +
      'Panels on homes produce solar electricity every sunny day.';
    const { keyPoints } = basicSummary(text, 'short');
    expect(keyPoints).toHaveLength(3);
    expect(keyPoints).not.toContain('The weather was pleasant on Tuesday afternoon.');
  });
});

// ---------------------------------------------------------------------------------------------

/** A stand-in translation service that "translates" by upper-casing. */
function fakeTranslator(provider) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, headers: init.headers, body });
    if (provider === 'deepl') {
      return Response.json({
        translations: body.text.map((text) => ({ text: text.toUpperCase() })),
      });
    }
    return Response.json({
      data: {
        translations: body.q.map((text) => ({
          translatedText: text.toUpperCase().replace(/&/g, '&amp;'),
        })),
      },
    });
  };
  return { fetchImpl, requests };
}

describe('Translate PDF (T32)', () => {
  it('translates headings, paragraphs, lists and table cells into a Word document (DeepL)', async () => {
    const service = fakeTranslator('deepl');
    const input = await write('report.pdf', await reportPdf());
    const result = await createTranslatePdf({
      provider: 'deepl',
      apiKey: 'abc:fx',
      fetchImpl: service.fetchImpl,
    })({ inputs: [input], workDir, options: { language: 'de' } });

    const [request] = service.requests;
    expect(request.url).toBe('https://api-free.deepl.com/v2/translate');
    expect(request.headers.Authorization).toBe('DeepL-Auth-Key abc:fx');
    expect(request.body.target_lang).toBe('DE');
    // Numbers are not sent; each text is sent once.
    expect(request.body.text).not.toContain('1,200');
    expect(new Set(request.body.text).size).toBe(request.body.text.length);

    const [out] = result.outputs;
    expect(out.name).toBe('report-de.docx');
    const xml = await (
      await JSZip.loadAsync(await fs.readFile(out.path))
    )
      .file('word/document.xml')
      .async('string');
    expect(xml).toContain('QUARTERLY REPORT');
    expect(xml).toContain('NORTH');
    expect(xml).toContain('1,200');
    expect(xml).toContain('THE SECOND PAGE CLOSES THE REPORT.');
    expect(xml).toContain('<w:pageBreakBefore/>');
    expect(result.fidelity).toMatchObject({ gate: 'best-effort' });
    expect(result.fidelity.notes[0]).toMatch(/into German by machine translation \(DeepL\)/);
  });

  it('uses Google for languages DeepL lacks, and makes a PDF through the Office engine', async () => {
    const service = fakeTranslator('google');
    const gotenberg = fakeGotenberg([await makePdf([595, 595])]);
    const fetchImpl = (url, init) =>
      String(url).startsWith('http://g')
        ? gotenberg.fetchImpl(url, init)
        : service.fetchImpl(url, init);
    const input = await write('report.pdf', await reportPdf());
    const result = await createTranslatePdf({
      provider: 'google',
      apiKey: 'gkey',
      gotenbergUrl: 'http://g',
      fetchImpl,
      retryDelaysMs: [],
    })({ inputs: [input], workDir, options: { language: 'ur', format: 'pdf' } });

    expect(service.requests[0].body).toMatchObject({ target: 'ur', format: 'text' });
    expect(service.requests[0].headers['x-goog-api-key']).toBe('gkey');
    expect(gotenberg.requests[0].files[0].name).toBe('document.docx');
    expect(result.outputs[0]).toMatchObject({ name: 'report-ur.pdf', mimeType: 'application/pdf' });
  });

  it('is unavailable without a service, and refuses languages the service cannot do', async () => {
    const input = await write('report.pdf', await reportPdf());
    await expect(
      createTranslatePdf()({ inputs: [input], workDir, options: { language: 'de' } })
    ).rejects.toMatchObject({ code: 'TRANSLATION_UNAVAILABLE' });
    await expect(
      createTranslatePdf({
        provider: 'deepl',
        apiKey: 'k',
        fetchImpl: fakeTranslator('deepl').fetchImpl,
      })({
        inputs: [input],
        workDir,
        options: { language: 'ur' },
      })
    ).rejects.toMatchObject({ code: 'LANGUAGE_UNSUPPORTED' });
    await expect(
      createTranslatePdf({ provider: 'deepl', apiKey: 'k' })({
        inputs: [input],
        workDir,
        options: { language: 'de', format: 'pdf' },
      })
    ).rejects.toMatchObject({ code: 'OFFICE_ENGINE_UNAVAILABLE' });
  });

  it('sends texts in batches', () => {
    const groups = batches(['a'.repeat(10), 'b'.repeat(10), 'c'.repeat(10)], {
      texts: 2,
      chars: 15,
    });
    expect(groups.map((g) => g.length)).toEqual([1, 1, 1]);
    expect(batches(['a', 'b', 'c'], { texts: 2, chars: 100 }).map((g) => g.length)).toEqual([2, 1]);
  });
});

describe('registration', () => {
  it('offers the same languages as the API and registers all 32 tools', () => {
    const codes = Object.keys(LANGUAGES);
    expect(serverTools.TASK_TOOLS['translate-pdf'].options.language.values).toEqual(codes);
    expect(serverTools.TASK_TOOLS['ai-summarizer'].options.language.values).toEqual([
      'same',
      ...codes,
    ]);
    const processors = createProcessors({});
    for (const slug of ['sign-pdf', 'ai-summarizer', 'translate-pdf']) {
      expect(typeof processors[slug]).toBe('function');
    }
    expect(Object.keys(processors)).toHaveLength(32);
  });
});
