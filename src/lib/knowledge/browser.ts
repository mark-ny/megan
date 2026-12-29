'use client';
import { buildDocument, decodeText, identifyFormat, KNOWLEDGE_LIMITS, type ExtractedPage, type KnowledgeDocument } from './index';

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('Document import cancelled.');
}

async function extractPdf(bytes: Uint8Array, signal?: AbortSignal): Promise<{ pages: ExtractedPage[]; pageCount: number }> {
  throwIfAborted(signal);
  // Lazy load both parser and same-origin worker. No external CDN or remote document URL.
  const pdfjs = await import('pdfjs-dist');
  throwIfAborted(signal);
  const worker = new Worker(new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url), { type: 'module' });
  let loading: ReturnType<typeof pdfjs.getDocument> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let aborted = false;
  let onAbort: (() => void) | undefined;
  const abort = () => {
    aborted = true;
    void loading?.destroy().catch(() => {});
    worker.terminate();
  };
  // Individual document work is bounded in time, even if parsing gets stuck.
  const cancellation = new Promise<never>((_, reject) => {
    onAbort = () => { abort(); reject(new Error('PDF import cancelled or timed out.')); };
    signal?.addEventListener('abort', onAbort, { once: true });
    timeout = setTimeout(onAbort, 30_000);
    if (signal?.aborted) onAbort();
  });
  try {
    loading = pdfjs.getDocument({
      data: bytes, worker: pdfjs.PDFWorker.create({ port: worker }),
      useWorkerFetch: false, useWasm: false, stopAtErrors: true,
      disableAutoFetch: true, disableStream: true, enableXfa: false,
      useSystemFonts: false, disableFontFace: true,
    });
    return await Promise.race([
      cancellation,
      (async () => {
        const doc = await loading!.promise;
        if (doc.numPages > KNOWLEDGE_LIMITS.maxPages) throw new Error('PDF exceeds 100 pages. Split it into smaller documents.');
        const pages: ExtractedPage[] = [];
        let chars = 0;
        for (let n = 1; n <= doc.numPages; n++) {
          if (aborted) throw new Error('PDF import cancelled.');
          throwIfAborted(signal);
          const page = await doc.getPage(n);
          try {
            const content = await page.getTextContent();
            let pageText = '';
            for (const item of content.items) {
              if (!('str' in item) || typeof item.str !== 'string') continue;
              pageText += item.str + (item.hasEOL ? '\n' : ' ');
              if (chars + pageText.length > KNOWLEDGE_LIMITS.maxDocumentChars) throw new Error('PDF exceeds the 160,000-character extraction limit. Split it into smaller files.');
            }
            chars += pageText.length;
            pages.push({ text: pageText, page: n });
          } finally {
            page.cleanup();
          }
        }
        return { pages, pageCount: doc.numPages };
      })(),
    ]);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/exceeds|cancelled|timed out/i.test(message)) throw new Error(message);
    throw new Error('PDF could not be parsed. It may be damaged, encrypted, or unsupported.');
  } finally {
    if (timeout) clearTimeout(timeout);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    // Terminating the worker also prevents it accessing any subsequent files.
    void loading?.destroy().catch(() => {});
    worker.terminate();
  }
}

export async function importKnowledgeFile(file: File, identity: { id: string; sourceId: string }, signal?: AbortSignal): Promise<KnowledgeDocument> {
  throwIfAborted(signal);
  if (file.size > KNOWLEDGE_LIMITS.maxFileBytes) throw new Error('Each file must be 8 MB or smaller.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  throwIfAborted(signal);
  const format = identifyFormat(file.name, bytes);
  const extracted = format === 'pdf' ? await extractPdf(bytes, signal) : {
    pages: [{ text: decodeText(bytes), page: null }], pageCount: null,
  };
  throwIfAborted(signal);
  return buildDocument({ ...identity, fileName: file.name, byteLength: file.size, format, ...extracted });
}
