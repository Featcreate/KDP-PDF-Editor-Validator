import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getPdfJs } from '../lib/pdfjsSetup';
import {
  KDP_BLEED_IN,
  formatDim,
  getExpectedFullDimensionsIn,
  getMinInsideMarginIn,
  getMinOutsideMarginFromTrimIn,
} from '../lib/kdpRules';
import type {
  GuideVisibility,
  KdpSpecConfig,
  PageInspection,
  ValidationReport,
} from '../types/kdp';

interface PdfCanvasViewerProps {
  pdfBytes: Uint8Array | null;
  report: ValidationReport | null;
  config: KdpSpecConfig;
  guides: GuideVisibility;
  currentPage: number;
  onPageChange: (page: number) => void;
  canUndo: boolean;
  onUndo: () => void;
  onResetOriginal: () => void;
  isModified: boolean;
}

export function PdfCanvasViewer({
  pdfBytes,
  report,
  config,
  guides,
  currentPage,
  onPageChange,
  canUndo,
  onUndo,
  onResetOriginal,
  isModified,
}: PdfCanvasViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState<number>(1.0);
  const [canvasDim, setCanvasDim] = useState<{ width: number; height: number }>({
    width: 432,
    height: 648,
  });
  const [renderError, setRenderError] = useState<string | null>(null);

  const pageCount = report?.pageCount ?? 0;
  const safePage = Math.max(1, Math.min(currentPage, Math.max(1, pageCount)));
  const pageInfo: PageInspection | undefined = report?.pages[safePage - 1];

  useEffect(() => {
    if (!pdfBytes || pageCount === 0) return;

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let activeLoadingTask: { destroy: () => Promise<void> } | null = null;

    async function render() {
      if (!pdfBytes || !canvasRef.current) return;
      try {
        setRenderError(null);
        const pdfjs = getPdfJs();
        const loadingTask = pdfjs.getDocument({ data: pdfBytes.slice() });
        activeLoadingTask = loadingTask;
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        const page = await doc.getPage(safePage);
        if (cancelled) return;

        // Base CSS scale: 1 inch = 96 px at zoom 1.0 (72 pt = 96 px => 96/72 = 1.3333)
        const cssScale = (96 / 72) * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssViewport = page.getViewport({ scale: cssScale });
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;

        setCanvasDim({
          width: Math.floor(cssViewport.width),
          height: Math.floor(cssViewport.height),
        });

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTask = task;
        await task.promise;
      } catch (err) {
        if (!cancelled && err instanceof Error && err.name !== 'RenderingCancelledException') {
          setRenderError(err.message);
        }
      }
    }

    render();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore cancel errors
        }
      }
      if (activeLoadingTask) {
        activeLoadingTask.destroy().catch(() => undefined);
      }
    };
  }, [pdfBytes, safePage, zoom, pageCount]);

  if (!pdfBytes || !report) {
    return null;
  }

  // Geometry percentages/pixels for SVG print guides overlaid onto canvasDim
  const pageWIn = pageInfo?.widthIn ?? report.expectedFullWidthIn;
  const pageHIn = pageInfo?.heightIn ?? report.expectedFullHeightIn;
  const pxPerInX = canvasDim.width / Math.max(0.1, pageWIn);
  const pxPerInY = canvasDim.height / Math.max(0.1, pageHIn);

  const isOdd = safePage % 2 === 1;
  const minGutterIn = getMinInsideMarginIn(report.pageCount);
  const minOuterFromTrimIn = getMinOutsideMarginFromTrimIn(config.bleed);
  const bleedIn = config.bleed || config.mode === 'cover' ? KDP_BLEED_IN : 0;

  // Trim line inset from physical page edges
  const trimLeftPx = (config.mode === 'cover' ? bleedIn : 0) * pxPerInX;
  const trimRightInsetPx = bleedIn * pxPerInX;
  const trimTopPx = bleedIn * pxPerInY;
  const trimBottomInsetPx = bleedIn * pxPerInY;

  // Safe zone rectangle for interior pages
  const outerFromEdgeIn = config.bleed ? minOuterFromTrimIn + KDP_BLEED_IN : minOuterFromTrimIn;
  const safeLeftIn =
    config.mode === 'interior'
      ? isOdd
        ? minGutterIn
        : outerFromEdgeIn
      : KDP_BLEED_IN + 0.125;
  const safeRightIn =
    config.mode === 'interior'
      ? isOdd
        ? outerFromEdgeIn
        : minGutterIn
      : KDP_BLEED_IN + 0.125;
  const safeTopIn = config.mode === 'interior' ? outerFromEdgeIn : KDP_BLEED_IN + 0.125;
  const safeBottomIn = config.mode === 'interior' ? outerFromEdgeIn : KDP_BLEED_IN + 0.125;

  const expected = getExpectedFullDimensionsIn(config, report.pageCount);

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-slate-100 border-r border-slate-200">
      {/* Viewer Control Strip */}
      <div className="h-11 shrink-0 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
              aria-label="Previous page"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-35 rounded cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1 text-xs font-mono tabular-nums text-slate-700">
              <input
                type="number"
                min={1}
                max={pageCount}
                value={safePage}
                aria-label="Current page number"
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (!Number.isNaN(val)) {
                    onPageChange(Math.max(1, Math.min(pageCount, val)));
                  }
                }}
                className="w-12 px-1.5 py-0.5 text-center border border-slate-200 rounded bg-white text-slate-900"
              />
              <span className="text-slate-400">/</span>
              <span>{pageCount}</span>
            </div>
            <button
              type="button"
              disabled={safePage >= pageCount}
              onClick={() => onPageChange(safePage + 1)}
              aria-label="Next page"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-35 rounded cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {pageInfo && (
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-mono tabular-nums text-slate-700">
                {formatDim(pageInfo.widthIn, config.unit)} × {formatDim(pageInfo.heightIn, config.unit)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {config.mode === 'cover'
                  ? 'Cover Wrap'
                  : isOdd
                    ? 'Odd (Recto · Left Gutter)'
                    : 'Even (Verso · Right Gutter)'}
              </span>
              {pageInfo.violations.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-600 font-medium tabular-nums">
                    {pageInfo.violations.length} margin issue{pageInfo.violations.length > 1 ? 's' : ''}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="w-3 h-3" aria-hidden="true" />
              Undo
            </button>
          )}
          {isModified && (
            <button
              type="button"
              onClick={onResetOriginal}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Reset
            </button>
          )}
          <div className="flex items-center border border-slate-200 rounded bg-white">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.15).toFixed(2)))}
              aria-label="Zoom out"
              className="p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1.0)}
              className="px-2 text-xs font-mono tabular-nums text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
              aria-label="Zoom in"
              className="p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Canvas Scroll Area */}
      <div className="flex-1 overflow-auto p-6 flex items-start justify-center">
        {renderError ? (
          <div className="p-4 bg-white border border-red-200 rounded-md text-xs text-red-700">
            Unable to render page {safePage}: {renderError}
          </div>
        ) : (
          <div
            className="relative bg-white shadow-sm border border-slate-300 shrink-0"
            style={{ width: canvasDim.width, height: canvasDim.height }}
          >
            <canvas ref={canvasRef} className="block" />

            {/* KDP Print Guides & Violation SVG Overlay */}
            <svg
              width={canvasDim.width}
              height={canvasDim.height}
              viewBox={`0 0 ${canvasDim.width} ${canvasDim.height}`}
              className="absolute inset-0 pointer-events-none"
              aria-hidden="true"
            >
              {/* Bleed outer boundary */}
              {guides.bleed && (config.bleed || config.mode === 'cover') && (
                <rect
                  x={1}
                  y={1}
                  width={Math.max(0, canvasDim.width - 2)}
                  height={Math.max(0, canvasDim.height - 2)}
                  fill="none"
                  stroke="#e11d48"
                  strokeWidth={1.25}
                  strokeDasharray="5 3"
                />
              )}

              {/* Trim Line */}
              {guides.trim && (
                <rect
                  x={trimLeftPx}
                  y={trimTopPx}
                  width={Math.max(0, canvasDim.width - trimLeftPx - trimRightInsetPx)}
                  height={Math.max(0, canvasDim.height - trimTopPx - trimBottomInsetPx)}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth={1.25}
                />
              )}

              {/* Safe Zone & Gutter */}
              {guides.safeMargins && (
                <>
                  <rect
                    x={safeLeftIn * pxPerInX}
                    y={safeTopIn * pxPerInY}
                    width={Math.max(0, canvasDim.width - (safeLeftIn + safeRightIn) * pxPerInX)}
                    height={Math.max(0, canvasDim.height - (safeTopIn + safeBottomIn) * pxPerInY)}
                    fill="none"
                    stroke="#16a34a"
                    strokeWidth={1}
                    strokeDasharray="4 4"
                  />

                  {/* Highlight active binding gutter strip on interior mode */}
                  {config.mode === 'interior' && (
                    <rect
                      x={isOdd ? 0 : canvasDim.width - minGutterIn * pxPerInX}
                      y={0}
                      width={minGutterIn * pxPerInX}
                      height={canvasDim.height}
                      fill="rgba(217, 119, 6, 0.08)"
                    />
                  )}

                  {/* Cover mode Spine folds & Barcode Zone */}
                  {config.mode === 'cover' && (
                    <>
                      {/* Spine region */}
                      <rect
                        x={(KDP_BLEED_IN + expected.trimW) * pxPerInX}
                        y={0}
                        width={expected.spineW * pxPerInX}
                        height={canvasDim.height}
                        fill="rgba(37, 99, 235, 0.07)"
                        stroke="#2563eb"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                      />
                      {/* ISBN Barcode reserved box: 2.0" x 1.2" on back cover */}
                      <rect
                        x={(KDP_BLEED_IN + expected.trimW - 2.25) * pxPerInX}
                        y={canvasDim.height - (KDP_BLEED_IN + 0.25 + 1.2) * pxPerInY}
                        width={2.0 * pxPerInX}
                        height={1.2 * pxPerInY}
                        fill="rgba(217, 119, 6, 0.14)"
                        stroke="#d97706"
                        strokeWidth={1}
                        strokeDasharray="3 2"
                      />
                    </>
                  )}
                </>
              )}

              {/* Detected Text Margin / Gutter Violations */}
              {guides.violations &&
                pageInfo?.violations.map((v, idx) => {
                  const boxX = v.xIn * pxPerInX - 2;
                  const boxY = v.yIn * pxPerInY - 2;
                  const boxW = Math.max(8, v.widthIn * pxPerInX + 4);
                  const boxH = Math.max(8, v.heightIn * pxPerInY + 4);
                  const measuredVal =
                    typeof v.measuredDistanceIn === 'number' ? v.measuredDistanceIn : 0;
                  const requiredVal =
                    typeof v.requiredDistanceIn === 'number' ? v.requiredDistanceIn : 0.25;
                  const violationVal =
                    typeof v.violationAmountIn === 'number'
                      ? v.violationAmountIn
                      : Math.max(0, requiredVal - measuredVal);
                  const labelText = `${v.reason.toUpperCase()} ${measuredVal.toFixed(3)}" (req ${requiredVal.toFixed(3)}", -${violationVal.toFixed(3)}")`;
                  const tagW = Math.min(canvasDim.width - 8, labelText.length * 6.0 + 12);
                  const tagH = 16;
                  const tagX = Math.max(4, Math.min(boxX, canvasDim.width - tagW - 4));
                  const placeBelow = boxY < tagH + 6;
                  const tagY = placeBelow
                    ? Math.min(canvasDim.height - tagH - 4, boxY + boxH + 3)
                    : Math.max(4, boxY - tagH - 3);

                  const trimRightPx = canvasDim.width - trimRightInsetPx;
                  const trimBottomPx = canvasDim.height - trimBottomInsetPx;
                  const boxMidX = boxX + boxW / 2;
                  const boxMidY = boxY + boxH / 2;
                  const isCloserLeft = boxMidX < canvasDim.width / 2;

                  return (
                    <g key={`${v.pageNumber}-${idx}`}>
                      <title>
                        {`${v.reason.toUpperCase()} edge: ${measuredVal.toFixed(3)}" measured vs ${requiredVal.toFixed(3)}" required (-${violationVal.toFixed(3)}") — ${v.text}`}
                      </title>
                      {/* Offending text highlight box */}
                      <rect
                        x={boxX}
                        y={boxY}
                        width={boxW}
                        height={boxH}
                        fill="rgba(220, 38, 38, 0.22)"
                        stroke="#dc2626"
                        strokeWidth={1.75}
                      />
                      {/* Distance line from violated trim edge to offending text */}
                      {v.reason === 'top' && (
                        <line
                          x1={Math.max(4, Math.min(canvasDim.width - 4, boxX + 12))}
                          y1={trimTopPx}
                          x2={Math.max(4, Math.min(canvasDim.width - 4, boxX + 12))}
                          y2={Math.max(trimTopPx, boxY)}
                          stroke="#dc2626"
                          strokeWidth={1.5}
                          strokeDasharray="2 2"
                        />
                      )}
                      {v.reason === 'bottom' && (
                        <line
                          x1={Math.max(4, Math.min(canvasDim.width - 4, boxX + 12))}
                          y1={Math.min(trimBottomPx, boxY + boxH)}
                          x2={Math.max(4, Math.min(canvasDim.width - 4, boxX + 12))}
                          y2={trimBottomPx}
                          stroke="#dc2626"
                          strokeWidth={1.5}
                          strokeDasharray="2 2"
                        />
                      )}
                      {(v.reason === 'outer' || v.reason === 'gutter') && (
                        <line
                          x1={isCloserLeft ? trimLeftPx : Math.min(trimRightPx, boxX + boxW)}
                          y1={boxMidY}
                          x2={isCloserLeft ? Math.max(trimLeftPx, boxX) : trimRightPx}
                          y2={boxMidY}
                          stroke="#dc2626"
                          strokeWidth={1.5}
                          strokeDasharray="2 2"
                        />
                      )}
                      {/* Measurement badge */}
                      <rect
                        x={tagX}
                        y={tagY}
                        width={tagW}
                        height={tagH}
                        rx={2}
                        fill="#991b1b"
                      />
                      <text
                        x={tagX + 6}
                        y={tagY + 11.5}
                        fill="#ffffff"
                        fontSize={10}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={600}
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}
            </svg>
          </div>
        )}
      </div>

      {/* Guide Legend & Quick Page Strip */}
      <div className="shrink-0 bg-white border-t border-slate-200 px-4 py-2 flex items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-sky-600 inline-block" aria-hidden="true" />
            Trim
          </span>
          {(config.bleed || config.mode === 'cover') && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-t border-dashed border-rose-600 inline-block" aria-hidden="true" />
              Bleed
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-t border-dashed border-emerald-600 inline-block" aria-hidden="true" />
            Safe Margin
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-red-500/20 border border-red-600 inline-block" aria-hidden="true" />
            Text Violation
          </span>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto">
          {report.pages.slice(0, 40).map((p) => {
            const hasIssue = p.hasSizeMismatch || p.violations.length > 0;
            const active = p.pageNumber === safePage;
            return (
              <button
                key={p.pageNumber}
                type="button"
                onClick={() => onPageChange(p.pageNumber)}
                className={`px-2 py-0.5 text-xs font-mono tabular-nums rounded border transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : hasIssue
                      ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {p.pageNumber}
              </button>
            );
          })}
          {report.pages.length > 40 && (
            <span className="text-xs text-slate-400 pl-1">+{report.pages.length - 40}</span>
          )}
        </div>
      </div>
    </div>
  );
}
