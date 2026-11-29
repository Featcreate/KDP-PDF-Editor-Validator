import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { getPdfJs } from '../lib/pdfjsSetup';
import {
  KDP_BLEED_IN,
  getMinInsideMarginIn,
  getMinOutsideMarginFromTrimIn,
} from '../lib/kdpRules';
import type { MarginRepairPagePlan } from '../lib/pdfEditor';
import type { KdpSpecConfig, PageInspection, ValidationReport } from '../types/kdp';

interface MarginRepairModalProps {
  beforeBytes: Uint8Array;
  afterBytes: Uint8Array;
  beforeReport: ValidationReport;
  afterReport: ValidationReport;
  plans: MarginRepairPagePlan[];
  untouchedCount: number;
  config: KdpSpecConfig;
  isBusy: boolean;
  onCancel: () => void;
  onConfirmApply: () => void;
}

interface SinglePageCanvasPreviewProps {
  label: string;
  badgeText: string;
  badgeTone: 'danger' | 'success';
  pdfBytes: Uint8Array;
  pageNumber: number;
  pageCount: number;
  pageInfo?: PageInspection;
  config: KdpSpecConfig;
}

function SinglePageCanvasPreview({
  label,
  badgeText,
  badgeTone,
  pdfBytes,
  pageNumber,
  pageCount,
  pageInfo,
  config,
}: SinglePageCanvasPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasDim, setCanvasDim] = useState<{ width: number; height: number }>({
    width: 300,
    height: 450,
  });
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let activeLoadingTask: { destroy: () => Promise<void> } | null = null;

    async function render() {
      if (!canvasRef.current) return;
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

        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        // Fit preview page comfortably inside side-by-side comparison pane (~310px wide for 6" page)
        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = 310;
        const cssScale = targetWidth / Math.max(1, baseViewport.width);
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
          // ignore
        }
      }
      if (activeLoadingTask) {
        activeLoadingTask.destroy().catch(() => undefined);
      }
    };
  }, [pdfBytes, pageNumber]);

  const pageWIn = pageInfo?.widthIn ?? 6.0;
  const pageHIn = pageInfo?.heightIn ?? 9.0;
  const pxPerInX = canvasDim.width / Math.max(0.1, pageWIn);
  const pxPerInY = canvasDim.height / Math.max(0.1, pageHIn);

  const isOdd = pageNumber % 2 === 1;
  const minGutterIn = getMinInsideMarginIn(pageCount);
  const minOuterFromTrimIn = getMinOutsideMarginFromTrimIn(config.bleed);
  const bleedIn = config.bleed ? KDP_BLEED_IN : 0;
  const outerFromEdgeIn = config.bleed ? minOuterFromTrimIn + KDP_BLEED_IN : minOuterFromTrimIn;

  const safeLeftIn = isOdd ? minGutterIn : outerFromEdgeIn;
  const safeRightIn = isOdd ? outerFromEdgeIn : minGutterIn;
  const safeTopIn = outerFromEdgeIn;
  const safeBottomIn = outerFromEdgeIn;

  return (
    <div className="flex flex-col gap-2 items-center bg-slate-100 border border-slate-200 rounded-md p-3">
      <div className="w-full flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-800">{label}</span>
        <span
          className={`font-mono tabular-nums font-semibold ${
            badgeTone === 'danger' ? 'text-red-700' : 'text-emerald-700'
          }`}
        >
          {badgeText}
        </span>
      </div>

      {renderError ? (
        <div className="p-4 text-xs text-red-700 bg-white border border-red-200 rounded">
          Preview error: {renderError}
        </div>
      ) : (
        <div
          className="relative bg-white border border-slate-300 shadow-xs shrink-0"
          style={{ width: canvasDim.width, height: canvasDim.height }}
        >
          <canvas ref={canvasRef} className="block" />
          <svg
            width={canvasDim.width}
            height={canvasDim.height}
            viewBox={`0 0 ${canvasDim.width} ${canvasDim.height}`}
            className="absolute inset-0 pointer-events-none"
            aria-hidden="true"
          >
            {/* Trim */}
            <rect
              x={0}
              y={bleedIn * pxPerInY}
              width={Math.max(0, canvasDim.width - bleedIn * pxPerInX)}
              height={Math.max(0, canvasDim.height - 2 * bleedIn * pxPerInY)}
              fill="none"
              stroke="#0284c7"
              strokeWidth={1}
            />
            {/* Safe Margin */}
            <rect
              x={safeLeftIn * pxPerInX}
              y={safeTopIn * pxPerInY}
              width={Math.max(0, canvasDim.width - (safeLeftIn + safeRightIn) * pxPerInX)}
              height={Math.max(0, canvasDim.height - (safeTopIn + safeBottomIn) * pxPerInY)}
              fill="none"
              stroke="#16a34a"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
            {/* Violations */}
            {pageInfo?.violations.map((v, idx) => (
              <rect
                key={`${v.pageNumber}-${idx}`}
                x={v.xIn * pxPerInX - 2}
                y={v.yIn * pxPerInY - 2}
                width={Math.max(6, v.widthIn * pxPerInX + 4)}
                height={Math.max(6, v.heightIn * pxPerInY + 4)}
                fill="rgba(220, 38, 38, 0.22)"
                stroke="#dc2626"
                strokeWidth={1.5}
              />
            ))}
          </svg>
        </div>
      )}
    </div>
  );
}

