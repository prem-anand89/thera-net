// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const crop = vi.fn();
vi.mock('@/lib/resizeImage', async (real) => ({ ...(await real<typeof import('@/lib/resizeImage')>()), cropImageToBlob: (...a: unknown[]) => crop(...a) }));
const { PhotoCropDialog } = await import('./PhotoCropDialog');
const { squareOf, START } = await import('@/lib/resizeImage');

const file = new File(['x'], 'me.jpg', { type: 'image/jpeg' });
const load = () => {
  const img = screen.getByAltText('Your chosen photo');
  Object.defineProperties(img, { naturalWidth: { value: 600 }, naturalHeight: { value: 1000 } });
  fireEvent.load(img);
  return img;
};
beforeEach(() => {
  crop.mockReset().mockResolvedValue(new Blob(['square']));
  URL.createObjectURL = vi.fn(() => 'blob:me');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('the square of a photo', () => {
  it('starts a little above the middle of a portrait, and never leaves the picture', () => {
    expect(squareOf(600, 1000, START)).toEqual({ sx: 0, sy: 50, size: 600 });
    expect(squareOf(600, 1000, { zoom: 1, x: 0.5, y: 0 })).toEqual({ sx: 0, sy: 0, size: 600 });
    expect(squareOf(600, 1000, { zoom: 2, x: 1, y: 1 })).toEqual({ sx: 300, sy: 700, size: 300 });
    expect(squareOf(1000, 600, { zoom: 0.5, x: 0.5, y: 0.5 })).toEqual({ sx: 200, sy: 0, size: 600 });
  });
});

describe('adjusting a photo', () => {
  it('moves and zooms the picture, and saves what is in the circle', async () => {
    const onDone = vi.fn();
    render(<PhotoCropDialog file={file} onCancel={vi.fn()} onDone={onDone} />);
    const img = load();
    const box = screen.getByRole('application');
    const top = () => parseFloat(img.style.top);
    const before = top();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(top()).toBeCloseTo(before + 8, 1);
    fireEvent.change(screen.getByLabelText('Zoom'), { target: { value: '2' } });
    expect(parseFloat(img.style.width)).toBeCloseTo(512, 0);
    fireEvent.click(screen.getByRole('button', { name: 'Use photo' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(crop).toHaveBeenCalledWith(file, expect.objectContaining({ zoom: 2 }));
  });

  it('zooms with two fingers', () => {
    render(<PhotoCropDialog file={file} onCancel={vi.fn()} onDone={vi.fn()} />);
    const img = load();
    const box = screen.getByRole('application');
    fireEvent.pointerDown(box, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerDown(box, { pointerId: 2, clientX: 140, clientY: 100 });
    fireEvent.pointerMove(box, { pointerId: 2, clientX: 180, clientY: 100 });
    expect(parseFloat(img.style.width)).toBeCloseTo(512, 0);
  });

  it('says it is saving until the upload is done', async () => {
    let done = () => {};
    render(<PhotoCropDialog file={file} onCancel={vi.fn()} onDone={() => new Promise<void>((r) => (done = r))} />);
    load();
    fireEvent.click(screen.getByRole('button', { name: 'Use photo' }));
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
    done();
  });

  it('says when the picture cannot be read, and can be left', async () => {
    const onCancel = vi.fn();
    crop.mockRejectedValue(new Error('bad'));
    render(<PhotoCropDialog file={file} onCancel={onCancel} onDone={vi.fn()} />);
    load();
    fireEvent.click(screen.getByRole('button', { name: 'Use photo' }));
    expect(await screen.findByText(/could not be read/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});
