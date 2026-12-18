import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeDownloadName(base: string, ext: string): string {
  const clean = base
    .replace(/[^a-zA-Z0-9\-_\s]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase();
  return `${clean || 'document'}.${ext}`;
}

/**
 * Exports rendered docx-preview page sections (<section class="docx">)
 * into a multi-page PDF matching exact layout, logos, headers, footers, and alignment.
 */
export async function exportPreviewToPdf(
  previewHost: HTMLElement,
  fileName: string
): Promise<void> {
  const pageElements = Array.from(
    previewHost.querySelectorAll<HTMLElement>('section.docx')
  );
  const targets = pageElements.length > 0 ? pageElements : [previewHost];

  // Temporarily reset CSS zoom on wrapper so canvas capture is 1:1
  const zoomLayer = previewHost.closest<HTMLElement>('[data-zoom-layer="true"]');
  const prevZoom = zoomLayer ? zoomLayer.style.zoom : '';
  if (zoomLayer) {
    zoomLayer.style.zoom = '1';
  }

  try {
    let pdf: jsPDF | null = null;

    for (let i = 0; i < targets.length; i++) {
      const pageEl = targets[i];
      const canvas = await html2canvas(pageEl, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.96);
      const pxW = canvas.width;
      const pxH = canvas.height;

      // Convert rendered page aspect ratio to A4 width (210mm)
      const pdfWidthMm = 210;
      const pdfHeightMm = Math.max(100, (pxH * pdfWidthMm) / pxW);
      const orientation = pdfWidthMm > pdfHeightMm ? 'landscape' : 'portrait';

      if (!pdf) {
        pdf = new jsPDF({
          orientation,
          unit: 'mm',
          format: [pdfWidthMm, pdfHeightMm],
          compress: true,
        });
      } else {
        pdf.addPage([pdfWidthMm, pdfHeightMm], orientation);
      }

      pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidthMm, pdfHeightMm, undefined, 'FAST');
    }

    if (pdf) {
      pdf.save(fileName);
    }
  } finally {
    if (zoomLayer) {
      zoomLayer.style.zoom = prevZoom;
    }
  }
}
