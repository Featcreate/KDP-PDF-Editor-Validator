export type KdpDocumentMode = 'interior' | 'cover';

export type KdpPaperType = 'white' | 'cream' | 'standard-color' | 'premium-color';

export type MeasurementUnit = 'in' | 'mm' | 'pt';

export type WorkspaceTab = 'preflight' | 'editor' | 'cover-calc' | 'specs';

export interface KdpTrimPreset {
  id: string;
  label: string;
  widthIn: number;
  heightIn: number;
  category: 'fiction' | 'nonfiction' | 'workbook' | 'square' | 'landscape';
  isPopular?: boolean;
}

export interface KdpSpecConfig {
  mode: KdpDocumentMode;
  trimId: string;
  customWidthIn: number;
  customHeightIn: number;
  bleed: boolean;
  paperType: KdpPaperType;
  /** Used for Cover mode spine calculation or overriding interior page count */
  coverPageCount: number;
  unit: MeasurementUnit;
}

export interface GuideVisibility {
  trim: boolean;
  bleed: boolean;
  safeMargins: boolean;
  violations: boolean;
}

export interface TextBoxViolation {
  pageNumber: number;
  text: string;
  /** Left edge in inches from left of page MediaBox */
  xIn: number;
  /** Top edge in inches from top of page MediaBox */
  yIn: number;
  widthIn: number;
  heightIn: number;
  reason: 'gutter' | 'outer' | 'top' | 'bottom' | 'barcode' | 'spine-fold';
  /** Measured distance from trim edge in inches */
  measuredDistanceIn: number;
  /** Required minimum distance from trim edge in inches */
  requiredDistanceIn: number;
  /** Shortfall below required minimum in inches */
  violationAmountIn: number;
}

export interface MarginViolationDetail {
  pageNumber: number;
  edge: 'outer' | 'top' | 'bottom';
  measuredIn: number;
  requiredIn: number;
  violationIn: number;
  text: string;
}

export interface BoxRectIn {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageInspection {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  widthIn: number;
  heightIn: number;
  trimBoxIn: BoxRectIn | null;
  cropBoxIn: BoxRectIn | null;
  rotation: number;
  textCount: number;
  isBlank: boolean;
  fonts: string[];
  hasSizeMismatch: boolean;
  expectedWidthIn: number;
  expectedHeightIn: number;
  violations: TextBoxViolation[];
}

export type ValidationStatus = 'pass' | 'warn' | 'fail';

export type AutoFixAction =
  | 'resize-trim-scale'
  | 'resize-trim-center'
  | 'fix-gutter-shift'
  | 'fix-outer-margins'
  | 'pad-min-pages'
  | 'normalize-boxes';

export interface ValidationCheck {
  id: string;
  category: 'dimensions' | 'margins' | 'bleed' | 'fonts' | 'structure' | 'cover';
  title: string;
  status: ValidationStatus;
  summary: string;
  detail: string;
  affectedPages: number[];
  marginDetails?: MarginViolationDetail[];
  autoFixAction?: AutoFixAction;
  autoFixLabel?: string;
}

export interface PdfMetadataInfo {
  title: string;
  author: string;
  subject: string;
  creator: string;
  producer: string;
}

export interface EmbeddedImageInfo {
  pageNumber: number;
  name: string;
  pixelWidth: number;
  pixelHeight: number;
  renderedWidthIn: number;
  renderedHeightIn: number;
  effectiveDpiX: number;
  effectiveDpiY: number;
  minEffectiveDpi: number;
}

export interface ValidationReport {
  reportSchemaVersion?: number;
  fileName: string;
  fileSizeBytes: number;
  isEncrypted: boolean;
  metadata: PdfMetadataInfo;
  pageCount: number;
  expectedTrimWidthIn: number;
  expectedTrimHeightIn: number;
  expectedFullWidthIn: number;
  expectedFullHeightIn: number;
  spineWidthIn: number;
  minInsideMarginIn: number;
  minOutsideMarginIn: number;
  checks: ValidationCheck[];
  pages: PageInspection[];
  allFonts: string[];
  embeddedImages?: EmbeddedImageInfo[];
  passCount: number;
  warnCount: number;
  failCount: number;
  analyzedAt: string;
}

export interface HeaderFooterOptions {
  addPageNumbers: boolean;
  pageNumberStartPage: number;
  pageNumberPosition: 'bottom-center' | 'bottom-outer' | 'top-outer';
  headerText: string;
  headerStartPage: number;
  fontSize: number;
  fontFamily: 'helvetica' | 'times' | 'courier';
  marginFromEdgeIn: number;
}
