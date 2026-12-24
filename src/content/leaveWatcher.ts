/**
 * Calls `onLeave` once the pointer has been outside `host` (our shadow host: subtitle overlay +
 * popup) for `graceMs`. The grace lets the pointer cross the gap between the subtitle and the
 * popup. Works with closed shadow roots: the composed path from a document listener still
 * contains the host. Returns a stop function.
 */
export function watchPointerLeave(doc: Document, host: Element, graceMs: number, onLeave: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const outside = () => {
    if (done || timer) return;
    timer = setTimeout(() => { timer = null; done = true; stop(); onLeave(); }, graceMs);
  };
  const onMove = (e: MouseEvent) => { if (e.composedPath().includes(host)) cancel(); else outside(); };
  // No next element = the mouse left the window/frame. A lifted finger looks the same, but has left nothing.
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const onOut = (e: MouseEvent) => { if (!e.relatedTarget && !touch) outside(); };
  doc.addEventListener('mousemove', onMove, true);
  doc.addEventListener('mouseout', onOut, true);
  function stop() {
    cancel();
    doc.removeEventListener('mousemove', onMove, true);
    doc.removeEventListener('mouseout', onOut, true);
  }
  return () => { done = true; stop(); };
}
