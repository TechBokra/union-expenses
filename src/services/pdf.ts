import { downloadBlob } from '../lib/download';

/** Renders a DOM element (Arabic, RTL) to a multi-page A4 PDF. Loaded on demand to keep the app light. */
export async function elementToPdf(el: HTMLElement, fileName: string, share = false) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
  document.body.classList.add('pdf-render');
  // Files are always light, like paper. The chart's colours are read from the page itself, so the page turns light for a moment.
  const theme = document.documentElement.dataset.theme;
  delete document.documentElement.dataset.theme;
  // Long lists are drawn in parts (components/MoreRows.tsx): a file needs every row, like printing does.
  window.dispatchEvent(new Event('beforeprint'));
  try {
    // Browsers refuse a picture taller than about 65,000 pixels.
    const scale = Math.min(2, 60_000 / el.scrollHeight);
    const canvas = await html2canvas(el, { scale, backgroundColor: '#ffffff', useCORS: true });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const imgW = pageW - margin * 2;
    const pxPerMm = canvas.width / imgW;
    const sliceH = Math.floor((pageH - margin * 2) * pxPerMm);
    for (let y = 0, page = 0; y < canvas.height; y += sliceH, page++) {
      const part = document.createElement('canvas');
      part.width = canvas.width;
      part.height = Math.min(sliceH, canvas.height - y);
      part.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, part.height, 0, 0, canvas.width, part.height);
      if (page > 0) pdf.addPage();
      pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, imgW, part.height / pxPerMm);
    }
    const blob = pdf.output('blob');
    const file = new File([blob], fileName, { type: 'application/pdf' });
    if (share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: fileName });
      return;
    }
    downloadBlob(blob, fileName);
  } finally {
    window.dispatchEvent(new Event('afterprint'));
    if (theme) document.documentElement.dataset.theme = theme;
    document.body.classList.remove('pdf-render');
  }
}
