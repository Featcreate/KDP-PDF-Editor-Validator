import { PDFDocument } from 'pdf-lib';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { getPdfJs } from './pdfjsSetup';
import {
  KDP_BLEED_IN,
  KDP_MIN_PAGES,
  KDP_PAPER_SPECS,
  getExpectedFullDimensionsIn,
  getMinInsideMarginIn,
  getMinOutsideMarginFromTrimIn,
  ptToIn,
} from './kdpRules';
import type {
  BoxRectIn,
  EmbeddedImageInfo,
  KdpSpecConfig,
  PageInspection,
  TextBoxViolation,
  ValidationCheck,
  ValidationReport,
} from '../types/kdp';

export const VALIDATION_REPORT_SCHEMA_VERSION = 2;
const SIZE_TOLERANCE_IN = 0.015;

function rectPtToIn(rect: { x: number; y: number; width: number; height: number }): BoxRectIn {
  return {
    x: ptToIn(rect.x),
    y: ptToIn(rect.y),
    width: ptToIn(rect.width),
    height: ptToIn(rect.height),
  };
}

function isTextItem(item: unknown): item is TextItem {
  return typeof item === 'object' && item !== null && 'str' in item && 'transform' in item;
}

function multiplyPdfMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

export async function validatePdfDocument(
  bytes: Uint8Array,
  fileName: string,
  config: KdpSpecConfig
): Promise<ValidationReport> {
  const pdfjs = getPdfJs();

  // Check encryption & metadata using pdf-lib first
  let pdfDoc: PDFDocument;
  let isEncrypted = false;
  try {
    pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('encrypt')) {
      isEncrypted = true;
      pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    } else {
      throw err;
    }
  }

  const metadata = {
    title: pdfDoc.getTitle() ?? '',
    author: pdfDoc.getAuthor() ?? '',
    subject: pdfDoc.getSubject() ?? '',
    creator: pdfDoc.getCreator() ?? '',
    producer: pdfDoc.getProducer() ?? '',
  };

  const libPages = pdfDoc.getPages();
  const pageCount = libPages.length;

  const expected = getExpectedFullDimensionsIn(config, pageCount);
  const minInsideMarginIn = getMinInsideMarginIn(pageCount);
  const minOutsideFromTrimIn = getMinOutsideMarginFromTrimIn(config.bleed);
  // Outside safe margin measured from physical page edge:
  // If bleed is enabled on interior, outer/top/bottom edges have an extra 0.125" bleed beyond trim
  const outerMarginFromEdgeIn = config.bleed
    ? minOutsideFromTrimIn + KDP_BLEED_IN
    : minOutsideFromTrimIn;
  const topBottomMarginFromEdgeIn = config.bleed
    ? minOutsideFromTrimIn + KDP_BLEED_IN
    : minOutsideFromTrimIn;

  // Load with pdfjs-dist using a copy so underlying Uint8Array is never detached
  const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
  const jsDoc = await loadingTask.promise;

  const pages: PageInspection[] = [];
  const allFontsSet = new Set<string>();
  const embeddedImages: EmbeddedImageInfo[] = [];

  for (let i = 0; i < pageCount; i++) {
    const pageNumber = i + 1;
    const libPage = libPages[i];
    const { width: widthPt, height: heightPt } = libPage.getSize();
    const rotation = libPage.getRotation().angle;

    const trimBoxRaw = libPage.getTrimBox();
    const cropBoxRaw = libPage.getCropBox();
    const trimBoxIn = trimBoxRaw ? rectPtToIn(trimBoxRaw) : null;
    const cropBoxIn = cropBoxRaw ? rectPtToIn(cropBoxRaw) : null;

    const jsPage = await jsDoc.getPage(pageNumber);
    const viewport = jsPage.getViewport({ scale: 1 }); // 1 pt = 1 px at scale 1
    const textContent = await jsPage.getTextContent();

    // Inspect embedded raster images and compute rendered DPI via CTM
    let pageImageCount = 0;
    try {
      const opList = await jsPage.getOperatorList();
      const { OPS } = pdfjs;
      const ctmStack: number[][] = [];
      let ctm = [1, 0, 0, 1, 0, 0];

      for (let opIdx = 0; opIdx < opList.fnArray.length; opIdx++) {
        const fn = opList.fnArray[opIdx];
        const args = opList.argsArray[opIdx] as unknown[];
        if (fn === OPS.save) {
          ctmStack.push([...ctm]);
        } else if (fn === OPS.restore) {
          const prev = ctmStack.pop();
          if (prev) ctm = prev;
        } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
          ctm = multiplyPdfMatrix(ctm, args.slice(0, 6) as number[]);
        } else if (
          fn === OPS.paintImageXObject ||
          fn === OPS.paintInlineImageXObject ||
          fn === OPS.paintImageMaskXObject
        ) {
          const renderedWIn = ptToIn(Math.hypot(ctm[0], ctm[1]));
          const renderedHIn = ptToIn(Math.hypot(ctm[2], ctm[3]));
          let pixelWidth = 0;
          let pixelHeight = 0;
          let imgName = `Image_${pageNumber}_${pageImageCount + 1}`;

          if (fn === OPS.paintInlineImageXObject && args?.[0] && typeof args[0] === 'object') {
            const inlineObj = args[0] as { width?: number; height?: number };
            pixelWidth = inlineObj.width ?? 0;
            pixelHeight = inlineObj.height ?? 0;
          } else if (typeof args?.[0] === 'string') {
            imgName = args[0];
            if (typeof args[1] === 'number' && typeof args[2] === 'number') {
              pixelWidth = args[1];
              pixelHeight = args[2];
            } else if (jsPage.objs.has(imgName)) {
              const obj = jsPage.objs.get(imgName) as { width?: number; height?: number } | null;
              pixelWidth = obj?.width ?? 0;
              pixelHeight = obj?.height ?? 0;
            }
          }

          pageImageCount++;
          if (pixelWidth > 0 && pixelHeight > 0 && renderedWIn > 0.01 && renderedHIn > 0.01) {
            const dpiX = pixelWidth / renderedWIn;
            const dpiY = pixelHeight / renderedHIn;
            embeddedImages.push({
              pageNumber,
              name: imgName,
              pixelWidth,
              pixelHeight,
              renderedWidthIn: +renderedWIn.toFixed(3),
              renderedHeightIn: +renderedHIn.toFixed(3),
              effectiveDpiX: +dpiX.toFixed(1),
              effectiveDpiY: +dpiY.toFixed(1),
              minEffectiveDpi: +Math.min(dpiX, dpiY).toFixed(1),
            });
          }
        }
      }
    } catch {
      // Non-fatal if operator list fails on unusual streams
    }

    const pageFontsSet = new Set<string>();
    const styles = textContent.styles as Record<string, { fontFamily?: string }> | undefined;
    if (styles) {
      for (const key of Object.keys(styles)) {
        const fam = styles[key]?.fontFamily;
        if (fam) {
          pageFontsSet.add(fam);
          allFontsSet.add(fam);
        }
      }
    }

    const violations: TextBoxViolation[] = [];
    let nonEmptyTextCount = 0;

    // Effective page size in inches according to pdfjs viewport (accounts for rotation)
    const viewWIn = ptToIn(viewport.width);
    const viewHIn = ptToIn(viewport.height);

    for (const rawItem of textContent.items) {
      if (!isTextItem(rawItem)) continue;
      const trimmed = rawItem.str.trim();
      if (!trimmed) continue;
      nonEmptyTextCount++;

      // Transform PDF text coordinates into viewport pixel/point coordinates (origin top-left)
      const tx = pdfjs.Util.transform(viewport.transform, rawItem.transform);
      const fontHeightPt = Math.hypot(tx[2], tx[3]) || Math.abs(rawItem.height) || 10;
      const textWidthPt = Math.max(rawItem.width, 4);

      const xPt = tx[4];
      const yBaselinePt = tx[5];
      const topPt = yBaselinePt - fontHeightPt * 0.85;

      const xIn = ptToIn(xPt);
      const yIn = ptToIn(topPt);
      const wIn = ptToIn(textWidthPt);
      const hIn = ptToIn(fontHeightPt);

      if (config.mode === 'interior') {
        // Odd pages (recto / right-hand): gutter is on the LEFT edge, outer is RIGHT edge
        // Even pages (verso / left-hand): gutter is on the RIGHT edge, outer is LEFT edge
        const isOdd = pageNumber % 2 === 1;
        const leftSafe = isOdd ? minInsideMarginIn : outerMarginFromEdgeIn;
        const rightSafe = isOdd ? viewWIn - outerMarginFromEdgeIn : viewWIn - minInsideMarginIn;
        const topSafe = topBottomMarginFromEdgeIn;
        const bottomSafe = viewHIn - topBottomMarginFromEdgeIn;

        const bleedOffset = config.bleed ? KDP_BLEED_IN : 0;

        if (xIn < leftSafe - 0.005) {
          const reason = isOdd ? 'gutter' : 'outer';
          const trimLeft = isOdd ? 0 : bleedOffset;
          const required = isOdd ? minInsideMarginIn : minOutsideFromTrimIn;
          const measured = xIn - trimLeft;
          violations.push({
            pageNumber,
            text: trimmed.slice(0, 48),
            xIn,
            yIn,
            widthIn: wIn,
            heightIn: hIn,
            reason,
            measuredDistanceIn: +measured.toFixed(3),
            requiredDistanceIn: +required.toFixed(3),
            violationAmountIn: +Math.max(0, required - measured).toFixed(3),
          });
        }
        if (xIn + wIn > rightSafe + 0.005) {
          const reason = isOdd ? 'outer' : 'gutter';
          const trimRight = isOdd ? viewWIn - bleedOffset : viewWIn;
          const required = isOdd ? minOutsideFromTrimIn : minInsideMarginIn;
          const measured = trimRight - (xIn + wIn);
          violations.push({
            pageNumber,
            text: trimmed.slice(0, 48),
            xIn,
            yIn,
            widthIn: wIn,
            heightIn: hIn,
            reason,
            measuredDistanceIn: +measured.toFixed(3),
            requiredDistanceIn: +required.toFixed(3),
            violationAmountIn: +Math.max(0, required - measured).toFixed(3),
          });
        }
        if (yIn < topSafe - 0.005) {
          const measured = yIn - bleedOffset;
          const required = minOutsideFromTrimIn;
          violations.push({
            pageNumber,
            text: trimmed.slice(0, 48),
            xIn,
            yIn,
            widthIn: wIn,
            heightIn: hIn,
            reason: 'top',
            measuredDistanceIn: +measured.toFixed(3),
            requiredDistanceIn: +required.toFixed(3),
            violationAmountIn: +Math.max(0, required - measured).toFixed(3),
          });
        }
        if (yIn + hIn > bottomSafe + 0.005) {
          const trimBottom = viewHIn - bleedOffset;
          const measured = trimBottom - (yIn + hIn);
          const required = minOutsideFromTrimIn;
          violations.push({
            pageNumber,
            text: trimmed.slice(0, 48),
            xIn,
            yIn,
            widthIn: wIn,
            heightIn: hIn,
            reason: 'bottom',
            measuredDistanceIn: +measured.toFixed(3),
            requiredDistanceIn: +required.toFixed(3),
            violationAmountIn: +Math.max(0, required - measured).toFixed(3),
          });
        }
      } else {
        // Cover mode validation:
        const safeCoverEdge = KDP_BLEED_IN + 0.125;
        const backTrimRightIn = KDP_BLEED_IN + expected.trimW;
        const barcodeRightIn = backTrimRightIn - 0.25;
        const barcodeLeftIn = barcodeRightIn - 2.0;
        const barcodeBottomIn = viewHIn - KDP_BLEED_IN - 0.25;
        const barcodeTopIn = barcodeBottomIn - 1.2;

        const overlapsBarcode =
          xIn < barcodeRightIn &&
          xIn + wIn > barcodeLeftIn &&
          yIn < barcodeBottomIn &&
          yIn + hIn > barcodeTopIn;

        if (overlapsBarcode) {
          violations.push({
            pageNumber,
            text: trimmed.slice(0, 48),
            xIn,
            yIn,
            widthIn: wIn,
            heightIn: hIn,
            reason: 'barcode',
            measuredDistanceIn: 0,
            requiredDistanceIn: 0.25,
            violationAmountIn: 0.25,
          });
        } else if (xIn < safeCoverEdge || xIn + wIn > viewWIn - safeCoverEdge) {
          const measured = Math.min(xIn - KDP_BLEED_IN, viewWIn - KDP_BLEED_IN - (xIn + wIn));
          violations.push({
            pageNumber,
            text: trimmed.slice(0, 48),
            xIn,
            yIn,
            widthIn: wIn,
            heightIn: hIn,
            reason: 'outer',
            measuredDistanceIn: +measured.toFixed(3),
            requiredDistanceIn: 0.125,
            violationAmountIn: +Math.max(0, 0.125 - measured).toFixed(3),
          });
        } else if (yIn < safeCoverEdge || yIn + hIn > viewHIn - safeCoverEdge) {
          const measured = Math.min(yIn - KDP_BLEED_IN, viewHIn - KDP_BLEED_IN - (yIn + hIn));
          violations.push({
            pageNumber,
            text: trimmed.slice(0, 48),
            xIn,
            yIn,
            widthIn: wIn,
            heightIn: hIn,
            reason: yIn < safeCoverEdge ? 'top' : 'bottom',
            measuredDistanceIn: +measured.toFixed(3),
            requiredDistanceIn: 0.125,
            violationAmountIn: +Math.max(0, 0.125 - measured).toFixed(3),
          });
        }
      }
    }

    const hasSizeMismatch =
      Math.abs(viewWIn - expected.fullW) > SIZE_TOLERANCE_IN ||
      Math.abs(viewHIn - expected.fullH) > SIZE_TOLERANCE_IN;

    pages.push({
      pageNumber,
      widthPt,
      heightPt,
      widthIn: viewWIn,
      heightIn: viewHIn,
      trimBoxIn,
      cropBoxIn,
      rotation,
      textCount: nonEmptyTextCount,
      isBlank: nonEmptyTextCount === 0 && pageImageCount === 0,
      fonts: Array.from(pageFontsSet),
      hasSizeMismatch,
      expectedWidthIn: expected.fullW,
      expectedHeightIn: expected.fullH,
      violations,
    });
  }

  await loadingTask.destroy();

  // Build ValidationChecks
  const checks: ValidationCheck[] = [];

  // 1. Encryption / Security
  checks.push({
    id: 'encryption',
    category: 'structure',
    title: 'PDF Security & Encryption',
    status: isEncrypted ? 'fail' : 'pass',
    summary: isEncrypted ? 'PDF is encrypted or password-protected' : 'Unencrypted print-ready PDF',
    detail: isEncrypted
      ? 'Amazon KDP rejects password-protected or DRM-encrypted PDFs. Remove security restrictions before uploading.'
      : 'No encryption dictionary detected. Document can be processed by KDP preflight.',
    affectedPages: [],
  });

  // 2. Page count check
  const paperSpec = KDP_PAPER_SPECS[config.paperType];
  if (config.mode === 'interior') {
    if (pageCount < KDP_MIN_PAGES) {
      checks.push({
        id: 'page-count',
        category: 'structure',
        title: 'Interior Page Count Limits',
        status: 'fail',
        summary: `${pageCount} pages (KDP minimum is ${KDP_MIN_PAGES})`,
        detail: `Paperback interiors require at least ${KDP_MIN_PAGES} pages and at most ${paperSpec.maxPages} pages for ${paperSpec.label}.`,
        affectedPages: [],
        autoFixAction: 'pad-min-pages',
        autoFixLabel: `Pad to ${KDP_MIN_PAGES} Pages`,
      });
    } else if (pageCount > paperSpec.maxPages) {
      checks.push({
        id: 'page-count',
        category: 'structure',
        title: 'Interior Page Count Limits',
        status: 'fail',
        summary: `${pageCount} pages exceeds ${paperSpec.maxPages}-page limit`,
        detail: `${paperSpec.label} supports up to ${paperSpec.maxPages} pages.`,
        affectedPages: [],
      });
    } else {
      checks.push({
        id: 'page-count',
        category: 'structure',
        title: 'Interior Page Count Limits',
        status: 'pass',
        summary: `${pageCount} pages (within ${KDP_MIN_PAGES}–${paperSpec.maxPages} range)`,
        detail: `Meets page count requirements for ${paperSpec.label}.`,
        affectedPages: [],
      });
    }
  } else {
    checks.push({
      id: 'cover-page-count',
      category: 'cover',
      title: 'Cover Single-Spread Structure',
      status: pageCount === 1 ? 'pass' : 'fail',
      summary: pageCount === 1 ? '1 full-wrap cover page detected' : `${pageCount} pages found (cover must be 1 page)`,
      detail: 'KDP full-wrap covers must be exported as a single continuous spread (Back + Spine + Front).',
      affectedPages: pageCount === 1 ? [] : Array.from({ length: pageCount }, (_, idx) => idx + 1),
    });
  }

  // 3. Trim & Bleed Dimensions
  const mismatchedPages = pages.filter((p) => p.hasSizeMismatch).map((p) => p.pageNumber);
  if (mismatchedPages.length > 0) {
    const sample = pages.find((p) => p.hasSizeMismatch)!;
    checks.push({
      id: 'trim-dimensions',
      category: 'dimensions',
      title: config.mode === 'cover' ? 'Cover Wrap Dimensions & Spine' : 'Trim Size & Bleed Dimensions',
      status: 'fail',
      summary: `${mismatchedPages.length} of ${pageCount} page(s) do not match ${expected.fullW.toFixed(3)}" × ${expected.fullH.toFixed(3)}"`,
      detail: `Detected ${sample.widthIn.toFixed(3)}" × ${sample.heightIn.toFixed(3)}" on page ${sample.pageNumber}. Expected ${expected.fullW.toFixed(3)}" × ${expected.fullH.toFixed(3)}"${config.bleed || config.mode === 'cover' ? ' including KDP bleed' : ' (no bleed)'}.`,
      affectedPages: mismatchedPages,
      autoFixAction: 'resize-trim-scale',
      autoFixLabel: 'Scale to KDP Trim',
    });
  } else {
    checks.push({
      id: 'trim-dimensions',
      category: 'dimensions',
      title: config.mode === 'cover' ? 'Cover Wrap Dimensions & Spine' : 'Trim Size & Bleed Dimensions',
      status: 'pass',
      summary: `All pages match ${expected.fullW.toFixed(3)}" × ${expected.fullH.toFixed(3)}"`,
      detail:
        config.mode === 'cover'
          ? `Includes 0.125" outer bleed and ${expected.spineW.toFixed(3)}" spine width for ${config.coverPageCount} pages.`
          : `Exact match for ${expected.trimW}" × ${expected.trimH}" ${config.bleed ? 'with +0.125" bleed' : 'without bleed'}.`,
      affectedPages: [],
    });
  }

  // 4. TrimBox / CropBox consistency
  const inconsistentBoxes = pages.filter((p) => {
    if (!p.cropBoxIn) return false;
    return (
      Math.abs(p.cropBoxIn.width - p.widthIn) > SIZE_TOLERANCE_IN ||
      Math.abs(p.cropBoxIn.height - p.heightIn) > SIZE_TOLERANCE_IN
    );
  });
  checks.push({
    id: 'page-boxes',
    category: 'bleed',
    title: 'MediaBox & CropBox Alignment',
    status: inconsistentBoxes.length > 0 ? 'warn' : 'pass',
    summary:
      inconsistentBoxes.length > 0
        ? `${inconsistentBoxes.length} page(s) have CropBox differing from MediaBox`
        : 'MediaBox and CropBox match cleanly',
    detail:
      inconsistentBoxes.length > 0
        ? 'Mismatched CropBox/TrimBox boundaries can cause unexpected scaling or cropping in KDP Print Previewer.'
        : 'All page bounding boxes are normalized for consistent press ripping.',
    affectedPages: inconsistentBoxes.map((p) => p.pageNumber),
    autoFixAction: inconsistentBoxes.length > 0 ? 'normalize-boxes' : undefined,
    autoFixLabel: inconsistentBoxes.length > 0 ? 'Normalize Boxes' : undefined,
  });

  // 5. Margin & Gutter Violations
  if (config.mode === 'interior') {
    const gutterPages = pages
      .filter((p) => p.violations.some((v) => v.reason === 'gutter'))
      .map((p) => p.pageNumber);
    const outerPages = pages
      .filter((p) =>
        p.violations.some((v) => v.reason === 'outer' || v.reason === 'top' || v.reason === 'bottom')
      )
      .map((p) => p.pageNumber);

    checks.push({
      id: 'gutter-margins',
      category: 'margins',
      title: `Inside Gutter Margin (≥ ${minInsideMarginIn.toFixed(3)}")`,
      status: gutterPages.length > 0 ? 'fail' : 'pass',
      summary:
        gutterPages.length > 0
          ? `Text enters gutter safe zone on ${gutterPages.length} page(s)`
          : `All text respects ${minInsideMarginIn.toFixed(3)}" inner gutter`,
      detail:
        gutterPages.length > 0
          ? `For ${pageCount} pages, KDP requires at least ${minInsideMarginIn.toFixed(3)}" on the binding edge (left on odd pages, right on even pages).`
          : `Checked alternating recto/verso inside edges against KDP's ${pageCount}-page gutter rule.`,
      affectedPages: gutterPages,
      autoFixAction: gutterPages.length > 0 ? 'fix-gutter-shift' : undefined,
      autoFixLabel: gutterPages.length > 0 ? 'Mirror Gutter Shift' : undefined,
    });

    const marginDetailMap = new Map<string, NonNullable<ValidationCheck['marginDetails']>[number]>();
    for (const p of pages) {
      for (const v of p.violations) {
        if (v.reason === 'outer' || v.reason === 'top' || v.reason === 'bottom') {
          const key = `${p.pageNumber}:${v.reason}`;
          const existing = marginDetailMap.get(key);
          if (!existing || v.violationAmountIn > existing.violationIn) {
            marginDetailMap.set(key, {
              pageNumber: p.pageNumber,
              edge: v.reason,
              measuredIn: v.measuredDistanceIn,
              requiredIn: v.requiredDistanceIn,
              violationIn: v.violationAmountIn,
              text: v.text,
            });
          }
        }
      }
    }
    const marginDetails = Array.from(marginDetailMap.values()).sort(
      (a, b) => a.pageNumber - b.pageNumber || a.edge.localeCompare(b.edge)
    );

    checks.push({
      id: 'outer-margins',
      category: 'margins',
      title: `Outer, Top & Bottom Margins (≥ ${minOutsideFromTrimIn.toFixed(3)}" from trim)`,
      status: outerPages.length > 0 ? 'fail' : 'pass',
      summary:
        outerPages.length > 0
          ? `Text crosses outer/top/bottom safe zone on ${outerPages.length} page(s)`
          : 'All outer, header, and footer text sits inside safe zone',
      detail:
        outerPages.length > 0
          ? `Live text must stay at least ${minOutsideFromTrimIn.toFixed(3)}" inside the trimmed edge to avoid guillotine clipping.`
          : 'No live text detected within the outer trim danger zone.',
      affectedPages: outerPages,
      marginDetails: marginDetails.length > 0 ? marginDetails : undefined,
      autoFixAction: outerPages.length > 0 ? 'fix-outer-margins' : undefined,
      autoFixLabel: outerPages.length > 0 ? 'Preview & Repair Margins' : undefined,
    });
  } else {
    const barcodePages = pages
      .filter((p) => p.violations.some((v) => v.reason === 'barcode'))
      .map((p) => p.pageNumber);
    const coverEdgePages = pages
      .filter((p) => p.violations.some((v) => v.reason !== 'barcode'))
      .map((p) => p.pageNumber);

    checks.push({
      id: 'cover-barcode-zone',
      category: 'cover',
      title: 'ISBN Barcode Safe Zone (2.0" × 1.2")',
      status: barcodePages.length > 0 ? 'warn' : 'pass',
      summary:
        barcodePages.length > 0
          ? 'Text overlaps reserved ISBN barcode area on back cover'
          : 'ISBN barcode placement area is clear of text',
      detail:
        'Amazon KDP places a 2.0" × 1.2" barcode 0.25" from the bottom trim and 0.25" left of the spine fold on the back cover.',
      affectedPages: barcodePages,
    });

    checks.push({
      id: 'cover-safe-margins',
      category: 'margins',
      title: 'Cover Safe Text Inset (0.25" from full edge)',
      status: coverEdgePages.length > 0 ? 'fail' : 'pass',
      summary:
        coverEdgePages.length > 0
          ? 'Cover text extends into trim/bleed danger zone'
          : 'Cover text stays within safe boundaries',
      detail: 'Keep titles, logos, and blurbs at least 0.125" inside the trim line (0.25" from outer bleed edge).',
      affectedPages: coverEdgePages,
    });
  }

  // 6. Rotation / Orientation check
  const rotatedPages = pages.filter((p) => p.rotation !== 0).map((p) => p.pageNumber);
  checks.push({
    id: 'page-rotation',
    category: 'structure',
    title: 'Page Orientation & Rotation Flags',
    status: rotatedPages.length > 0 ? 'warn' : 'pass',
    summary:
      rotatedPages.length > 0
        ? `${rotatedPages.length} page(s) use PDF rotation metadata`
        : 'All pages upright (0° rotation)',
    detail:
      rotatedPages.length > 0
        ? 'Some print RIPs handle rotated MediaBox metadata inconsistently. Scaling to KDP Trim bakes orientation cleanly.'
        : 'No non-zero /Rotate flags found.',
    affectedPages: rotatedPages,
  });

  // 7. Fonts, Embedded Images & Blank Pages info
  const allFonts = Array.from(allFontsSet);
  const allImagesMeet300Dpi =
    embeddedImages.length > 0 && embeddedImages.every((img) => img.minEffectiveDpi >= 299.5);

  checks.push({
    id: 'fonts-summary',
    category: 'fonts',
    title: 'Typography & Font Resources',
    status: allFonts.length > 0 || allImagesMeet300Dpi ? 'pass' : 'warn',
    summary:
      allFonts.length > 0
        ? `${allFonts.length} font face(s) detected in text streams`
        : allImagesMeet300Dpi
          ? 'Print-ready artwork PDF (0 unembedded fonts; artwork ≥ 300 DPI)'
          : 'No vector text fonts detected (outlined or image-only PDF)',
    detail:
      allFonts.length > 0
        ? `Detected font resources: ${allFonts.slice(0, 6).join(', ')}${allFonts.length > 6 ? ` (+${allFonts.length - 6} more)` : ''}. Verify all custom fonts are embedded in your export tool.`
        : allImagesMeet300Dpi
          ? 'No unembedded font risks detected; all typography is flattened inside ≥ 300 DPI print artwork.'
          : 'If your book contains rasterized pages, ensure artwork is exported at 300 DPI or higher.',
    affectedPages: [],
  });

  if (embeddedImages.length > 0) {
    const lowDpiImages = embeddedImages.filter((img) => img.minEffectiveDpi < 299.5);
    const criticalLowDpi = embeddedImages.filter((img) => img.minEffectiveDpi < 150);
    const sampleImg = embeddedImages[0];
    const minDpiFound = Math.min(...embeddedImages.map((img) => img.minEffectiveDpi));

    checks.push({
      id: 'embedded-images',
      category: 'structure',
      title: 'Embedded Image Resolution (≥ 300 DPI)',
      status: criticalLowDpi.length > 0 ? 'fail' : lowDpiImages.length > 0 ? 'warn' : 'pass',
      summary:
        lowDpiImages.length > 0
          ? `${lowDpiImages.length} of ${embeddedImages.length} image(s) render below 300 DPI (min ${minDpiFound.toFixed(1)} DPI)`
          : `${embeddedImages.length} embedded image(s) verified at ≥ 300 DPI (${sampleImg.pixelWidth} × ${sampleImg.pixelHeight} px)`,
      detail:
        lowDpiImages.length > 0
          ? `Amazon KDP requires 300 DPI for print raster graphics. Lowest detected effective DPI: ${minDpiFound.toFixed(1)} DPI.`
          : `Sample image ${sampleImg.pixelWidth} × ${sampleImg.pixelHeight} px placed at ${sampleImg.renderedWidthIn.toFixed(3)}" × ${sampleImg.renderedHeightIn.toFixed(3)}" (${sampleImg.minEffectiveDpi.toFixed(1)} DPI).`,
      affectedPages: Array.from(new Set(lowDpiImages.map((img) => img.pageNumber))),
    });
  }

  const blankPages = pages.filter((p) => p.isBlank).map((p) => p.pageNumber);
  checks.push({
    id: 'blank-pages',
    category: 'structure',
    title: 'Blank Page Inventory',
    status: 'pass',
    summary:
      blankPages.length > 0
        ? `${blankPages.length} blank page(s) detected (pages ${blankPages.slice(0, 6).join(', ')}${blankPages.length > 6 ? '…' : ''})`
        : 'No completely blank pages detected',
    detail:
      'Blank pages are permitted by KDP (for verso/recto chapter breaks), provided they do not contain unintended stray characters or headers.',
    affectedPages: blankPages,
  });

  const passCount = checks.filter((c) => c.status === 'pass').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const failCount = checks.filter((c) => c.status === 'fail').length;

  return {
    reportSchemaVersion: VALIDATION_REPORT_SCHEMA_VERSION,
    fileName,
    fileSizeBytes: bytes.byteLength,
    isEncrypted,
    metadata,
    pageCount,
    expectedTrimWidthIn: expected.trimW,
    expectedTrimHeightIn: expected.trimH,
    expectedFullWidthIn: expected.fullW,
    expectedFullHeightIn: expected.fullH,
    spineWidthIn: expected.spineW,
    minInsideMarginIn,
    minOutsideMarginIn: minOutsideFromTrimIn,
    checks,
    pages,
    allFonts,
    embeddedImages,
    passCount,
    warnCount,
    failCount,
    analyzedAt: new Date().toISOString(),
  };
}
