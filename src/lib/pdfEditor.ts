import {
  PDFArray,
  PDFContentStream,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRef,
  PDFStream,
  StandardFonts,
  concatTransformationMatrix,
  degrees,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from 'pdf-lib';
import type { PDFPage } from 'pdf-lib';
import {
  KDP_BLEED_IN,
  KDP_MIN_PAGES,
  getExpectedFullDimensionsIn,
  getMinInsideMarginIn,
  inToPt,
} from './kdpRules';
import type {
  HeaderFooterOptions,
  KdpSpecConfig,
  PdfMetadataInfo,
  ValidationReport,
} from '../types/kdp';

export interface EditResult {
  bytes: Uint8Array;
  summary: string;
}

type AffineMatrix = [number, number, number, number, number, number];

interface PageInspectionForTransform {
  pageNumber: number;
  mediaBox: { x: number; y: number; width: number; height: number };
  visibleBox: { x: number; y: number; width: number; height: number };
  rotation: 0 | 90 | 180 | 270;
  contentsKind: 'empty' | 'single-stream' | 'stream-array';
  streamRefs: PDFRef[];
}

function inspectPageForTransform(
  doc: PDFDocument,
  page: PDFPage,
  pageNumber: number
): PageInspectionForTransform {
  const mediaBox = page.getMediaBox();
  if (
    !mediaBox ||
    !Number.isFinite(mediaBox.width) ||
    !Number.isFinite(mediaBox.height) ||
    mediaBox.width <= 0 ||
    mediaBox.height <= 0
  ) {
    throw new Error(`Cannot repair Page ${pageNumber}: missing or invalid MediaBox dimensions.`);
  }

  const cropBox = page.getCropBox();
  const visibleBox =
    cropBox &&
    Number.isFinite(cropBox.width) &&
    Number.isFinite(cropBox.height) &&
    cropBox.width > 0 &&
    cropBox.height > 0
      ? cropBox
      : mediaBox;

  const rawRot = page.getRotation().angle;
  const normalizedRot = ((rawRot % 360) + 360) % 360;
  if (
    normalizedRot !== 0 &&
    normalizedRot !== 90 &&
    normalizedRot !== 180 &&
    normalizedRot !== 270
  ) {
    throw new Error(`Cannot repair Page ${pageNumber}: unsupported rotation angle (${rawRot}°).`);
  }

  const rawContents = page.node.get(PDFName.of('Contents'));
  const resolvedContents: unknown = page.node.Contents();

  if (rawContents === undefined || resolvedContents === undefined || resolvedContents === PDFNull) {
    return {
      pageNumber,
      mediaBox,
      visibleBox,
      rotation: normalizedRot,
      contentsKind: 'empty',
      streamRefs: [],
    };
  }

  if (resolvedContents instanceof PDFStream) {
    const streamRef =
      rawContents instanceof PDFRef ? rawContents : doc.context.register(resolvedContents);
    return {
      pageNumber,
      mediaBox,
      visibleBox,
      rotation: normalizedRot,
      contentsKind: 'single-stream',
      streamRefs: [streamRef],
    };
  }

  if (resolvedContents instanceof PDFArray) {
    const streamRefs: PDFRef[] = [];
    for (let k = 0; k < resolvedContents.size(); k++) {
      const entry = resolvedContents.get(k);
      const resolved: unknown = resolvedContents.lookup(k);
      if (resolved === undefined || resolved === PDFNull) {
        continue;
      }
      if (resolved instanceof PDFStream) {
        streamRefs.push(entry instanceof PDFRef ? entry : doc.context.register(resolved));
      } else {
        const typeName =
          typeof resolved === 'object' && resolved !== null
            ? resolved.constructor?.name ?? 'Object'
            : typeof resolved;
        throw new Error(
          `Cannot repair Page ${pageNumber}: /Contents entry #${k + 1} is not a valid stream (${typeName}).`
        );
      }
    }
    return {
      pageNumber,
      mediaBox,
      visibleBox,
      rotation: normalizedRot,
      contentsKind: streamRefs.length === 0 ? 'empty' : 'stream-array',
      streamRefs,
    };
  }

  const typeName =
    typeof resolvedContents === 'object' && resolvedContents !== null
      ? resolvedContents.constructor?.name ?? 'Object'
      : typeof resolvedContents;
  throw new Error(
    `Cannot repair Page ${pageNumber}: unexpected /Contents entry type (${typeName}).`
  );
}

function isIdentityMatrix(m: AffineMatrix): boolean {
  return (
    Math.abs(m[0] - 1) < 1e-6 &&
    Math.abs(m[1]) < 1e-6 &&
    Math.abs(m[2]) < 1e-6 &&
    Math.abs(m[3] - 1) < 1e-6 &&
    Math.abs(m[4]) < 1e-6 &&
    Math.abs(m[5]) < 1e-6
  );
}

function transformPoint(m: AffineMatrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function transformCoordPairsArray(doc: PDFDocument, arr: PDFArray, m: AffineMatrix): PDFArray {
  const next = PDFArray.withContext(doc.context);
  for (let i = 0; i + 1 < arr.size(); i += 2) {
    const xObj = arr.lookup(i);
    const yObj = arr.lookup(i + 1);
    const x = xObj instanceof PDFNumber ? xObj.asNumber() : 0;
    const y = yObj instanceof PDFNumber ? yObj.asNumber() : 0;
    const [nx, ny] = transformPoint(m, x, y);
    next.push(PDFNumber.of(nx));
    next.push(PDFNumber.of(ny));
  }
  return next;
}

function transformAnnotationsInPlace(doc: PDFDocument, page: PDFPage, m: AffineMatrix): void {
  const annots = page.node.Annots();
  if (!annots) return;

  for (let idx = 0; idx < annots.size(); idx++) {
    const annot = annots.lookup(idx);
    if (!(annot instanceof PDFDict)) continue;

    const rect = annot.lookup(PDFName.of('Rect'));
    if (rect instanceof PDFArray && rect.size() >= 4) {
      const x1 = rect.lookup(0) instanceof PDFNumber ? (rect.lookup(0) as PDFNumber).asNumber() : 0;
      const y1 = rect.lookup(1) instanceof PDFNumber ? (rect.lookup(1) as PDFNumber).asNumber() : 0;
      const x2 = rect.lookup(2) instanceof PDFNumber ? (rect.lookup(2) as PDFNumber).asNumber() : 0;
      const y2 = rect.lookup(3) instanceof PDFNumber ? (rect.lookup(3) as PDFNumber).asNumber() : 0;

      const corners = [
        transformPoint(m, x1, y1),
        transformPoint(m, x1, y2),
        transformPoint(m, x2, y1),
        transformPoint(m, x2, y2),
      ];
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      annot.set(
        PDFName.of('Rect'),
        doc.context.obj([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])
      );
    }

    for (const key of ['QuadPoints', 'Vertices', 'CL', 'L']) {
      const list = annot.lookup(PDFName.of(key));
      if (list instanceof PDFArray && list.size() >= 2) {
        annot.set(PDFName.of(key), transformCoordPairsArray(doc, list, m));
      }
    }

    const inkLists = annot.lookup(PDFName.of('InkList'));
    if (inkLists instanceof PDFArray) {
      const nextInk = PDFArray.withContext(doc.context);
      for (let j = 0; j < inkLists.size(); j++) {
        const sub = inkLists.lookup(j);
        if (sub instanceof PDFArray) {
          nextInk.push(transformCoordPairsArray(doc, sub, m));
        }
      }
      annot.set(PDFName.of('InkList'), nextInk);
    }
  }
}

function applyMatrixToPageInPlace(
  doc: PDFDocument,
  page: PDFPage,
  inspection: PageInspectionForTransform,
  matrix: AffineMatrix
): void {
  if (isIdentityMatrix(matrix)) return;

  if (inspection.contentsKind !== 'empty') {
    const startStream = PDFContentStream.of(doc.context.obj({}), [
      pushGraphicsState(),
      concatTransformationMatrix(
        matrix[0],
        matrix[1],
        matrix[2],
        matrix[3],
        matrix[4],
        matrix[5]
      ),
    ]);
    const endStream = PDFContentStream.of(doc.context.obj({}), [popGraphicsState()]);
    const startRef = doc.context.register(startStream);
    const endRef = doc.context.register(endStream);

    const newContents = PDFArray.withContext(doc.context);
    newContents.push(startRef);
    for (const ref of inspection.streamRefs) {
      newContents.push(ref);
    }
    newContents.push(endRef);
    page.node.set(PDFName.of('Contents'), newContents);
  }

  transformAnnotationsInPlace(doc, page, matrix);
}

function computeResizeMatrix(
  visibleBox: { x: number; y: number; width: number; height: number },
  rot: 0 | 90 | 180 | 270,
  targetW: number,
  targetH: number,
  fitMode: 'scale' | 'center'
): AffineMatrix {
  const { x: visX, y: visY, width: visW, height: visH } = visibleBox;
  const effW = rot === 90 || rot === 270 ? visH : visW;
  const effH = rot === 90 || rot === 270 ? visW : visH;
  const scale = fitMode === 'scale' ? Math.min(targetW / effW, targetH / effH) : 1.0;
  const destX = (targetW - effW * scale) / 2;
  const destY = (targetH - effH * scale) / 2;

  if (rot === 90) {
    return [
      0,
      -scale,
      scale,
      0,
      destX - scale * visY,
      destY + scale * (visX + visW),
    ];
  }
  if (rot === 180) {
    return [
      -scale,
      0,
      0,
      -scale,
      destX + scale * (visX + visW),
      destY + scale * (visY + visH),
    ];
  }
  if (rot === 270) {
    return [
      0,
      scale,
      -scale,
      0,
      destX + scale * (visY + visH),
      destY - scale * visX,
    ];
  }
  return [scale, 0, 0, scale, destX - scale * visX, destY - scale * visY];
}

/**
 * Resizes all pages in-place to the exact KDP Trim + Bleed dimensions without embedPage.
 * Preserves all existing fonts, images, vector graphics, annotations, and blank/missing-Contents pages.
 */
export async function resizePagesToKdpTrim(
  bytes: Uint8Array,
  config: KdpSpecConfig,
  fitMode: 'scale' | 'center'
): Promise<EditResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const pageCount = pages.length;

  // Validate all pages upfront so failures abort cleanly with exact page number and reason
  const inspections = pages.map((page, i) => inspectPageForTransform(doc, page, i + 1));

  const expected = getExpectedFullDimensionsIn(config, pageCount);
  const targetW = inToPt(expected.fullW);
  const targetH = inToPt(expected.fullH);

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const info = inspections[i];
    const matrix = computeResizeMatrix(
      info.visibleBox,
      info.rotation,
      targetW,
      targetH,
      fitMode
    );

    applyMatrixToPageInPlace(doc, page, info, matrix);

    if (info.rotation !== 0) {
      page.setRotation(degrees(0));
    }
    page.setMediaBox(0, 0, targetW, targetH);
    page.setCropBox(0, 0, targetW, targetH);
    page.node.delete(PDFName.of('BleedBox'));
    page.node.delete(PDFName.of('ArtBox'));

    if (config.bleed || config.mode === 'cover') {
      const bleedPt = inToPt(KDP_BLEED_IN);
      if (config.mode === 'cover') {
        page.setTrimBox(bleedPt, bleedPt, targetW - bleedPt * 2, targetH - bleedPt * 2);
      } else {
        page.setTrimBox(0, bleedPt, targetW - bleedPt, targetH - bleedPt * 2);
      }
    } else {
      page.setTrimBox(0, 0, targetW, targetH);
    }
  }

  const outBytes = await doc.save();
  return {
    bytes: outBytes,
    summary: `${fitMode === 'scale' ? 'Scaled' : 'Centered'} ${pageCount} page(s) to ${expected.fullW.toFixed(3)}" × ${expected.fullH.toFixed(3)}"`,
  };
}

