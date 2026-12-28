import { useEffect, useRef, useState } from 'react';
import { cropImageToBlob, squareOf, START, type Placement } from '@/lib/resizeImage';
import { btnPrimary, btnSecondary, SheetDialog } from './ui';

/** The side of the circle, and how much of the photo shows faintly around it, in CSS pixels. */
const BOX = 256;
const EDGE = 12;
const MAX_ZOOM = 4;

type Point = { x: number; y: number };
const apart = ([a, b]: Point[]) => Math.hypot(a.x - b.x, a.y - b.y);

/** Place a chosen photo in the circle: drag to move, pinch or slide to zoom. */
export function PhotoCropDialog({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (photo: Blob) => void | Promise<void> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [place, setPlace] = useState<Placement>(START);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The fingers (or mouse) on the picture now. */
  const touches = useRef(new Map<number, Point>());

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

  const zoomBy = (times: number) => setPlace((p) => ({ ...p, zoom: Math.min(MAX_ZOOM, Math.max(1, p.zoom * times)) }));

  /** One finger moves the picture; two also zoom it, by how far apart they get. */
  function onMove(id: number, at: Point) {
    const last = touches.current.get(id);
    if (!last) return;
    const before = [...touches.current.values()];
    touches.current.set(id, at);
    const now = [...touches.current.values()];
    if (now.length === 2 && apart(before) > 0) zoomBy(apart(now) / apart(before));
    move((at.x - last.x) / now.length, (at.y - last.y) / now.length);
  }
  const lift = (id: number) => void touches.current.delete(id);

  async function use() {
    setBusy(true);
    setError(null);
    try {
      const photo = await cropImageToBlob(file, place);
      // Stays open, saying "Saving…", until the photo is uploaded.
      await onDone(photo);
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
          className="relative mx-auto cursor-move touch-none overflow-hidden rounded-2xl bg-[var(--paper)] select-none"
          style={{ width: BOX + EDGE * 2, height: BOX + EDGE * 2 }}
          onPointerDown={(e) => {
            touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => onMove(e.pointerId, { x: e.clientX, y: e.clientY })}
          onPointerUp={(e) => lift(e.pointerId)}
          onPointerCancel={(e) => lift(e.pointerId)}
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
              style={natural && square ? { width: natural.width * scale, height: natural.height * scale, left: EDGE - square.sx * scale, top: EDGE - square.sy * scale } : { visibility: 'hidden' }}
              onLoad={(e) => setNatural({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
              onError={() => setError('This picture could not be read. Choose another one.')}
            />
          )}
          {/* What the circle leaves out stays visible, faded. */}
          <div aria-hidden className="pointer-events-none absolute rounded-full border-2 border-white shadow-[0_0_0_999px_rgba(255,255,255,0.65)]" style={{ inset: EDGE }} />
        </div>
        <label className="flex items-center gap-3 text-sm text-[var(--muted)]">
          Zoom
          <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={place.zoom} className="min-h-11 flex-1 accent-[var(--teal)]" onChange={(e) => setPlace((p) => ({ ...p, zoom: Number(e.target.value) }))} />
        </label>
        <p className="text-center text-xs text-[var(--muted)]">Drag to move it. Pinch or slide to zoom.</p>
      </div>
    </SheetDialog>
  );
}
