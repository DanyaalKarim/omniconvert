/** A PDF locked by Protect PDF must be accepted again by Unlock PDF (its page list is encrypted). */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { inspect } from '@omniconvert/server/src/services/fileService.js';
import { protectPdf } from '../src/processors/protectPdf.js';
import { unlockPdf } from '../src/processors/unlockPdf.js';
import { pageWidths, reportPdf } from './helpers.mjs';

let workDir;
beforeEach(async () => {
  workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-locked-'));
});
afterEach(() => fs.rm(workDir, { recursive: true, force: true }));

it('accepts its own locked PDFs at upload and unlocks them', async () => {
  const source = path.join(workDir, 'in.pdf');
  await fs.writeFile(source, await reportPdf());
  const options = { password: 'secret' };
  const locked = await protectPdf({
    inputs: [{ path: source, name: 'in.pdf' }],
    options,
    workDir,
  });
  const [{ path: lockedPath }] = locked.outputs;
  const { size } = await fs.stat(lockedPath);
  expect(await inspect('pdf', lockedPath, size, 'in.pdf', 'unlock-pdf')).toEqual({
    pageCount: null,
    encrypted: true,
  });

  const lockedCopy = path.join(workDir, 'locked-copy.pdf');
  await fs.copyFile(lockedPath, lockedCopy);
  const open = await unlockPdf({
    inputs: [{ path: lockedCopy, name: 'in.pdf' }],
    options,
    workDir,
  });
  expect(await pageWidths(await fs.readFile(open.outputs[0].path))).toHaveLength(2);

  const broken = path.join(workDir, 'broken.pdf');
  await fs.writeFile(broken, '%PDF-1.7 not really');
  await expect(inspect('pdf', broken, 19, 'broken.pdf', 'unlock-pdf')).rejects.toMatchObject({
    code: 'FILE_DAMAGED',
  });
});
