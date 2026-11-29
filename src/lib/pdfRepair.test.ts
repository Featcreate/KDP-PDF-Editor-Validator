import { describe, expect, it, mock } from 'bun:test';
import { PDFDocument, PDFName, PDFNull, StandardFonts, degrees } from 'pdf-lib';

// Mock Vite ?url worker import for Bun test runtime before loading pdfValidator
mock.module('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href,
}));

import {
  applyHeaderAndPageNumbers,
  generateSamplePdf,
  movePdfPage,
  padToMinimumPages,
  repairOuterTopBottomMargins,
  resizePagesToKdpTrim,
  rotatePdfPage,
  shiftPagesForGutter,
} from './pdfEditor';
import type { KdpSpecConfig } from '../types/kdp';

const { validatePdfDocument } = await import('./pdfValidator');

const SPEC_6X9: KdpSpecConfig = {
  mode: 'interior',
  trimId: '6x9',
  customWidthIn: 6,
  customHeightIn: 9,
  bleed: false,
  paperType: 'cream',
  coverPageCount: 240,
  unit: 'in',
};

describe('KDP PDF repair & Scale to KDP Trim regression suite', () => {
  it('repairs draft-6x9-with-issues-16p.pdf (including missing Contents on page 6), preserves text, and passes trim preflight', async () => {
    const sample = await generateSamplePdf('interior-issues', SPEC_6X9);
    expect(sample.fileName).toBe('draft-6x9-with-issues-16p.pdf');

    // Confirm page 6 genuinely has no /Contents entry before repair
    const rawDoc = await PDFDocument.load(sample.bytes);
    expect(rawDoc.getPageCount()).toBe(16);
    expect(rawDoc.getPage(5).node.get(PDFName.of('Contents'))).toBeUndefined();

    // Initial Preflight detects page 4 size mismatch (8.5x11)
    const beforeReport = await validatePdfDocument(sample.bytes, sample.fileName, SPEC_6X9);
    const beforeTrimCheck = beforeReport.checks.find((c) => c.id === 'trim-dimensions');
    expect(beforeTrimCheck?.status).toBe('fail');
    expect(beforeTrimCheck?.affectedPages).toEqual([4]);

    // Scale to KDP Trim must succeed without "Can't embed page with missing Contents"
    const resized = await resizePagesToKdpTrim(sample.bytes, SPEC_6X9, 'scale');
    expect(resized.bytes).not.toBe(sample.bytes);
    expect(resized.summary).toContain('Scaled 16 page(s)');

    // Re-run Preflight after Scale to KDP Trim
    const afterReport = await validatePdfDocument(resized.bytes, sample.fileName, SPEC_6X9);
    const afterTrimCheck = afterReport.checks.find((c) => c.id === 'trim-dimensions');
    expect(afterTrimCheck?.status).toBe('pass');
    expect(afterTrimCheck?.affectedPages).toEqual([]);

    for (const p of afterReport.pages) {
      expect(Math.abs(p.widthIn - 6.0)).toBeLessThan(0.015);
      expect(Math.abs(p.heightIn - 9.0)).toBeLessThan(0.015);
    }

    // Ensure content on resized pages (especially page 4) was preserved, not turned blank
    const page1 = afterReport.pages[0];
    const page4 = afterReport.pages[3];
    const page6 = afterReport.pages[5];
    expect(page1.isBlank).toBe(false);
    expect(page4.isBlank).toBe(false);
    expect(page4.textCount).toBeGreaterThan(0);
    expect(page6.isBlank).toBe(true);
  });

  it('applies mirrored gutter shift on draft-6x9-with-issues-16p.pdf without failing on blank page 6', async () => {
    const sample = await generateSamplePdf('interior-issues', SPEC_6X9);
    const shifted = await shiftPagesForGutter(sample.bytes, 0.25, 0);

    const afterReport = await validatePdfDocument(shifted.bytes, sample.fileName, SPEC_6X9);
    const gutterCheck = afterReport.checks.find((c) => c.id === 'gutter-margins');
    expect(gutterCheck?.status).toBe('pass');
    expect(afterReport.pages[5].isBlank).toBe(true);
    expect(afterReport.pages[2].isBlank).toBe(false);
  });

  it('handles pages with empty Contents array, PDFNull Contents, annotations, and 90-degree rotation', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    // Page 1: Letter page rotated 90 degrees (visually 11 x 8.5) with text + link annotation
    const p1 = doc.addPage([612, 792]);
    p1.setRotation(degrees(90));
    p1.drawText('Rotated page content preserved', { x: 100, y: 400, size: 14, font });
    const annotDict = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [100, 390, 300, 420],
    });
    p1.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(annotDict)]));

    // Page 2: Empty Contents array []
    const p2 = doc.addPage([612, 792]);
    p2.node.set(PDFName.of('Contents'), doc.context.obj([]));

    // Page 3: PDFNull Contents
    const p3 = doc.addPage([612, 792]);
    p3.node.set(PDFName.of('Contents'), PDFNull);

    const bytes = await doc.save();
    const resized = await resizePagesToKdpTrim(bytes, SPEC_6X9, 'scale');

    const report = await validatePdfDocument(resized.bytes, 'unusual-structures.pdf', SPEC_6X9);
    expect(report.pageCount).toBe(3);
    expect(report.checks.find((c) => c.id === 'trim-dimensions')?.status).toBe('pass');
    expect(report.pages[0].rotation).toBe(0);
    expect(report.pages[0].isBlank).toBe(false);
    expect(report.pages[1].isBlank).toBe(true);
    expect(report.pages[2].isBlank).toBe(true);

    // Confirm annotation still exists and its Rect was transformed cleanly
    const repairedDoc = await PDFDocument.load(resized.bytes);
    const annots = repairedDoc.getPage(0).node.Annots();
    expect(annots?.size()).toBe(1);
  });

  it('stops and reports exact page number and reason when a page has malformed Contents', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([612, 792]);
    p1.drawText('Valid page 1', { x: 72, y: 700, size: 12, font });

    const p2 = doc.addPage([612, 792]);
    // Put an invalid dictionary directly as /Contents on Page 2
    p2.node.set(PDFName.of('Contents'), doc.context.obj({ Invalid: true }));

    const bytes = await doc.save();
    await expect(resizePagesToKdpTrim(bytes, SPEC_6X9, 'scale')).rejects.toThrow(
      /Page 2.*Contents/
    );
  });

  it('supports subsequent page edits (rotate, reorder, stamp numbers) after resize without mutating original bytes', async () => {
    const sample = await generateSamplePdf('interior-issues', SPEC_6X9);
    const originalCopy = sample.bytes.slice();

    const resized = await resizePagesToKdpTrim(sample.bytes, SPEC_6X9, 'scale');
    const rotated = await rotatePdfPage(resized.bytes, 0, 90);
    const moved = await movePdfPage(rotated.bytes, 0, 1);
    const stamped = await applyHeaderAndPageNumbers(moved.bytes, {
      addPageNumbers: true,
      pageNumberStartPage: 1,
      pageNumberPosition: 'bottom-center',
      headerText: 'Test Book',
      headerStartPage: 1,
      fontSize: 10,
      fontFamily: 'times',
      marginFromEdgeIn: 0.45,
    });

    // Original buffer remains untouched for Undo / Reset
    expect(sample.bytes).toEqual(originalCopy);

    const finalDoc = await PDFDocument.load(stamped.bytes);
    expect(finalDoc.getPageCount()).toBe(16);
    expect(finalDoc.getPage(1).getRotation().angle).toBe(90);
  });

  it('reports exact edge, measured distance, required minimum, and violation for 24-page sample and safely repairs pages 4 and 5 without modifying passing pages', async () => {
    const sample = await generateSamplePdf('interior-issues', SPEC_6X9);
    const padded = await padToMinimumPages(sample.bytes, SPEC_6X9, 24);
    const scaled = await resizePagesToKdpTrim(padded.bytes, SPEC_6X9, 'scale');
    const shifted = await shiftPagesForGutter(scaled.bytes, 0.225, 0);

    // Before margin repair: outer-margins fails on pages 4 (outer) and 5 (top)
    const beforeReport = await validatePdfDocument(shifted.bytes, 'draft-24p.pdf', SPEC_6X9);
    expect(beforeReport.pageCount).toBe(24);

    const outerCheckBefore = beforeReport.checks.find((c) => c.id === 'outer-margins');
    expect(outerCheckBefore?.status).toBe('fail');
    expect(outerCheckBefore?.affectedPages).toEqual([4, 5]);
    expect(outerCheckBefore?.autoFixAction).toBe('fix-outer-margins');

    const details = outerCheckBefore?.marginDetails ?? [];
    const p4Detail = details.find((d) => d.pageNumber === 4);
    const p5Detail = details.find((d) => d.pageNumber === 5);

    expect(p4Detail).toBeDefined();
    expect(p4Detail?.edge).toBe('outer');
    expect(p4Detail?.requiredIn).toBe(0.25);
    expect(p4Detail!.measuredIn).toBeLessThan(0.25);
    expect(p4Detail!.violationIn).toBeCloseTo(0.25 - p4Detail!.measuredIn, 2);

    expect(p5Detail).toBeDefined();
    expect(p5Detail?.edge).toBe('top');
    expect(p5Detail?.requiredIn).toBe(0.25);
    expect(p5Detail!.measuredIn).toBeLessThan(0.25);
    expect(p5Detail!.violationIn).toBeCloseTo(0.25 - p5Detail!.measuredIn, 2);

    // Inspect raw /Contents array length before repair on passing pages vs violating pages
    const beforePdf = await PDFDocument.load(shifted.bytes);
    const beforePassPage1Contents = beforePdf.getPage(0).node.get(PDFName.of('Contents'))?.toString();
    const beforePassPage3Contents = beforePdf.getPage(2).node.get(PDFName.of('Contents'))?.toString();
    const beforePassPage6Contents = beforePdf.getPage(5).node.get(PDFName.of('Contents'));

    // Safe inward repair only touches pages 4 and 5
    const beforeCopy = shifted.bytes.slice();
    const repaired = await repairOuterTopBottomMargins(shifted.bytes, beforeReport);
    expect(shifted.bytes).toEqual(beforeCopy); // Undo buffer preserved
    expect(repaired.repairedPages.map((p) => p.pageNumber)).toEqual([4, 5]);
    expect(repaired.untouchedCount).toBe(22);

    // Passing pages must not have been modified or wrapped
    const afterPdf = await PDFDocument.load(repaired.bytes);
    expect(afterPdf.getPage(0).node.get(PDFName.of('Contents'))?.toString()).toBe(
      beforePassPage1Contents
    );
    expect(afterPdf.getPage(2).node.get(PDFName.of('Contents'))?.toString()).toBe(
      beforePassPage3Contents
    );
    expect(afterPdf.getPage(5).node.get(PDFName.of('Contents'))).toBe(beforePassPage6Contents);

    // Re-run Preflight and verify pages 4 and 5 now pass all margin checks with content preserved
    const afterReport = await validatePdfDocument(repaired.bytes, 'draft-24p.pdf', SPEC_6X9);
    const outerCheckAfter = afterReport.checks.find((c) => c.id === 'outer-margins');
    const gutterCheckAfter = afterReport.checks.find((c) => c.id === 'gutter-margins');
    const trimCheckAfter = afterReport.checks.find((c) => c.id === 'trim-dimensions');

    expect(outerCheckAfter?.status).toBe('pass');
    expect(outerCheckAfter?.affectedPages).toEqual([]);
    expect(outerCheckAfter?.marginDetails ?? []).toEqual([]);
    expect(gutterCheckAfter?.status).toBe('pass');
    expect(trimCheckAfter?.status).toBe('pass');

    expect(afterReport.pages[3].violations).toEqual([]);
    expect(afterReport.pages[3].isBlank).toBe(false);
    expect(afterReport.pages[3].textCount).toBe(beforeReport.pages[3].textCount);

    expect(afterReport.pages[4].violations).toEqual([]);
    expect(afterReport.pages[4].isBlank).toBe(false);
    expect(afterReport.pages[4].textCount).toBe(beforeReport.pages[4].textCount);
  });

  it('renders per-edge margin measurements in PreflightPanel, SVG violation highlights in PdfCanvasViewer, and Before/After details in MarginRepairModal', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { PreflightPanel } = await import('../components/PreflightPanel');
    const { PdfCanvasViewer } = await import('../components/PdfCanvasViewer');
    const { MarginRepairModal } = await import('../components/MarginRepairModal');

    const sample = await generateSamplePdf('interior-issues', SPEC_6X9);
    const padded = await padToMinimumPages(sample.bytes, SPEC_6X9, 24);
    const scaled = await resizePagesToKdpTrim(padded.bytes, SPEC_6X9, 'scale');
    const shifted = await shiftPagesForGutter(scaled.bytes, 0.225, 0);

    const beforeReport = await validatePdfDocument(shifted.bytes, 'draft-24p.pdf', SPEC_6X9);
    expect(beforeReport.reportSchemaVersion).toBe(2);

    const preflightHtml = renderToStaticMarkup(
      React.createElement(PreflightPanel, {
        report: beforeReport,
        config: SPEC_6X9,
        currentPage: 4,
        onJumpToPage: () => {},
        onAutoFix: () => {},
        onExportReport: () => {},
        onRevalidate: () => {},
        isBusy: false,
      })
    );

    expect(preflightHtml).toContain('p. 4');
    expect(preflightHtml).toContain('outer');
    expect(preflightHtml).toContain('0.234&quot;');
    expect(preflightHtml).toContain('0.250&quot;');
    expect(preflightHtml).toContain('-0.016&quot;');
    expect(preflightHtml).toContain('p. 5');
    expect(preflightHtml).toContain('top');
    expect(preflightHtml).toContain('0.028&quot;');
    expect(preflightHtml).toContain('-0.222&quot;');
    expect(preflightHtml).toContain('Preview &amp; Repair Margins');

    const viewerP4Html = renderToStaticMarkup(
      React.createElement(PdfCanvasViewer, {
        pdfBytes: shifted.bytes,
        report: beforeReport,
        config: SPEC_6X9,
        guides: { trim: true, bleed: true, safeMargins: true, violations: true },
        currentPage: 4,
        onPageChange: () => {},
        canUndo: true,
        onUndo: () => {},
        onResetOriginal: () => {},
        isModified: true,
      })
    );
    expect(viewerP4Html).toContain('OUTER 0.234&quot; (req 0.250&quot;, -0.016&quot;)');
    expect(viewerP4Html).toContain('rgba(220, 38, 38, 0.22)');

    const viewerP5Html = renderToStaticMarkup(
      React.createElement(PdfCanvasViewer, {
        pdfBytes: shifted.bytes,
        report: beforeReport,
        config: SPEC_6X9,
        guides: { trim: true, bleed: true, safeMargins: true, violations: true },
        currentPage: 5,
        onPageChange: () => {},
        canUndo: true,
        onUndo: () => {},
        onResetOriginal: () => {},
        isModified: true,
      })
    );
    expect(viewerP5Html).toContain('TOP 0.028&quot; (req 0.250&quot;, -0.222&quot;)');

    const repaired = await repairOuterTopBottomMargins(shifted.bytes, beforeReport);
    const afterReport = await validatePdfDocument(repaired.bytes, 'draft-24p.pdf', SPEC_6X9);

    const modalHtml = renderToStaticMarkup(
      React.createElement(MarginRepairModal, {
        beforeBytes: shifted.bytes,
        afterBytes: repaired.bytes,
        beforeReport,
        afterReport,
        plans: repaired.repairedPages,
        untouchedCount: repaired.untouchedCount,
        config: SPEC_6X9,
        isBusy: false,
        onCancel: () => {},
        onConfirmApply: () => {},
      })
    );
    expect(modalHtml).toContain('Safe Margin Repair');
    expect(modalHtml).toContain('22 passing pages');
    expect(modalHtml).toContain('Page 4 passes after repair');
    expect(modalHtml).toContain('Apply Safe Inward Repair (2 Pages)');
  });
});