export function MarginRepairModal({
  beforeBytes,
  afterBytes,
  beforeReport,
  afterReport,
  plans,
  untouchedCount,
  config,
  isBusy,
  onCancel,
  onConfirmApply,
}: MarginRepairModalProps) {
  const [selectedPage, setSelectedPage] = useState<number>(plans[0]?.pageNumber ?? 1);

  const activePlan = plans.find((p) => p.pageNumber === selectedPage) ?? plans[0];
  if (!activePlan) return null;

  const beforePage = beforeReport.pages[activePlan.pageNumber - 1];
  const afterPage = afterReport.pages[activePlan.pageNumber - 1];

  const afterEdgeViolations = (afterPage?.violations ?? []).filter(
    (v) => v.reason === 'outer' || v.reason === 'top' || v.reason === 'bottom'
  );
  const afterGutterViolations = (afterPage?.violations ?? []).filter((v) => v.reason === 'gutter');
  const pagePassesAfter = afterEdgeViolations.length === 0 && afterGutterViolations.length === 0;

  // Estimate resulting minimum margin after inward translation
  const shiftMagIn = Math.max(Math.abs(activePlan.dxIn), Math.abs(activePlan.dyIn));
  const afterEstimatedMinIn = +(activePlan.minMeasuredBeforeIn + shiftMagIn).toFixed(3);

  const beforeOuterDetails = (beforeReport.checks.find((c) => c.id === 'outer-margins')?.marginDetails ?? []).filter(
    (d) => d.pageNumber === activePlan.pageNumber
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="margin-repair-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl max-h-[92vh] bg-white border border-slate-200 rounded-lg shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
              <h2 id="margin-repair-modal-title" className="text-base font-semibold text-slate-900">
                Safe Margin Repair — Before &amp; After Preview
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Pure inward content translation (zero cropping, scaling, or deletion).{' '}
              <span className="font-semibold text-slate-900 tabular-nums">
                {plans.length} violating page{plans.length === 1 ? '' : 's'}
              </span>{' '}
              will be shifted inward;{' '}
              <span className="font-semibold text-slate-900 tabular-nums">
                {untouchedCount} passing page{untouchedCount === 1 ? '' : 's'}
              </span>{' '}
              remain completely untouched.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close preview"
            className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-5">
          {/* Repaired Page Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-600 mr-1">Violating Pages:</span>
              {plans.map((p) => {
                const active = p.pageNumber === activePlan.pageNumber;
                return (
                  <button
                    key={p.pageNumber}
                    type="button"
                    onClick={() => setSelectedPage(p.pageNumber)}
                    className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded border cursor-pointer transition-colors ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Page {p.pageNumber} · {p.edges.join('+')}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-xs">
              {pagePassesAfter ? (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Page {activePlan.pageNumber} passes after repair
                </span>
              ) : (
                <span className="font-semibold text-amber-700">
                  Page {activePlan.pageNumber} still has {afterPage?.violations.length ?? 0} warning(s)
                </span>
              )}
            </div>
          </div>

          {/* Numeric Diagnostic Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md text-xs">
            <div>
              <div className="text-slate-500">Violated Edge(s)</div>
              <div className="font-semibold uppercase text-slate-900 mt-0.5">
                {activePlan.edges.join(', ')}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Measured Distance</div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 flex items-center gap-1">
                <span className="text-red-700">{activePlan.minMeasuredBeforeIn.toFixed(3)}&quot;</span>
                <ArrowRight className="w-3 h-3 text-slate-400" aria-hidden="true" />
                <span className="text-emerald-700">{afterEstimatedMinIn.toFixed(3)}&quot;</span>
              </div>
            </div>
            <div>
              <div className="text-slate-500">Required / Violation</div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {activePlan.requiredIn.toFixed(3)}&quot;{' '}
                <span className="text-red-700">(-{activePlan.maxViolationBeforeIn.toFixed(3)}&quot;)</span>
              </div>
            </div>
            <div>
              <div className="text-slate-500">Safe Inward Shift</div>
              <div className="font-mono tabular-nums font-semibold text-blue-700 mt-0.5">
                X {activePlan.dxIn >= 0 ? '+' : ''}
                {activePlan.dxIn.toFixed(3)}&quot; · Y {activePlan.dyIn >= 0 ? '+' : ''}
                {activePlan.dyIn.toFixed(3)}&quot;
              </div>
            </div>
          </div>

          {beforeOuterDetails.length > 0 && (
            <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1 px-1">
              {beforeOuterDetails.map((d, idx) => (
                <span key={`${d.edge}-${idx}`}>
                  <span className="font-semibold uppercase text-slate-800">{d.edge}:</span>{' '}
                  <span className="font-mono tabular-nums">
                    {d.measuredIn.toFixed(3)}&quot;
                  </span>{' '}
                  (req{' '}
                  <span className="font-mono tabular-nums">{d.requiredIn.toFixed(3)}&quot;</span>,
                  short by{' '}
                  <span className="font-mono tabular-nums text-red-700">
                    {d.violationIn.toFixed(3)}&quot;
                  </span>
                  ){d.text ? ` — “${d.text}”` : ''}
                </span>
              ))}
            </div>
          )}

          {/* Side-by-Side Before vs After Visual Canvas */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SinglePageCanvasPreview
              label={`Before Repair — Page ${activePlan.pageNumber}`}
              badgeText={`${beforePage?.violations.length ?? 0} violation(s)`}
              badgeTone="danger"
              pdfBytes={beforeBytes}
              pageNumber={activePlan.pageNumber}
              pageCount={beforeReport.pageCount}
              pageInfo={beforePage}
              config={config}
            />
            <SinglePageCanvasPreview
              label={`After Safe Inward Shift — Page ${activePlan.pageNumber}`}
              badgeText={
                pagePassesAfter
                  ? '0 violations (PASS)'
                  : `${afterPage?.violations.length ?? 0} remaining`
              }
              badgeTone={pagePassesAfter ? 'success' : 'danger'}
              pdfBytes={afterBytes}
              pageNumber={activePlan.pageNumber}
              pageCount={afterReport.pageCount}
              pageInfo={afterPage}
              config={config}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
          <span className="text-xs text-slate-500">
            Undo &amp; Reset to Original remain available after applying.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={onCancel}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={onConfirmApply}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md cursor-pointer"
            >
              Apply Safe Inward Repair ({plans.length} Page{plans.length === 1 ? '' : 's'})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