/**
 * Shifts page content horizontally away from the binding gutter in-place:
 * Odd pages (recto) shift RIGHT (+x), Even pages (verso) shift LEFT (-x).
 */
export async function shiftPagesForGutter(
  bytes: Uint8Array,
  gutterShiftIn: number,
  verticalShiftIn = 0
): Promise<EditResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const inspections = pages.map((page, i) => inspectPageForTransform(doc, page, i + 1));

  const shiftPt = inToPt(gutterShiftIn);
  const vShiftPt = inToPt(verticalShiftIn);

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const info = inspections[i];
    const isOdd = (i + 1) % 2 === 1;
    const visualDx = isOdd ? shiftPt : -shiftPt;
    const visualDy = vShiftPt;

    let rawDx = visualDx;
    let rawDy = visualDy;
    if (info.rotation === 90) {
      rawDx = -visualDy;
      rawDy = visualDx;
    } else if (info.rotation === 180) {
      rawDx = -visualDx;
      rawDy = -visualDy;
    } else if (info.rotation === 270) {
      rawDx = visualDy;
      rawDy = -visualDx;
    }

    applyMatrixToPageInPlace(doc, page, info, [1, 0, 0, 1, rawDx, rawDy]);
  }

  const outBytes = await doc.save();
  return {
    bytes: outBytes,
    summary: `Applied ${gutterShiftIn >= 0 ? '+' : ''}${gutterShiftIn.toFixed(3)}" mirrored gutter shift across ${pages.length} page(s)`,
  };
}

