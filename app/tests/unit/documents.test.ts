import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_MAX_BYTES,
  documentPath,
  downloadName,
  formatSize,
  validateDocumentFile,
  validateDocumentTitle,
} from '@/lib/documents';

const pdf = (size: number, name = 'plan.pdf') => ({ name, type: 'application/pdf', size });

describe('document file: PDF type and the 10 MB limit', () => {
  it('accepts a PDF of exactly 10 MB and refuses one byte more', () => {
    expect(validateDocumentFile(pdf(DOCUMENT_MAX_BYTES), '%PDF-1.7')).toBeNull();
    expect(validateDocumentFile(pdf(DOCUMENT_MAX_BYTES + 1), '%PDF-1.7')).toBe('The file is larger than 10 MB.');
  });

  it('refuses an empty file', () => {
    expect(validateDocumentFile(pdf(0), null)).toBe('Choose a PDF file.');
  });

  it('refuses a file that is not a PDF by type or by name', () => {
    expect(validateDocumentFile({ name: 'notes.txt', type: 'text/plain', size: 10 }, null)).toBe('Upload a PDF file.');
    expect(validateDocumentFile({ name: 'scan.png', type: 'application/pdf', size: 10 }, null)).toBe('Upload a PDF file.');
  });

  it('refuses a file whose first bytes are not %PDF-, and accepts one that is', () => {
    expect(validateDocumentFile(pdf(100), 'MZ\u0090\u0000')).toBe('The file is not a valid PDF.');
    expect(validateDocumentFile(pdf(100), '%PDF-1.4')).toBeNull();
  });
});

describe('document title is required', () => {
  it('refuses a blank title and accepts a real one', () => {
    expect(validateDocumentTitle('')).toBe('Enter a title for the document.');
    expect(validateDocumentTitle('   ')).toBe('Enter a title for the document.');
    expect(validateDocumentTitle('Week 1 plan')).toBeNull();
  });

  it('accepts 120 characters and refuses 121', () => {
    expect(validateDocumentTitle('a'.repeat(120))).toBeNull();
    expect(validateDocumentTitle('a'.repeat(121))).toBe('Keep the title to 120 characters.');
  });
});

describe('storage path, download name and size', () => {
  it('builds the account folder path <account_id>/<document_id>.pdf', () => {
    expect(documentPath('a0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002')).toBe(
      'a0000000-0000-4000-8000-000000000001/d0000000-0000-4000-8000-000000000002.pdf',
    );
  });

  it('makes a safe download name from the title', () => {
    expect(downloadName('Week 1 plan / final?')).toBe('Week-1-plan-final.pdf');
    expect(downloadName('???')).toBe('document.pdf');
  });

  it('formats a size', () => {
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(2048)).toBe('2 KB');
    expect(formatSize(DOCUMENT_MAX_BYTES)).toBe('10.0 MB');
  });
});
