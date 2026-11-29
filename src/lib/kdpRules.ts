import type { KdpPaperType, KdpSpecConfig, KdpTrimPreset, MeasurementUnit } from '../types/kdp';

export const POINTS_PER_INCH = 72;
export const MM_PER_INCH = 25.4;
export const KDP_BLEED_IN = 0.125;
export const KDP_MIN_PAGES = 24;

export const KDP_TRIM_PRESETS: KdpTrimPreset[] = [
  { id: '5x8', label: '5" × 8"', widthIn: 5.0, heightIn: 8.0, category: 'fiction', isPopular: true },
  { id: '5.25x8', label: '5.25" × 8"', widthIn: 5.25, heightIn: 8.0, category: 'fiction' },
  { id: '5.5x8.5', label: '5.5" × 8.5"', widthIn: 5.5, heightIn: 8.5, category: 'fiction', isPopular: true },
  { id: '6x9', label: '6" × 9"', widthIn: 6.0, heightIn: 9.0, category: 'nonfiction', isPopular: true },
  { id: '6.14x9.21', label: '6.14" × 9.21"', widthIn: 6.14, heightIn: 9.21, category: 'nonfiction' },
  { id: '6.69x9.61', label: '6.69" × 9.61"', widthIn: 6.69, heightIn: 9.61, category: 'nonfiction' },
  { id: '7x10', label: '7" × 10"', widthIn: 7.0, heightIn: 10.0, category: 'workbook' },
  { id: '7.5x9.25', label: '7.5" × 9.25"', widthIn: 7.5, heightIn: 9.25, category: 'workbook' },
  { id: '8x10', label: '8" × 10"', widthIn: 8.0, heightIn: 10.0, category: 'workbook', isPopular: true },
  { id: '8.25x6', label: '8.25" × 6" (Landscape)', widthIn: 8.25, heightIn: 6.0, category: 'landscape' },
  { id: '8.25x8.25', label: '8.25" × 8.25" (Square)', widthIn: 8.25, heightIn: 8.25, category: 'square' },
  { id: '8.5x8.5', label: '8.5" × 8.5" (Square)', widthIn: 8.5, heightIn: 8.5, category: 'square' },
  { id: '8.5x11', label: '8.5" × 11"', widthIn: 8.5, heightIn: 11.0, category: 'workbook', isPopular: true },
];

export interface PaperSpec {
  id: KdpPaperType;
  label: string;
  caliperInPerPage: number;
  maxPages: number;
  notes: string;
}

export const KDP_PAPER_SPECS: Record<KdpPaperType, PaperSpec> = {
  white: {
    id: 'white',
    label: 'White Paper (B&W)',
    caliperInPerPage: 0.002252,
    maxPages: 828,
    notes: '55 lb / 90 gsm standard black & white',
  },
  cream: {
    id: 'cream',
    label: 'Cream Paper (B&W)',
    caliperInPerPage: 0.0025,
    maxPages: 776,
    notes: '55 lb / 90 gsm fiction & trade paperback',
  },
  'standard-color': {
    id: 'standard-color',
    label: 'Standard Color',
    caliperInPerPage: 0.002252,
    maxPages: 600,
    notes: '55 lb / 90 gsm lightweight color interior',
  },
  'premium-color': {
    id: 'premium-color',
    label: 'Premium Color',
    caliperInPerPage: 0.002347,
    maxPages: 590,
    notes: '60 lb / 100 gsm vibrant color interior',
  },
};

export function ptToIn(pt: number): number {
  return pt / POINTS_PER_INCH;
}

export function inToPt(inches: number): number {
  return inches * POINTS_PER_INCH;
}

export function inToMm(inches: number): number {
  return inches * MM_PER_INCH;
}