export interface MarginRepairPagePlan {
  pageNumber: number;
  edges: Array<'outer' | 'top' | 'bottom'>;
  dxIn: number;
  dyIn: number;
  minMeasuredBeforeIn: number;
  requiredIn: number;
  maxViolationBeforeIn: number;
}

export interface MarginRepairResult extends EditResult {
  repairedPages: MarginRepairPagePlan[];
  untouchedCount: number;
}

/**
 * Safely shifts content inward (pure translation, zero scaling/cropping/deletion) ONLY on pages
 * with outer, top, or bottom margin violations. Passing pages are left completely untouched.
 */
export async function repairOuterTopBottomMargins(
  bytes: Uint8Array,
  report: ValidationReport
): Promise<MarginRepairResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const SAFETY_CLEARANCE_IN = 0.025;

  const plans: Array<{
    pageIndex: number;
    info: PageInspectionForTransform;
    plan: MarginRepairPagePlan;
    rawDxPt: number;
    rawDyPt: number;
  }> = [];

  for (let i = 0; i < pages.length; i++) {
    const pageInspection = report.pages[i];
    if (!pageInspection) continue;

    const edgeViolations = pageInspection.violations.filter(
      (v) => v.reason === 'outer' || v.reason === 'top' || v.reason === 'bottom'
    );
    if (edgeViolations.length === 0) {
      // Do not modify pages that already pass validation
      continue;
    }

    const pageNumber = pageInspection.pageNumber;
    const info = inspectPageForTransform(doc, pages[i], pageNumber);

    const outerViolations = edgeViolations.filter((v) => v.reason === 'outer');
    const topViolations = edgeViolations.filter((v) => v.reason === 'top');
    const bottomViolations = edgeViolations.filter((v) => v.reason === 'bottom');

    if (topViolations.length > 0 && bottomViolations.length > 0) {
      throw new Error(
        `Cannot safely shift Page ${pageNumber} inward: text violates both top and bottom margins simultaneously.`
      );
    }
    if (
      outerViolations.length > 0 &&
      pageInspection.violations.some((v) => v.reason === 'gutter')
    ) {
      throw new Error(
        `Cannot safely shift Page ${pageNumber} inward: text violates both outer and gutter margins simultaneously.`
      );
    }

    let visualDxIn = 0;
    let visualDyIn = 0;
    const isOdd = pageNumber % 2 === 1;

    if (outerViolations.length > 0) {
      const maxOuter = Math.max(...outerViolations.map((v) => v.violationAmountIn));
      const shift = +(maxOuter + SAFETY_CLEARANCE_IN).toFixed(4);
      // Odd page outer edge is right -> shift left (-x); Even page outer edge is left -> shift right (+x)
      visualDxIn = isOdd ? -shift : shift;
    }

    if (topViolations.length > 0) {
      const maxTop = Math.max(...topViolations.map((v) => v.violationAmountIn));
      // PDF Y axis points up -> shift downward (-y)
      visualDyIn = -+(maxTop + SAFETY_CLEARANCE_IN).toFixed(4);
    } else if (bottomViolations.length > 0) {
      const maxBottom = Math.max(...bottomViolations.map((v) => v.violationAmountIn));
      // PDF Y axis points up -> shift upward (+y)
      visualDyIn = +(maxBottom + SAFETY_CLEARANCE_IN).toFixed(4);
    }

    const visualDxPt = inToPt(visualDxIn);
    const visualDyPt = inToPt(visualDyIn);
    let rawDxPt = visualDxPt;
    let rawDyPt = visualDyPt;
    if (info.rotation === 90) {
      rawDxPt = -visualDyPt;
      rawDyPt = visualDxPt;
    } else if (info.rotation === 180) {
      rawDxPt = -visualDxPt;
      rawDyPt = -visualDyPt;
    } else if (info.rotation === 270) {
      rawDxPt = visualDyPt;
      rawDyPt = -visualDxPt;
    }

    const edges = Array.from(
      new Set(edgeViolations.map((v) => v.reason as 'outer' | 'top' | 'bottom'))
    );
    const minMeasuredBeforeIn = Math.min(...edgeViolations.map((v) => v.measuredDistanceIn));
    const maxViolationBeforeIn = Math.max(...edgeViolations.map((v) => v.violationAmountIn));
    const requiredIn = edgeViolations[0].requiredDistanceIn;

    plans.push({
      pageIndex: i,
      info,
      rawDxPt,
      rawDyPt,
      plan: {
        pageNumber,
        edges,
        dxIn: +visualDxIn.toFixed(3),
        dyIn: +visualDyIn.toFixed(3),
        minMeasuredBeforeIn: +minMeasuredBeforeIn.toFixed(3),
        requiredIn: +requiredIn.toFixed(3),
        maxViolationBeforeIn: +maxViolationBeforeIn.toFixed(3),
      },
    });
  }

  if (plans.length === 0) {
    return {
      bytes,
      summary: 'All pages already pass outer, top, and bottom margins.',
      repairedPages: [],
      untouchedCount: pages.length,
    };
  }

  for (const item of plans) {
    applyMatrixToPageInPlace(doc, pages[item.pageIndex], item.info, [
      1,
      0,
      0,
      1,
      item.rawDxPt,
      item.rawDyPt,
    ]);
  }

  const outBytes = await doc.save();
  const pageList = plans.map((p) => p.plan.pageNumber).join(', ');
  return {
    bytes: outBytes,
    summary: `Shifted content inward on ${plans.length} violating page(s) (p. ${pageList}); left ${pages.length - plans.length} passing page(s) untouched`,
    repairedPages: plans.map((p) => p.plan),
    untouchedCount: pages.length - plans.length,
  };
}

