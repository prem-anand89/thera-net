import { useLayoutEffect, useRef, type ReactNode } from 'react';

const PAGE_WIDTH = 794; // A4 at 96 dpi, the width the PDF is drawn at.

/**
 * A full A4 page shrunk to the screen's width, so a phone shows the same page as the PDF and the reader can pinch to
 * zoom. Never enlarged. Printing uses the page itself.
 */
export function FitPage({ children }: { children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const page = pageRef.current;
    if (!frame || !page) return;
    const fit = () => {
      if (!frame.offsetWidth) return;
      const ratio = Math.min(1, frame.offsetWidth / PAGE_WIDTH);
      page.style.transform = ratio === 1 ? '' : `scale(${ratio})`;
      // A transform doesn't change the space the page takes, so the frame gets the shrunken height.
      frame.style.height = `${Math.ceil(page.offsetHeight * ratio)}px`;
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    observer.observe(page);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={frameRef} className="mx-auto w-full max-w-[794px] overflow-hidden print:!h-auto print:max-w-none print:overflow-visible">
      <div ref={pageRef} className="w-[794px] origin-top-left print:w-auto print:!transform-none">
        {children}
      </div>
    </div>
  );
}
