// The paper layout of a home program (clinic, link and QR, exercises section by section with picture, steps and dose),
// separate from printing it. `PrintSheet` wraps it for printing on its own; the Visit Summary prints it after the summary.
// No portal, no print-only CSS and no window.print() here, so it can sit inside another page.
import { EXERCISE_PHASE_LABELS } from '@/domain/hep';
import { describeDose } from '@/domain/hepDose';
import { hepMediaService } from '@/services/hepMediaService';
import type { HepItemInput } from '@/services/hepService';
import { groupItemsByPhase, itemDose } from './hepItems';

export interface ProgramPrintAssets {
  /** Storage key -> signed picture URL. Empty when offline or on any error (the sheet prints as text). */
  pictures: Record<string, string>;
  qr: { size: number; path: string } | null;
}

/** The QR code for the link and the signed picture links. Never throws: a failure just leaves that part out. */
export async function loadProgramPrintAssets(clinicId: string, items: HepItemInput[], link?: string | null): Promise<ProgramPrintAssets> {
  let qr: ProgramPrintAssets['qr'] = null;
  if (link) {
    try {
      const { default: QRCode } = await import('qrcode');
      const symbol = QRCode.create(link, { errorCorrectionLevel: 'M' });
      const { size, data } = symbol.modules;
      let path = '';
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (data[r * size + c]) path += `M${c} ${r}h1v1h-1z`;
        }
      }
      qr = { size, path };
    } catch { /* print without QR */ }
  }
  let pictures: Record<string, string> = {};
  const keys = [...new Set(items.map((i) => i.mediaKeys[0]).filter((k): k is string => !!k))];
  if (keys.length > 0) {
    try { pictures = await hepMediaService.mintViewUrls(clinicId, keys); } catch { /* print without pictures */ }
  }
  return { pictures, qr };
}

export interface ProgramPrintBodyProps extends ProgramPrintAssets {
  clinicName: string;
  /** Optional: omitted for standalone template / exercise handouts. */
  patientName?: string | null;
  programTitle: string;
  /** Optional: omitted for standalone handouts without a patient portal link or QR code. */
  link?: string | null;
  /** Shown only when given. */
  pin?: string | null;
  items: HepItemInput[];
}

export function ProgramPrintBody({ clinicName, patientName, programTitle, link, pin, items, pictures, qr }: ProgramPrintBodyProps) {
  return (
    <>
      <h1 style={{ fontSize: '22pt', margin: 0 }}>{clinicName}</h1>
      <p style={{ fontSize: '14pt', margin: '4pt 0' }}>{patientName ? `Home exercise program for ${patientName}` : 'Home exercise program'}</p>
      {programTitle && <p style={{ fontSize: '12pt', margin: '0 0 10pt' }}>{programTitle}</p>}
      {link && (
        <div style={{ border: '2pt solid #000', padding: '8pt', margin: '8pt 0' }}>
          <div style={{ display: 'flex', gap: '10pt', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontSize: '11pt' }}>1. Open this link on your phone:</p>
              <p style={{ margin: '3pt 0 0', fontSize: '10.5pt', wordBreak: 'break-all' }}><strong>{link}</strong></p>
            </div>
            {qr && (
              <svg
                role="img"
                aria-label="QR code to open the program link"
                viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`}
                shapeRendering="crispEdges"
                style={{ width: '3cm', height: '3cm', flexShrink: 0, background: '#fff' }}
              >
                <rect x={-2} y={-2} width={qr.size + 4} height={qr.size + 4} fill="#fff" />
                <path d={qr.path} fill="#000" />
              </svg>
            )}
          </div>
          {pin && <p style={{ margin: '6pt 0 0', fontSize: '11pt' }}>2. Enter your PIN: <strong style={{ fontSize: '24pt', letterSpacing: '6pt' }}>{pin}</strong></p>}
          <p style={{ margin: '6pt 0 0', fontSize: '11pt' }}>{pin ? '3.' : '2.'} Tick “Remember this phone” so you are not asked again.</p>
          <p style={{ margin: '6pt 0 0', fontSize: '10pt' }}>Keep this sheet private. Share the link only with the person helping you.</p>
        </div>
      )}
      {groupItemsByPhase(items).map((s) => (
        <section key={s.phase} style={{ margin: '10pt 0' }}>
          <h2 style={{ fontSize: '14pt', borderBottom: '1pt solid #000', margin: '0 0 6pt' }}>{EXERCISE_PHASE_LABELS[s.phase]}</h2>
          {s.rows.map(({ item }, n) => (
            <div key={n} style={{ display: 'flex', gap: '10pt', margin: '0 0 8pt' }}>
              {item.mediaKeys[0] && pictures[item.mediaKeys[0]] && (
                <img
                  src={pictures[item.mediaKeys[0]]}
                  alt=""
                  style={{ width: '90pt', height: '90pt', objectFit: 'contain', background: '#fff', border: '0.75pt solid #d4d4d4', borderRadius: '4pt', padding: '2pt', flexShrink: 0 }}
                />
              )}
              <div>
                <p style={{ margin: 0, fontSize: '12pt', fontWeight: 700 }}>{item.title}{item.optional ? ' (optional)' : ''}</p>
                <p style={{ margin: '1pt 0', fontSize: '10.5pt' }}>{describeDose(itemDose(item))}</p>
                {item.instructions.trim() && <ol style={{ margin: '2pt 0 0 14pt', padding: 0, fontSize: '10pt' }}>{item.instructions.split('\n').filter((l) => l.trim()).map((l, i) => <li key={i}>{l}</li>)}</ol>}
                {item.stopIf.trim() && <p style={{ margin: '2pt 0 0', fontSize: '10pt' }}>Stop if: {item.stopIf}</p>}
                {item.specialInstructions?.trim() && <p style={{ margin: '2pt 0 0', fontSize: '10pt', fontStyle: 'italic' }}>{item.specialInstructions}</p>}
              </div>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
