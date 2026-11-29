import { describe, expect, it, mock } from 'bun:test';
import { PDFDocument } from 'pdf-lib';

// Mock Vite ?url worker import for Bun test runtime before loading pdfValidator
mock.module('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href,
}));

import {
  KDP_BLEED_IN,
  KDP_PAPER_SPECS,
  calculateKdpCoverBreakdown,
  getExpectedFullDimensionsIn,
} from './kdpRules';
import { generateSamplePdf } from './pdfEditor';
import type { KdpSpecConfig } from '../types/kdp';

const { validatePdfDocument } = await import('./pdfValidator');

const TARGET_85X85_40P_WHITE_NO_BLEED: KdpSpecConfig = {
  mode: 'cover',
  trimId: '8.5x8.5',
  customWidthIn: 8.5,
  customHeightIn: 8.5,
  bleed: false, // Interior: No Bleed
  paperType: 'white', // Black & White on White paper (0.002252"/page)
  coverPageCount: 40,
  unit: 'in',
};

const SAMPLE_6X9_240P_CREAM: KdpSpecConfig = {
  mode: 'cover',
  trimId: '6x9',
  customWidthIn: 6.0,
  customHeightIn: 9.0,
  bleed: true,
  paperType: 'cream',
  coverPageCount: 240,
  unit: 'in',
};