export async function rotatePdfPage(
  bytes: Uint8Array,
  pageIndex: number,
  deltaDegrees: 90 | -90 | 180
): Promise<EditResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const page = doc.getPage(pageIndex);
  const current = page.getRotation().angle;
  const next = (((current + deltaDegrees) % 360) + 360) % 360;
  page.setRotation(degrees(next));
  const outBytes = await doc.save();
  return {
    bytes: outBytes,
    summary: `Rotated page ${pageIndex + 1} to ${next}°`,
  };
}

export async function movePdfPage(
  bytes: Uint8Array,
  fromIndex: number,
  toIndex: number
): Promise<EditResult> {
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const count = srcDoc.getPageCount();
  if (fromIndex < 0 || fromIndex >= count || toIndex < 0 || toIndex >= count || fromIndex === toIndex) {
    return { bytes, summary: 'No page order change' };
  }

  const order = Array.from({ length: count }, (_, i) => i);
  const [moved] = order.splice(fromIndex, 1);
  order.splice(toIndex, 0, moved);

  const outDoc = await PDFDocument.create();
  copyMetadata(srcDoc, outDoc);
  const copied = await outDoc.copyPages(srcDoc, order);
  for (const p of copied) outDoc.addPage(p);

  const outBytes = await outDoc.save();
  return {
    bytes: outBytes,
    summary: `Moved page ${fromIndex + 1} to position ${toIndex + 1}`,
  };
}

