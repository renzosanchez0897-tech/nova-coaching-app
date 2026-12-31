// Documents: PDFs up to 10 MB, in the private coach-documents bucket. The table and the bucket enforce the same limits.

export const DOCUMENT_BUCKET = 'coach-documents';
export const DOCUMENT_MIME = 'application/pdf';
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_TITLE_MAX = 120;

export function validateDocumentTitle(title: string): string | null {
  const trimmed = title.trim();
  if (trimmed === '') return 'Enter a title for the document.';
  if (trimmed.length > DOCUMENT_TITLE_MAX) return `Keep the title to ${DOCUMENT_TITLE_MAX} characters.`;
  return null;
}

// header is the first bytes of the file as text, or null when the bytes were not read.
export function validateDocumentFile(file: { name: string; type: string; size: number }, header: string | null): string | null {
  if (file.size === 0) return 'Choose a PDF file.';
  if (file.size > DOCUMENT_MAX_BYTES) return 'The file is larger than 10 MB.';
  if (file.type !== DOCUMENT_MIME || !/\.pdf$/i.test(file.name)) return 'Upload a PDF file.';
  if (header !== null && !header.startsWith('%PDF-')) return 'The file is not a valid PDF.';
  return null;
}

// The storage path for a document: <account_id>/<document_id>.pdf. The database checks the same convention.
export function documentPath(accountId: string, documentId: string): string {
  return `${accountId}/${documentId}.pdf`;
}

// A safe download name from the title: letters, digits, dashes and spaces only.
export function downloadName(title: string): string {
  const cleaned = title
    .replace(/[^A-Za-z0-9 _-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return `${cleaned === '' ? 'document' : cleaned}.pdf`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
