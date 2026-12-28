/**
 * A staff photo is shown in a circle, so it is stored as a square that the person has placed themselves: a multi-MB phone
 * photo never reaches storage, and nobody's head is cut off by centring a tall picture.
 */
export interface Placement {
  /** 1 shows as much of the photo as a square can; more zooms in. */
  zoom: number;
  /** The point of the photo at the middle of the square, as a share of its width and height. */
  x: number;
  y: number;
}

/** Faces sit a little above the middle of a portrait. */
export const START: Placement = { zoom: 1, x: 0.5, y: 0.35 };

/** The square of the photo that a placement shows, in the photo's own pixels. It never leaves the photo. */
export function squareOf(width: number, height: number, p: Placement): { sx: number; sy: number; size: number } {
  const size = Math.min(width, height) / Math.max(1, p.zoom);
  const inside = (middle: number, length: number) => Math.min(Math.max(middle - size / 2, 0), length - size);
  return { sx: inside(p.x * width, width), sy: inside(p.y * height, height), size };
}

/** That square as a JPEG of at most `max` pixels a side. Never upscales. */
export async function cropImageToBlob(file: Blob, placement: Placement, max = 512, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { sx, sy, size } = squareOf(bitmap.width, bitmap.height, placement);
  const out = Math.round(Math.min(max, size));

  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  // JPEG has no see-through: without this a cut-out PNG turns black.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, out, out);
  bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode image'))), 'image/jpeg', quality);
  });
}