export async function deletePdfPage(bytes: Uint8Array, pageIndex: number): Promise<EditResult> {
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  if (srcDoc.getPageCount() <= 1) {
    throw new Error('Cannot delete the only remaining page in the PDF.');
  }
  srcDoc.removePage(pageIndex);
  const outBytes = await srcDoc.save();
  return {
    bytes: outBytes,
    summary: `Removed page ${pageIndex + 1}`,
  };
}

export async function insertBlankPdfPage(
  bytes: Uint8Array,
  insertIndex: number,
  config: KdpSpecConfig
): Promise<EditResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const expected = getExpectedFullDimensionsIn(config, doc.getPageCount() + 1);
  const w = inToPt(expected.fullW);
  const h = inToPt(expected.fullH);
  doc.insertPage(insertIndex, [w, h]);
  const outBytes = await doc.save();
  return {
    bytes: outBytes,
    summary: `Inserted blank ${expected.fullW.toFixed(2)}" × ${expected.fullH.toFixed(2)}" page at position ${insertIndex + 1}`,
  };
}

export async function padToMinimumPages(
  bytes: Uint8Array,
  config: KdpSpecConfig,
  minPages = KDP_MIN_PAGES
): Promise<EditResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const current = doc.getPageCount();
  if (current >= minPages) {
    return { bytes, summary: `Already at ${current} pages` };
  }
  const expected = getExpectedFullDimensionsIn(config, minPages);
  const w = inToPt(expected.fullW);
  const h = inToPt(expected.fullH);
  const toAdd = minPages - current;
  for (let i = 0; i < toAdd; i++) {
    doc.addPage([w, h]);
  }
  const outBytes = await doc.save();
  return {
    bytes: outBytes,
    summary: `Added ${toAdd} blank page(s) to reach ${minPages}-page KDP minimum`,
  };
}