export function formatDim(inches: number, unit: MeasurementUnit): string {
  if (unit === 'in') return `${inches.toFixed(3)}"`;
  if (unit === 'mm') return `${inToMm(inches).toFixed(1)} mm`;
  return `${inToPt(inches).toFixed(1)} pt`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getTrimDimensionsIn(config: KdpSpecConfig): { trimW: number; trimH: number } {
  if (config.trimId === 'custom') {
    return {
      trimW: Math.max(4, Math.min(12, config.customWidthIn || 6)),
      trimH: Math.max(6, Math.min(14, config.customHeightIn || 9)),
    };
  }
  const preset = KDP_TRIM_PRESETS.find((t) => t.id === config.trimId) ?? KDP_TRIM_PRESETS[3];
  return { trimW: preset.widthIn, trimH: preset.heightIn };
}

/**
 * Official KDP Minimum Inside (Gutter) Margin by total interior page count.
 */
export function getMinInsideMarginIn(pageCount: number): number {
  if (pageCount <= 150) return 0.375;
  if (pageCount <= 300) return 0.5;
  if (pageCount <= 500) return 0.625;
  if (pageCount <= 700) return 0.75;
  return 0.875;
}

/**
 * Official KDP Minimum Outside / Top / Bottom Margin.
 * Without bleed: 0.25", With bleed: 0.375" from trimmed edge (0.25" inside trim + 0.125" bleed = 0.375" from full page edge, except gutter).
 */
export function getMinOutsideMarginFromTrimIn(bleed: boolean): number {
  return bleed ? 0.375 : 0.25;
}

export function getSpineWidthIn(pageCount: number, paperType: KdpPaperType): number {
  const safePages = Math.max(24, pageCount);
  const spec = KDP_PAPER_SPECS[paperType];
  return safePages * spec.caliperInPerPage;
}

export function getExpectedFullDimensionsIn(
  config: KdpSpecConfig,
  actualInteriorPages?: number
): {
  trimW: number;
  trimH: number;
  fullW: number;
  fullH: number;
  spineW: number;
} {
  const { trimW, trimH } = getTrimDimensionsIn(config);
  const pagesForSpine = config.mode === 'cover' ? config.coverPageCount : (actualInteriorPages ?? config.coverPageCount);
  const spineW = getSpineWidthIn(pagesForSpine, config.paperType);

  if (config.mode === 'cover') {
    // Full paperback cover always requires 0.125" bleed on all 4 outer sides
    return {
      trimW,
      trimH,
      fullW: trimW * 2 + spineW + KDP_BLEED_IN * 2,
      fullH: trimH + KDP_BLEED_IN * 2,
      spineW,
    };
  }

  // Interior manuscript: bleed adds 0.125" to outer edge (+0.125" width) and 0.125" top & bottom (+0.25" height)
  return {
    trimW,
    trimH,
    fullW: config.bleed ? trimW + KDP_BLEED_IN : trimW,
    fullH: config.bleed ? trimH + KDP_BLEED_IN * 2 : trimH,
    spineW,
  };
}

/**
 * Finds the closest standard KDP preset to a given page width/height in inches.
 */
export function detectClosestTrimPreset(widthIn: number, heightIn: number): {
  trimId: string;
  bleed: boolean;
} {
  let bestId = '6x9';
  let bestBleed = false;
  let bestDelta = Infinity;

  for (const preset of KDP_TRIM_PRESETS) {
    for (const bleed of [false, true]) {
      const targetW = bleed ? preset.widthIn + KDP_BLEED_IN : preset.widthIn;
      const targetH = bleed ? preset.heightIn + KDP_BLEED_IN * 2 : preset.heightIn;
      const delta = Math.abs(widthIn - targetW) + Math.abs(heightIn - targetH);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestId = preset.id;
        bestBleed = bleed;
      }
    }
  }

  if (bestDelta > 0.35) {
    return { trimId: 'custom', bleed: false };
  }
  return { trimId: bestId, bleed: bestBleed };
}

/**
 * Finds the closest standard KDP trim preset for a full-wrap cover sheet (including 0.125" outer bleed).
 */
export function detectClosestCoverTrim(
  fullWidthIn: number,
  fullHeightIn: number
): {
  trimId: string;
  trimW: number;
  trimH: number;
  estimatedSpineIn: number;
} {
  let bestPreset = KDP_TRIM_PRESETS[3];
  let bestDelta = Infinity;

  for (const preset of KDP_TRIM_PRESETS) {
    const expectedFullH = preset.heightIn + KDP_BLEED_IN * 2;
    const estSpine = fullWidthIn - preset.widthIn * 2 - KDP_BLEED_IN * 2;
    const heightDelta = Math.abs(fullHeightIn - expectedFullH);
    const spinePenalty =
      estSpine < 0.045
        ? 10 + (0.045 - estSpine) * 10
        : estSpine > 2.15
          ? 10 + (estSpine - 2.15)
          : estSpine * 0.01;
    const score = heightDelta * 4 + spinePenalty;
    if (score < bestDelta) {
      bestDelta = score;
      bestPreset = preset;
    }
  }

  if (bestDelta > 1.5) {
    const estH = +(fullHeightIn - KDP_BLEED_IN * 2).toFixed(2);
    const estW = +estH.toFixed(2);
    return {
      trimId: 'custom',
      trimW: estW,
      trimH: estH,
      estimatedSpineIn: Math.max(0.05, +(fullWidthIn - estW * 2 - KDP_BLEED_IN * 2).toFixed(5)),
    };
  }

  return {
    trimId: bestPreset.id,
    trimW: bestPreset.widthIn,
    trimH: bestPreset.heightIn,
    estimatedSpineIn: Math.max(
      0.05,
      +(fullWidthIn - bestPreset.widthIn * 2 - KDP_BLEED_IN * 2).toFixed(5)
    ),
  };
}

