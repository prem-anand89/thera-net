import { useEffect, useRef, useState } from 'react';
import { cropImageToBlob, squareOf, START, type Placement } from '@/lib/resizeImage';
import { btnPrimary, btnSecondary, SheetDialog } from './ui';

/** The side of the preview, in CSS pixels. */
const BOX = 256;

/** Place a chosen photo in the circle: drag to move, slide to zoom. */
export function PhotoCropDialog({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (photo: Blob) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [place, setPlace] = useState<Placement>(START);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const square = natural ? squareOf(natural.width, natural.height, place) : null;
  const scale = square ? BOX / square.size : 1;

  /** Move the picture by this many preview pixels. The kept middle stays where the square can really be. */
  function move(dx: number, dy: number) {
    if (!natural) return;
    setPlace((p) => {
      const s = squareOf(natural.width, natural.height, p);
      const per = BOX / s.size;
      const next = squareOf(natural.width, natural.height, { zoom: p.zoom, x: (s.sx + s.size / 2 - dx / per) / natural.width, y: (s.sy + s.size / 2 - dy / per) / natural.height });
      return { zoom: p.zoom, x: (next.sx + next.size / 2) / natural.width, y: (next.sy + next.size / 2) / natural.height };
    });
  }

  async function use() {
    setBusy(true);
    setError(null);
    try {
      onDone(await cropImageToBlob(file, place));
    } catch {
      setError('This picture could not be read. Choose another one.');
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      title="Adjust photo"
      onClose={onCancel}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !natural} onClick={() => void use()}>
            {busy ? 'Saving…' : 'Use photo'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div
          role="application"
          aria-label="Photo position. Drag, or use the arrow keys."
          tabIndex={0}
          className="relative mx-auto cursor-move touch-none overflow-hidden rounded-full border border-[var(--border)] bg-[var(--paper)] select-none"
          style={{ width: BOX, height: BOX }}
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY };
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            move(e.clientX - drag.current.x, e.clientY - drag.current.y);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={(e) => {
            const by = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
            if (!by) return;
            e.preventDefault();
            move(by[0], by[1]);
          }}
        >
          {url && (
            <img
              src={url}
              alt="Your chosen photo"
              draggable={false}
              className="pointer-events-none absolute max-w-none"
              style={natural && square ? { width: natural.width * scale, height: natural.height * scale, left: -square.sx * scale, top: -square.sy * scale } : { visibility: 'hidden' }}
              onLoad={(e) => setNatural({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
              onError={() => setError('This picture could not be read. Choose another one.')}
            />
          )}
        </div>
        <label className="flex items-center gap-3 text-sm text-[var(--muted)]">
          Zoom
          <input type="range" min={1} max={4} step={0.01} value={place.zoom} className="min-h-11 flex-1 accent-[var(--teal)]" onChange={(e) => setPlace((p) => ({ ...p, zoom: Number(e.target.value) }))} />
        </label>
        <p className="text-center text-xs text-[var(--muted)]">Drag the photo to move it.</p>
      </div>
    </SheetDialog>
  );
}