export async function normalizePdfBoxes(bytes: Uint8Array): Promise<EditResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  for (const p of pages) {
    const { width, height } = p.getSize();
    p.setMediaBox(0, 0, width, height);
    p.setCropBox(0, 0, width, height);
    p.setTrimBox(0, 0, width, height);
  }
  const outBytes = await doc.save();
  return {
    bytes: outBytes,
    summary: `Normalized MediaBox, CropBox, and TrimBox across ${pages.length} page(s)`,
  };
}

export async function applyHeaderAndPageNumbers(
  bytes: Uint8Array,
  options: HeaderFooterOptions
): Promise<EditResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const fontKey =
    options.fontFamily === 'times'
      ? StandardFonts.TimesRoman
      : options.fontFamily === 'courier'
        ? StandardFonts.Courier
        : StandardFonts.Helvetica;
  const font = await doc.embedFont(fontKey);

  const pages = doc.getPages();
  const marginPt = inToPt(options.marginFromEdgeIn);
  const fontSize = Math.max(7, Math.min(18, options.fontSize));

  for (let i = 0; i < pages.length; i++) {
    const pageNumber = i + 1;
    const page = pages[i];
    const { width, height } = page.getSize();
    const isOdd = pageNumber % 2 === 1;

    if (options.headerText.trim() && pageNumber >= options.headerStartPage) {
      const header = options.headerText.trim();
      const textW = font.widthOfTextAtSize(header, fontSize);
      const x = Math.max(marginPt, (width - textW) / 2);
      const y = height - marginPt;
      page.drawText(header, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0.18, 0.2, 0.24),
      });
    }

    if (options.addPageNumbers && pageNumber >= options.pageNumberStartPage) {
      const label = String(pageNumber);
      const textW = font.widthOfTextAtSize(label, fontSize);
      let x = (width - textW) / 2;
      if (options.pageNumberPosition === 'bottom-outer' || options.pageNumberPosition === 'top-outer') {
        x = isOdd ? width - marginPt - textW : marginPt;
      }
      const y =
        options.pageNumberPosition === 'top-outer'
          ? height - marginPt
          : marginPt - fontSize * 0.25;
      page.drawText(label, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0.12, 0.14, 0.18),
      });
    }
  }

  const outBytes = await doc.save();
  return {
    bytes: outBytes,
    summary: `Applied typography stamps to ${pages.length} page(s)`,
  };
}

export async function updatePdfMetadata(
  bytes: Uint8Array,
  meta: PdfMetadataInfo
): Promise<EditResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.setTitle(meta.title);
  doc.setAuthor(meta.author);
  doc.setSubject(meta.subject);
  doc.setCreator(meta.creator || 'KDP PDF Studio');
  const outBytes = await doc.save();
  return {
    bytes: outBytes,
    summary: 'Updated PDF metadata dictionary',
  };
}

function copyMetadata(src: PDFDocument, dest: PDFDocument) {
  const title = src.getTitle();
  const author = src.getAuthor();
  const subject = src.getSubject();
  const creator = src.getCreator();
  if (title) dest.setTitle(title);
  if (author) dest.setAuthor(author);
  if (subject) dest.setSubject(subject);
  if (creator) dest.setCreator(creator);
}

/**
 * Generates real multi-page sample PDFs in memory so users can test validation,
 * margin overlays, gutter shifting, page organization, and cover wrap sizing immediately.
 */
