import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Render the authenticated bytes without exposing a URL to the browser PDF viewer. */
export default function ProtectedPdfCanvas({ blob }: { blob: Blob }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState(800);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let task: ReturnType<typeof getDocument> | undefined;
    setPdf(null); setPage(1); setError(false);
    void blob.arrayBuffer().then(bytes => {
      if (!active) return;
      task = getDocument({ data: new Uint8Array(bytes), disableAutoFetch: true, disableStream: true });
      return task.promise.then(document => { if (active) setPdf(document); });
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; if (task) void task.destroy().catch(() => undefined); };
  }, [blob]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = () => setWidth(Math.max(1, element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    const target = canvas.current;
    let active = true;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    void pdf.getPage(page).then(documentPage => {
      if (!active) return;
      const base = documentPage.getViewport({ scale: 1 });
      const viewport = documentPage.getViewport({ scale: Math.min(width / base.width, 2) });
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      target.width = Math.floor(viewport.width * ratio);
      target.height = Math.floor(viewport.height * ratio);
      target.style.width = `${viewport.width}px`;
      target.style.height = `${viewport.height}px`;
      renderTask = documentPage.render({ canvas: target, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] });
      return renderTask.promise;
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; renderTask?.cancel(); };
  }, [pdf, page, width]);

  return <div ref={container} className="w-full">
    {error ? <p role="alert" className="p-4 text-center text-white">This PDF could not be displayed.</p> : <>
      {!pdf ? <p role="status" className="p-4 text-center text-white">Preparing PDF…</p> : null}
      <div className="relative mx-auto w-fit max-w-full">
        <canvas ref={canvas} aria-label={`Protected title document, page ${page}`} className="block max-w-full bg-white" />
      </div>
      {pdf ? <div className="flex items-center justify-center gap-4 p-3 text-sm text-white">
        <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="rounded border px-3 py-1 disabled:opacity-40">Previous</button>
        <span>Page {page} of {pdf.numPages}</span>
        <button type="button" disabled={page >= pdf.numPages} onClick={() => setPage(p => p + 1)} className="rounded border px-3 py-1 disabled:opacity-40">Next</button>
      </div> : null}
    </>}
  </div>;
}