export interface KdpCoverBreakdown {
  trimWidthIn: number;
  trimHeightIn: number;
  pageCount: number;
  paperType: KdpPaperType;
  paperLabel: string;
  caliperInPerPage: number;
  interiorBleed: boolean;
  interiorWidthIn: number;
  interiorHeightIn: number;
  coverOuterBleedIn: number;
  backCoverWidthIn: number;
  backCoverHeightIn: number;
  frontCoverWidthIn: number;
  frontCoverHeightIn: number;
  spineWidthIn: number;
  spineTextAllowed: boolean;
  spineTextSafeWidthIn: number;
  fullCoverWidthIn: number;
  fullCoverHeightIn: number;
  assumptions: string[];
}

export function calculateKdpCoverBreakdown(config: KdpSpecConfig): KdpCoverBreakdown {
  const { trimW, trimH } = getTrimDimensionsIn(config);
  const pageCount = Math.max(KDP_MIN_PAGES, Math.round(config.coverPageCount || KDP_MIN_PAGES));
  const paperSpec = KDP_PAPER_SPECS[config.paperType];
  const spineWidthIn = getSpineWidthIn(pageCount, config.paperType);
  const coverOuterBleedIn = KDP_BLEED_IN;
  const fullCoverWidthIn = trimW * 2 + spineWidthIn + coverOuterBleedIn * 2;
  const fullCoverHeightIn = trimH + coverOuterBleedIn * 2;
  const spineTextAllowed = pageCount >= 79;
  const spineTextSafeWidthIn = spineTextAllowed ? Math.max(0, spineWidthIn - 0.125) : 0;

  const interiorWidthIn = config.bleed ? trimW + KDP_BLEED_IN : trimW;
  const interiorHeightIn = config.bleed ? trimH + KDP_BLEED_IN * 2 : trimH;

  const assumptions = [
    `Trim size: ${trimW.toFixed(3)}" × ${trimH.toFixed(3)}" paperback format.`,
    `Spine formula: ${pageCount} pages × ${paperSpec.caliperInPerPage}" caliper (${paperSpec.label}) = ${spineWidthIn.toFixed(3)}" (${spineWidthIn.toFixed(5)}" exact).`,
    spineTextAllowed
      ? `Spine text eligible (${pageCount} ≥ 79 pages; safe text width ${spineTextSafeWidthIn.toFixed(3)}" with 0.0625" side clearance).`
      : `Spine text disabled: KDP requires at least 79 pages for spine text (${pageCount} pages is below minimum).`,
    config.bleed
      ? `Interior bleed enabled: interior manuscript pages measure ${interiorWidthIn.toFixed(3)}" × ${interiorHeightIn.toFixed(3)}". Cover still adds 0.125" outer bleed on all 4 outer sides.`
      : `Interior set to No Bleed (${interiorWidthIn.toFixed(3)}" × ${interiorHeightIn.toFixed(3)}" interior pages). Full-wrap paperback cover still requires 0.125" outer bleed on all 4 outer sides (${fullCoverWidthIn.toFixed(3)}" × ${fullCoverHeightIn.toFixed(3)}").`,
    'Local geometry check uses published KDP formulas and does not represent official Amazon KDP approval; confirm press proofs in KDP Print Previewer.',
  ];

  return {
    trimWidthIn: trimW,
    trimHeightIn: trimH,
    pageCount,
    paperType: config.paperType,
    paperLabel: paperSpec.label,
    caliperInPerPage: paperSpec.caliperInPerPage,
    interiorBleed: config.bleed,
    interiorWidthIn,
    interiorHeightIn,
    coverOuterBleedIn,
    backCoverWidthIn: trimW,
    backCoverHeightIn: trimH,
    frontCoverWidthIn: trimW,
    frontCoverHeightIn: trimH,
    spineWidthIn,
    spineTextAllowed,
    spineTextSafeWidthIn,
    fullCoverWidthIn,
    fullCoverHeightIn,
    assumptions,
  };
}