export async function generateSamplePdf(
  kind: 'interior-issues' | 'interior-clean' | 'cover-wrap',
  config?: KdpSpecConfig
): Promise<{ bytes: Uint8Array; fileName: string; recommendedConfig: Partial<KdpSpecConfig> }> {
  const doc = await PDFDocument.create();
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);

  if (kind === 'cover-wrap') {
    const pages = config?.coverPageCount ?? 240;
    const paper = config?.paperType ?? 'cream';
    const trimId = config?.trimId ?? '6x9';
    const effectiveConfig: KdpSpecConfig = {
      mode: 'cover',
      trimId,
      customWidthIn: config?.customWidthIn ?? 6,
      customHeightIn: config?.customHeightIn ?? 9,
      bleed: true,
      paperType: paper,
      coverPageCount: pages,
      unit: config?.unit ?? 'in',
    };
    const expected = getExpectedFullDimensionsIn(effectiveConfig);
    const fullW = inToPt(expected.fullW);
    const fullH = inToPt(expected.fullH);
    const bleedPt = inToPt(KDP_BLEED_IN);
    const trimWPt = inToPt(expected.trimW);
    const spinePt = inToPt(expected.spineW);

    const page = doc.addPage([fullW, fullH]);
    // Deep slate full-bleed cover background
    page.drawRectangle({ x: 0, y: 0, width: fullW, height: fullH, color: rgb(0.09, 0.13, 0.21) });
    // Spine accent strip
    const spineX = bleedPt + trimWPt;
    page.drawRectangle({ x: spineX, y: 0, width: spinePt, height: fullH, color: rgb(0.14, 0.22, 0.36) });
    // Front cover title
    const frontX = spineX + spinePt;
    page.drawText('THE CARTOGRAPHER’S', {
      x: frontX + inToPt(0.75),
      y: fullH - inToPt(2.3),
      size: 24,
      font: serifBold,
      color: rgb(0.96, 0.96, 0.94),
    });
    page.drawText('NOTEBOOK', {
      x: frontX + inToPt(0.75),
      y: fullH - inToPt(2.8),
      size: 24,
      font: serifBold,
      color: rgb(0.96, 0.96, 0.94),
    });
    page.drawText('Precision Field Notes & Essays', {
      x: frontX + inToPt(0.75),
      y: fullH - inToPt(3.35),
      size: 12,
      font: sans,
      color: rgb(0.72, 0.8, 0.92),
    });
    page.drawText('ELEANOR VANCE', {
      x: frontX + inToPt(0.75),
      y: inToPt(1.1),
      size: 13,
      font: sans,
      color: rgb(0.92, 0.94, 0.97),
    });
    // Back cover blurb
    page.drawText('ABOUT THIS EDITION', {
      x: bleedPt + inToPt(0.65),
      y: fullH - inToPt(1.5),
      size: 11,
      font: sans,
      color: rgb(0.72, 0.8, 0.92),
    });
    page.drawText('A complete field compendium prepared for print-on-demand production.', {
      x: bleedPt + inToPt(0.65),
      y: fullH - inToPt(1.9),
      size: 10.5,
      font: serif,
      color: rgb(0.9, 0.92, 0.95),
    });
    // White barcode box placeholder on back cover
    page.drawRectangle({
      x: bleedPt + trimWPt - inToPt(2.25),
      y: bleedPt + inToPt(0.25),
      width: inToPt(2.0),
      height: inToPt(1.2),
      color: rgb(0.98, 0.98, 0.98),
    });

    doc.setTitle(`KDP Cover Wrap — ${trimId} (${pages}p, ${paper})`);
    doc.setAuthor('Eleanor Vance');
    doc.setCreator('KDP PDF Studio');

    return {
      bytes: await doc.save(),
      fileName: `kdp-cover-${trimId}-${pages}p.pdf`,
      recommendedConfig: {
        mode: 'cover',
        trimId,
        customWidthIn: effectiveConfig.customWidthIn,
        customHeightIn: effectiveConfig.customHeightIn,
        bleed: config?.bleed ?? false,
        paperType: paper,
        coverPageCount: pages,
      },
    };
  }

  if (kind === 'interior-clean') {
    const pageCount = 24;
    const w = inToPt(6);
    const h = inToPt(9);
    const minGutter = getMinInsideMarginIn(pageCount); // 0.375"

    doc.setTitle('Field Notes on Modern Typography');
    doc.setAuthor('Eleanor Vance');
    doc.setCreator('KDP PDF Studio');

    for (let i = 0; i < pageCount; i++) {
      const pageNum = i + 1;
      const page = doc.addPage([w, h]);
      const isOdd = pageNum % 2 === 1;
      const leftMargin = inToPt(isOdd ? minGutter + 0.35 : 0.65);

      if (pageNum === 1) {
        page.drawText('Field Notes on Modern Typography', {
          x: leftMargin,
          y: h - inToPt(2.4),
          size: 22,
          font: serifBold,
          color: rgb(0.08, 0.1, 0.14),
        });
        page.drawText('Print-Ready 6" × 9" Edition', {
          x: leftMargin,
          y: h - inToPt(2.85),
          size: 12,
          font: sans,
          color: rgb(0.35, 0.4, 0.48),
        });
      } else {
        page.drawText(`Chapter ${Math.ceil(pageNum / 4)} — Section ${pageNum}`, {
          x: leftMargin,
          y: h - inToPt(1.0),
          size: 13,
          font: serifBold,
          color: rgb(0.1, 0.12, 0.16),
        });
        const sampleLines = [
          'Every typographic page balances proportion, margin rhythm, and legibility.',
          'Ample inner gutter clearance keeps body lines readable near the binding spine.',
          'Consistent MediaBox dimensions ensure crisp trimming across print runs.',
          'All text blocks sit comfortably inside the recommended KDP safe area.',
        ];
        sampleLines.forEach((line, idx) => {
          page.drawText(line, {
            x: leftMargin,
            y: h - inToPt(1.5 + idx * 0.32),
            size: 10.5,
            font: serif,
            color: rgb(0.15, 0.17, 0.21),
          });
        });
        page.drawText(String(pageNum), {
          x: w / 2 - 4,
          y: inToPt(0.45),
          size: 9.5,
          font: sans,
          color: rgb(0.35, 0.38, 0.45),
        });
      }
    }

    return {
      bytes: await doc.save(),
      fileName: 'clean-6x9-manuscript-24p.pdf',
      recommendedConfig: { mode: 'interior', trimId: '6x9', bleed: false, paperType: 'cream' },
    };
  }

  // 'interior-issues': realistic manuscript with intentional KDP errors to inspect & auto-fix
  doc.setTitle('Draft Manuscript (Needs Preflight)');
  doc.setAuthor('Sample Author');
  doc.setCreator('Draft Word Processor');

  const stdW = inToPt(6);
  const stdH = inToPt(9);

  for (let i = 0; i < 16; i++) {
    const pageNum = i + 1;
    // Page 4 intentionally uses Letter size (8.5x11) instead of 6x9
    const w = pageNum === 4 ? inToPt(8.5) : stdW;
    const h = pageNum === 4 ? inToPt(11) : stdH;
    const page = doc.addPage([w, h]);

    if (pageNum === 2) {
      // Intentional gutter violation on even page (text near right spine edge)
      page.drawText('Text running too close to the right-hand verso binding gutter.', {
        x: w - inToPt(3.9),
        y: h - inToPt(1.5),
        size: 11,
        font: serif,
        color: rgb(0.1, 0.1, 0.14),
      });
    } else if (pageNum === 3) {
      // Intentional gutter violation on odd page (text at 0.18" from left spine edge)
      page.drawText('Chapter 1: Into the Gutter Zone', {
        x: inToPt(0.18),
        y: h - inToPt(1.3),
        size: 14,
        font: serifBold,
        color: rgb(0.1, 0.1, 0.14),
      });
      page.drawText('This paragraph starts at 0.18 in, inside the 0.375 in KDP gutter.', {
        x: inToPt(0.18),
        y: h - inToPt(1.7),
        size: 10.5,
        font: serif,
        color: rgb(0.15, 0.17, 0.21),
      });
    } else if (pageNum === 5) {
      // Intentional top/bottom safe margin violation
      page.drawText('Running header sitting 0.12 in from top trim edge', {
        x: inToPt(0.75),
        y: h - inToPt(0.14),
        size: 9.5,
        font: sans,
        color: rgb(0.2, 0.22, 0.26),
      });
      page.drawText('Main body paragraph positioned safely inside margins.', {
        x: inToPt(0.75),
        y: h - inToPt(1.4),
        size: 10.5,
        font: serif,
        color: rgb(0.15, 0.17, 0.21),
      });
    } else if (pageNum === 6) {
      // Leave page 6 intentionally blank
    } else {
      const isOdd = pageNum % 2 === 1;
      const safeX = inToPt(isOdd ? 0.72 : 0.65);
      page.drawText(`Page ${pageNum} — Manuscript Body`, {
        x: safeX,
        y: h - inToPt(1.1),
        size: 13,
        font: serifBold,
        color: rgb(0.1, 0.12, 0.16),
      });
      page.drawText(
        pageNum === 4
          ? 'This page was accidentally exported at US Letter (8.5" × 11") instead of 6" × 9".'
          : 'Cleanly positioned body text ready for preflight verification.',
        {
          x: safeX,
          y: h - inToPt(1.5),
          size: 10.5,
          font: serif,
          color: rgb(0.15, 0.17, 0.21),
        }
      );
      page.drawText(String(pageNum), {
        x: w / 2 - 4,
        y: inToPt(0.45),
        size: 9.5,
        font: sans,
        color: rgb(0.35, 0.38, 0.45),
      });
    }
  }

  return {
    bytes: await doc.save(),
    fileName: 'draft-6x9-with-issues-16p.pdf',
    recommendedConfig: { mode: 'interior', trimId: '6x9', bleed: false, paperType: 'cream' },
  };
}
