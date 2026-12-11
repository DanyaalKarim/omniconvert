import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CATALOGUE } from '@omniconvert/server/src/config/catalogue';
import { describeTool } from '@omniconvert/server/src/controllers/toolController';
import { SignatureEditor, type SignatureValue } from '@/components/tool/SignatureEditor';
import { OptionsPanel } from '@/components/tool/OptionsPanel';
import { structuredProblem } from '@/lib/options';
import { valueLabel } from '@/lib/format';
import type { Tool } from '@/lib/types';
import { axeViolations } from './axe';

vi.mock('@/lib/pdfPreview', () => ({
  pdfThumbnail: () => Promise.resolve(null),
  openPdf: () => Promise.reject(new Error('no pdf.js in tests')),
  renderPdfPage: () => Promise.resolve(null),
}));

const toolFor = (slug: string, plan: 'guest' | 'free' | 'premium' = 'premium') =>
  describeTool(
    CATALOGUE.find((entry: { slug: string }) => entry.slug === slug),
    plan
  ) as unknown as Tool;

const pdf = new File(['%PDF-1.7'], 'contract.pdf', { type: 'application/pdf' });
const SIGNED: SignatureValue = {
  image: 'data:image/png;base64,iVBORw0KGgo=',
  placements: [
    { page: 1, x: 0.6, y: 0.8, w: 0.3, h: 0.1 },
    { page: 2, x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
  ],
};

describe('Sign PDF editor', () => {
  it('asks for a signature first, and offers typing as the keyboard way', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <SignatureEditor file={pdf} pageCount={2} value={undefined} onChange={onChange} />
    );
    expect(screen.getByRole('button', { name: 'Add to this page' })).toBeDisabled();
    expect(screen.getByText('Create your signature first.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Signature pad/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Type' }));
    const use = screen.getByRole('button', { name: 'Use this signature' });
    expect(use).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Your name'), 'Ada Lovelace');
    expect(use).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lists placed signatures and removes one, reporting nothing until complete again', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <SignatureEditor file={pdf} pageCount={2} value={SIGNED} onChange={onChange} />
    );
    expect(screen.getByRole('img', { name: 'Your signature' })).toBeInTheDocument();
    expect(await screen.findByText(/can’t be shown here/)).toBeInTheDocument();
    expect(screen.getByText('Signature 2 · page 2')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Remove signature 2 on page 2' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...SIGNED, placements: [SIGNED.placements[0]] });
    await userEvent.click(screen.getByRole('button', { name: 'Remove signature 1 on page 1' }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);

    await userEvent.click(screen.getByRole('button', { name: 'Add to every page' }));
    const last = onChange.mock.lastCall?.[0] as SignatureValue;
    expect(last.placements.map((p) => p.page)).toEqual([1, 2]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('keeps the start button explaining what is missing', () => {
    const sign = toolFor('sign-pdf', 'free');
    expect(structuredProblem(sign, {}, {})).toBe('Create your signature and place it on a page');
    expect(structuredProblem(sign, {}, { signature: SIGNED })).toBeNull();
  });
});

describe('AI Summarizer and Translate settings', () => {
  it('shows languages as a labelled dropdown and short lists as toggles', async () => {
    const onChange = vi.fn();
    const translate = toolFor('translate-pdf');
    const { container } = render(
      <OptionsPanel
        tool={translate}
        values={{ language: 'en', format: 'docx' }}
        problems={{}}
        onChange={onChange}
        summary="1 file"
        action={<button type="button">Translate</button>}
      />
    );
    const language = screen.getByRole('combobox', { name: 'Translate into' });
    expect(screen.getByRole('option', { name: 'Urdu' })).toBeInTheDocument();
    await userEvent.selectOptions(language, 'ur');
    expect(onChange).toHaveBeenCalledWith('language', 'ur');
    expect(screen.getByRole('radio', { name: 'Word' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    expect(valueLabel('language', 'same')).toBe('Same as the document');
    expect(valueLabel('length', 'detailed')).toBe('Detailed');
    expect(valueLabel('digital', 'no')).toBe('Picture only');
  });
});