describe('Dynamic KDP Cover Calculator & Geometry Validation (8.5×8.5, 40p White, No Interior Bleed)', () => {
  it('calculates official KDP spine width, back/front cover trim, and mandatory outer bleed without reusing 240p sample dimensions', () => {
    const breakdown = calculateKdpCoverBreakdown(TARGET_85X85_40P_WHITE_NO_BLEED);
    const oldSample = calculateKdpCoverBreakdown(SAMPLE_6X9_240P_CREAM);

    // 1. Official KDP white paper caliper: 40 * 0.002252" = 0.09008" (0.090")
    expect(KDP_PAPER_SPECS.white.caliperInPerPage).toBe(0.002252);
    expect(breakdown.pageCount).toBe(40);
    expect(breakdown.paperType).toBe('white');
    expect(breakdown.spineWidthIn).toBeCloseTo(0.09008, 5);
    expect(breakdown.spineTextAllowed).toBe(false); // KDP prohibits spine text under 79 pages

    // 2. Clearly distinguish interior bleed (No Bleed) from required cover outer bleed (0.125" all sides)
    expect(breakdown.interiorBleed).toBe(false);
    expect(breakdown.interiorWidthIn).toBe(8.5);
    expect(breakdown.interiorHeightIn).toBe(8.5);
    expect(breakdown.coverOuterBleedIn).toBe(KDP_BLEED_IN);

    // 3. Back cover, spine, front cover, and full-wrap cover dimensions
    expect(breakdown.backCoverWidthIn).toBe(8.5);
    expect(breakdown.backCoverHeightIn).toBe(8.5);
    expect(breakdown.frontCoverWidthIn).toBe(8.5);
    expect(breakdown.frontCoverHeightIn).toBe(8.5);
    expect(breakdown.fullCoverWidthIn).toBeCloseTo(17.34008, 5);
    expect(breakdown.fullCoverHeightIn).toBeCloseTo(8.75, 5);

    // 4. Ensure interior mode & cover mode both evaluate consistently when interior bleed is false
    const interiorExpected = getExpectedFullDimensionsIn({
      ...TARGET_85X85_40P_WHITE_NO_BLEED,
      mode: 'interior',
      bleed: false,
    });
    const coverExpected = getExpectedFullDimensionsIn(TARGET_85X85_40P_WHITE_NO_BLEED);
    expect(interiorExpected.fullW).toBe(8.5);
    expect(interiorExpected.fullH).toBe(8.5);
    expect(coverExpected.fullW).toBeCloseTo(17.34008, 5);
    expect(coverExpected.fullH).toBeCloseTo(8.75, 5);

    // 5. Must NOT reuse 240-page 6x9 sample dimensions (12.850" x 9.250", 0.600" spine)
    expect(oldSample.spineWidthIn).toBeCloseTo(0.6, 5);
    expect(breakdown.spineWidthIn).not.toBeCloseTo(oldSample.spineWidthIn, 2);
    expect(breakdown.fullCoverWidthIn).not.toBeCloseTo(oldSample.fullCoverWidthIn, 2);
    expect(breakdown.fullCoverHeightIn).not.toBeCloseTo(oldSample.fullCoverHeightIn, 2);

    // 6. Assumptions explicitly document formulas, bleed distinction, and non-approval disclaimer
    const assumptionsText = breakdown.assumptions.join(' ');
    expect(assumptionsText).toContain('0.002252"');
    expect(assumptionsText).toContain('No Bleed');
    expect(assumptionsText).toContain('0.125" outer bleed');
    expect(assumptionsText).toContain('does not represent official Amazon KDP approval');
  });

  it('generates and validates dynamic 8.5×8.5 40-page cover PDF geometry with outer bleed', async () => {
    const generated = await generateSamplePdf('cover-wrap', TARGET_85X85_40P_WHITE_NO_BLEED);
    expect(generated.fileName).toBe('kdp-cover-8.5x8.5-40p.pdf');
    expect(generated.recommendedConfig.bleed).toBe(false);
    expect(generated.recommendedConfig.coverPageCount).toBe(40);
    expect(generated.recommendedConfig.paperType).toBe('white');

    // Inspect raw PDF MediaBox directly via pdf-lib
    const rawDoc = await PDFDocument.load(generated.bytes);
    expect(rawDoc.getPageCount()).toBe(1);
    const { width: ptW, height: ptH } = rawDoc.getPage(0).getSize();
    expect(ptW / 72).toBeCloseTo(17.34008, 3);
    expect(ptH / 72).toBeCloseTo(8.75, 3);

    // Validate full PDF geometry via validatePdfDocument even though interior bleed is false
    const report = await validatePdfDocument(
      generated.bytes,
      generated.fileName,
      TARGET_85X85_40P_WHITE_NO_BLEED
    );

    expect(report.pageCount).toBe(1);
    expect(report.spineWidthIn).toBeCloseTo(0.09008, 4);
    expect(report.expectedFullWidthIn).toBeCloseTo(17.34008, 4);
    expect(report.expectedFullHeightIn).toBeCloseTo(8.75, 4);
    expect(report.pages[0].widthIn).toBeCloseTo(17.34008, 3);
    expect(report.pages[0].heightIn).toBeCloseTo(8.75, 3);

    const coverSpreadCheck = report.checks.find((c) => c.id === 'cover-page-count');
    const trimCheck = report.checks.find((c) => c.id === 'trim-dimensions');
    const boxCheck = report.checks.find((c) => c.id === 'page-boxes');
    const barcodeCheck = report.checks.find((c) => c.id === 'cover-barcode-zone');
    const safeCheck = report.checks.find((c) => c.id === 'cover-safe-margins');

    expect(coverSpreadCheck?.status).toBe('pass');
    expect(trimCheck?.status).toBe('pass');
    expect(trimCheck?.summary).toContain('17.340" × 8.750"');
    expect(trimCheck?.detail).toContain('0.125" outer bleed');
    expect(trimCheck?.detail).toContain('0.090" spine width for 40 pages');
    expect(boxCheck?.status).toBe('pass');
    expect(barcodeCheck?.status).toBe('pass');
    expect(safeCheck?.status).toBe('pass');
    expect(report.failCount).toBe(0);
  });

  it('renders calculated dimensions, interior vs cover bleed distinction, validation results, and assumptions in CoverCalculatorView', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { CoverCalculatorView } = await import('../components/CoverCalculatorView');

    const html = renderToStaticMarkup(
      React.createElement(CoverCalculatorView, {
        config: TARGET_85X85_40P_WHITE_NO_BLEED,
        onChangeConfig: () => {},
        onApplyToCoverValidator: () => {},
        onGenerateCoverTemplate: () => {},
        isBusy: false,
      })
    );

    expect(html).toContain('17.340&quot; × 8.750&quot;');
    expect(html).toContain('0.090&quot;');
    expect(html).toContain('8.500&quot; × 8.500&quot;');
    expect(html).toContain('0.125&quot; all sides');
    expect(html).toContain('Interior: No Bleed');
    expect(html).toContain('No spine text (&lt; 79p)');
    expect(html).toContain('does not represent official Amazon KDP approval');
  });

  it('verifies generated Little Planet Gardeners 300 DPI KDP cover PDF geometry, MediaBox/CropBox/TrimBox, and embedded image DPI', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { detectClosestCoverTrim } = await import('./kdpRules');

    const pdfPath = path.resolve(
      process.cwd(),
      'public/assets/little-planet-gardeners-cover-kdp-300dpi.pdf'
    );
    const bytes = new Uint8Array(fs.readFileSync(pdfPath));
    const rawDoc = await PDFDocument.load(bytes);

    expect(rawDoc.getPageCount()).toBe(1);
    const page = rawDoc.getPage(0);
    const mediaBox = page.getMediaBox();
    const cropBox = page.getCropBox();
    const trimBox = page.getTrimBox();

    expect(mediaBox.width / 72).toBeCloseTo(17.34008, 4);
    expect(mediaBox.height / 72).toBeCloseTo(8.75, 4);
    expect(cropBox.x).toBeCloseTo(mediaBox.x, 3);
    expect(cropBox.y).toBeCloseTo(mediaBox.y, 3);
    expect(cropBox.width).toBeCloseTo(mediaBox.width, 3);
    expect(cropBox.height).toBeCloseTo(mediaBox.height, 3);
    expect(trimBox.x).toBeCloseTo(9, 2);
    expect(trimBox.y).toBeCloseTo(9, 2);
    expect(trimBox.width).toBeCloseTo(mediaBox.width - 18, 2);
    expect(trimBox.height).toBeCloseTo(mediaBox.height - 18, 2);
    expect(page.getRotation().angle).toBe(0);

    const detected = detectClosestCoverTrim(mediaBox.width / 72, mediaBox.height / 72);
    expect(detected.trimId).toBe('8.5x8.5');
    expect(detected.estimatedSpineIn).toBeCloseTo(0.09008, 4);

    const report = await validatePdfDocument(
      bytes,
      'little-planet-gardeners-cover-kdp-300dpi.pdf',
      TARGET_85X85_40P_WHITE_NO_BLEED
    );

    expect(report.failCount).toBe(0);
    expect(report.warnCount).toBe(0);
    expect(report.embeddedImages?.length).toBe(1);
    expect(report.embeddedImages?.[0].pixelWidth).toBe(5202);
    expect(report.embeddedImages?.[0].pixelHeight).toBe(2625);
    expect(report.embeddedImages?.[0].minEffectiveDpi).toBeGreaterThanOrEqual(299.9);
    expect(report.checks.find((c) => c.id === 'embedded-images')?.status).toBe('pass');
    expect(report.checks.find((c) => c.id === 'fonts-summary')?.status).toBe('pass');
    expect(report.checks.find((c) => c.id === 'cover-barcode-zone')?.status).toBe('pass');
    expect(report.checks.find((c) => c.id === 'cover-safe-margins')?.status).toBe('pass');
  });
});

