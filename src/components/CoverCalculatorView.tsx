import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FilePlus2,
  Info,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  KDP_BLEED_IN,
  KDP_PAPER_SPECS,
  KDP_TRIM_PRESETS,
  calculateKdpCoverBreakdown,
  formatDim,
} from '../lib/kdpRules';
import { generateSamplePdf } from '../lib/pdfEditor';
import { validatePdfDocument } from '../lib/pdfValidator';
import type { KdpPaperType, KdpSpecConfig, ValidationReport } from '../types/kdp';

interface CoverCalculatorViewProps {
  config: KdpSpecConfig;
  onChangeConfig: (patch: Partial<KdpSpecConfig>) => void;
  onApplyToCoverValidator: () => void;
  onGenerateCoverTemplate: () => void;
  onOpenFinalCover?: () => void;
  isBusy: boolean;
}

export function CoverCalculatorView({
  config,
  onChangeConfig,
  onApplyToCoverValidator,
  onGenerateCoverTemplate,
  onOpenFinalCover,
  isBusy,
}: CoverCalculatorViewProps) {
  const breakdown = calculateKdpCoverBreakdown(config);
  const paperSpec = KDP_PAPER_SPECS[config.paperType];

  const [validationState, setValidationState] = useState<{
    isRunning: boolean;
    report: ValidationReport | null;
    error: string | null;
  }>({
    isRunning: false,
    report: null,
    error: null,
  });

  // Dynamically generate and validate a wrap-around PDF for the active calculator settings
  useEffect(() => {
    let cancelled = false;

    async function runDynamicCoverValidation() {
      setValidationState((prev) => ({ ...prev, isRunning: true, error: null }));
      try {
        const coverSpec: KdpSpecConfig = { ...config, mode: 'cover' };
        const generated = await generateSamplePdf('cover-wrap', coverSpec);
        if (cancelled) return;
        const report = await validatePdfDocument(generated.bytes, generated.fileName, coverSpec);
        if (cancelled) return;
        setValidationState({ isRunning: false, report, error: null });
      } catch (err) {
        if (cancelled) return;
        setValidationState({
          isRunning: false,
          report: null,
          error: err instanceof Error ? err.message : 'Cover geometry validation failed.',
        });
      }
    }

    runDynamicCoverValidation();
    return () => {
      cancelled = true;
    };
  }, [
    config.trimId,
    config.customWidthIn,
    config.customHeightIn,
    config.paperType,
    config.coverPageCount,
    config.bleed,
    config.unit,
  ]);

  const applyTargetBookPreset = () => {
    onChangeConfig({
      trimId: '8.5x8.5',
      customWidthIn: 8.5,
      customHeightIn: 8.5,
      paperType: 'white',
      coverPageCount: 40,
      bleed: false,
    });
  };

  const isTargetPresetActive =
    config.trimId === '8.5x8.5' &&
    config.paperType === 'white' &&
    config.coverPageCount === 40 &&
    config.bleed === false;

  // Proportional SVG dimensions scaled to viewBox width 640
  const svgScale = 640 / breakdown.fullCoverWidthIn;
  const svgW = breakdown.fullCoverWidthIn * svgScale;
  const svgH = breakdown.fullCoverHeightIn * svgScale;
  const bleedPx = KDP_BLEED_IN * svgScale;
  const trimWPx = breakdown.trimWidthIn * svgScale;
  const spinePx = breakdown.spineWidthIn * svgScale;

  const validatedPage = validationState.report?.pages[0];

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-8">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              KDP Cover &amp; Spine Calculator
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Compute full-wrap paperback cover dimensions, spine thickness, interior vs. cover bleed separation, and live PDF geometry validation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={applyTargetBookPreset}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                isTargetPresetActive
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              Target: 8.5×8.5 · 40p White (No Interior Bleed)
            </button>
            <button
              type="button"
              onClick={onApplyToCoverValidator}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Use in Cover Preflight
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={onGenerateCoverTemplate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
              Generate &amp; Open Cover PDF ({breakdown.trimWidthIn}×{breakdown.trimHeightIn}, {breakdown.pageCount}p)
            </button>
            {onOpenFinalCover && (
              <button
                type="button"
                disabled={isBusy}
                onClick={onOpenFinalCover}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Inspect Print Cover (300 DPI PDF)
              </button>
            )}
            <a
              href="/assets/little-planet-gardeners-cover-kdp-300dpi.pdf"
              download="little-planet-gardeners-cover-kdp-300dpi.pdf"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download 300 DPI Cover PDF
            </a>
          </div>
        </div>

        {/* Inputs Row */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div>
            <label htmlFor="calc-trim" className="block text-xs font-medium text-slate-700 mb-1.5">
              Interior Trim Size
            </label>
            <select
              id="calc-trim"
              value={config.trimId}
              onChange={(e) => onChangeConfig({ trimId: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
            >
              {KDP_TRIM_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom Trim Size</option>
            </select>
          </div>

          <div>
            <label htmlFor="calc-paper" className="block text-xs font-medium text-slate-700 mb-1.5">
              Interior Ink &amp; Paper Type
            </label>
            <select
              id="calc-paper"
              value={config.paperType}
              onChange={(e) => onChangeConfig({ paperType: e.target.value as KdpPaperType })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
            >
              {Object.values(KDP_PAPER_SPECS).map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.label} ({spec.caliperInPerPage}&quot; / page)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="calc-pages" className="block text-xs font-medium text-slate-700 mb-1.5">
              Interior Page Count (24–{paperSpec.maxPages})
            </label>
            <input
              id="calc-pages"
              type="number"
              min={24}
              max={paperSpec.maxPages}
              value={config.coverPageCount}
              onChange={(e) =>
                onChangeConfig({
                  coverPageCount: Math.max(
                    24,
                    Math.min(paperSpec.maxPages, parseInt(e.target.value, 10) || 24)
                  ),
                })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Interior Bleed Setting
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => onChangeConfig({ bleed: false })}
                className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  !config.bleed
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                No Bleed
              </button>
              <button
                type="button"
                onClick={() => onChangeConfig({ bleed: true })}
                className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  config.bleed
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bleed (+0.125&quot;)
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Cover still requires 0.125&quot; outer bleed even when interior is No Bleed.
            </p>
          </div>
        </div>

        {/* Component Breakdown Grid */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
              Calculated Full-Wrap Cover &amp; Interior Dimensions
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {breakdown.paperLabel} · {breakdown.pageCount} pages
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs text-slate-500">Full-Wrap Cover</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 mt-1">
                {formatDim(breakdown.fullCoverWidthIn, config.unit)} ×{' '}
                {formatDim(breakdown.fullCoverHeightIn, config.unit)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                {breakdown.fullCoverWidthIn.toFixed(5)}&quot; exact W
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">Back Cover Trim</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 mt-1">
                {formatDim(breakdown.backCoverWidthIn, config.unit)} ×{' '}
                {formatDim(breakdown.backCoverHeightIn, config.unit)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Left panel trim</div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">Spine Width</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 mt-1">
                {formatDim(breakdown.spineWidthIn, config.unit)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                {breakdown.spineTextAllowed
                  ? `Text max ${formatDim(breakdown.spineTextSafeWidthIn, config.unit)}`
                  : 'No spine text (< 79p)'}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">Front Cover Trim</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 mt-1">
                {formatDim(breakdown.frontCoverWidthIn, config.unit)} ×{' '}
                {formatDim(breakdown.frontCoverHeightIn, config.unit)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Right panel trim</div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">Cover Outer Bleed</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-rose-700 mt-1">
                {formatDim(breakdown.coverOuterBleedIn, config.unit)} all sides
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Required on all 4 edges
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">Interior Page Size</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 mt-1">
                {formatDim(breakdown.interiorWidthIn, config.unit)} ×{' '}
                {formatDim(breakdown.interiorHeightIn, config.unit)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {breakdown.interiorBleed ? 'Interior: Bleed (+0.125")' : 'Interior: No Bleed'}
              </div>
            </div>
          </div>
        </div>

        {/* Visual Blueprint */}
        <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col items-center gap-4">
          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>Proportional Full-Wrap Cover Schematic</span>
            <span className="font-mono tabular-nums">
              Bleed ({formatDim(KDP_BLEED_IN, config.unit)}) + Back ({formatDim(breakdown.backCoverWidthIn, config.unit)}) + Spine ({formatDim(breakdown.spineWidthIn, config.unit)}) + Front ({formatDim(breakdown.frontCoverWidthIn, config.unit)}) + Bleed ({formatDim(KDP_BLEED_IN, config.unit)})
            </span>
          </div>

          <svg
            viewBox={`0 0 ${svgW + 40} ${svgH + 40}`}
            className="w-full max-w-3xl h-auto"
            role="img"
            aria-label="KDP Cover Wrap Blueprint"
          >
            <g transform="translate(20, 20)">
              {/* Full bleed sheet */}
              <rect
                x={0}
                y={0}
                width={svgW}
                height={svgH}
                fill="#f8fafc"
                stroke="#e11d48"
                strokeWidth={1.25}
                strokeDasharray="5 3"
              />
              {/* Back Cover Trim */}
              <rect
                x={bleedPx}
                y={bleedPx}
                width={trimWPx}
                height={svgH - bleedPx * 2}
                fill="#ffffff"
                stroke="#0284c7"
                strokeWidth={1}
              />
              {/* Spine */}
              <rect
                x={bleedPx + trimWPx}
                y={bleedPx}
                width={spinePx}
                height={svgH - bleedPx * 2}
                fill="#eff6ff"
                stroke="#2563eb"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              {/* Front Cover Trim */}
              <rect
                x={bleedPx + trimWPx + spinePx}
                y={bleedPx}
                width={trimWPx}
                height={svgH - bleedPx * 2}
                fill="#ffffff"
                stroke="#0284c7"
                strokeWidth={1}
              />
              {/* ISBN Barcode Box */}
              <rect
                x={bleedPx + trimWPx - 2.25 * svgScale}
                y={svgH - bleedPx - 1.45 * svgScale}
                width={2.0 * svgScale}
                height={1.2 * svgScale}
                fill="#fef3c7"
                stroke="#d97706"
                strokeWidth={1}
              />
              <text
                x={bleedPx + trimWPx - 1.25 * svgScale}
                y={svgH - bleedPx - 0.8 * svgScale}
                textAnchor="middle"
                fontSize={10}
                fill="#92400e"
                fontFamily="JetBrains Mono, monospace"
              >
                ISBN 2.0&quot; × 1.2&quot;
              </text>

              <text
                x={bleedPx + trimWPx / 2}
                y={svgH / 2}
                textAnchor="middle"
                fontSize={12}
                fontWeight="600"
                fill="#475569"
              >
                BACK COVER
              </text>
              <text
                x={bleedPx + trimWPx + spinePx + trimWPx / 2}
                y={svgH / 2}
                textAnchor="middle"
                fontSize={12}
                fontWeight="600"
                fill="#0f172a"
              >
                FRONT COVER
              </text>
            </g>
          </svg>
        </div>

        {/* Dynamic PDF Geometry Validation Results & Calculation Assumptions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Dynamic PDF Geometry Validation
              </h2>
              {validationState.isRunning ? (
                <span className="text-xs text-slate-500">Validating…</span>
              ) : validationState.report ? (
                <span className="text-xs font-mono tabular-nums text-slate-700">
                  {validationState.report.passCount} passed · {validationState.report.warnCount} warn · {validationState.report.failCount} fail
                </span>
              ) : null}
            </div>

            {validationState.error ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-700">
                {validationState.error}
              </div>
            ) : validationState.report && validatedPage ? (
              <>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">Validated PDF File</div>
                    <div className="font-mono font-medium text-slate-900 truncate mt-0.5">
                      {validationState.report.fileName}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Measured MediaBox</div>
                    <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                      {validatedPage.widthIn.toFixed(3)}&quot; × {validatedPage.heightIn.toFixed(3)}&quot; ({validatedPage.widthPt.toFixed(1)} × {validatedPage.heightPt.toFixed(1)} pt)
                    </div>
                  </div>
                </div>

                <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                  {validationState.report.checks
                    .filter((c) =>
                      [
                        'cover-page-count',
                        'trim-dimensions',
                        'page-boxes',
                        'cover-barcode-zone',
                        'cover-safe-margins',
                      ].includes(c.id)
                    )
                    .map((chk) => (
                      <li key={chk.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{chk.title}</div>
                          <div className="text-slate-600 mt-0.5">{chk.summary}</div>
                        </div>
                        {chk.status === 'pass' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            PASS
                          </span>
                        ) : chk.status === 'warn' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700 shrink-0">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            WARN
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700 shrink-0">
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            FAIL
                          </span>
                        )}
                      </li>
                    ))}
                </ul>
              </>
            ) : null}
          </section>

          <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Calculation Assumptions &amp; Scope
              </h2>
            </div>
            <ul className="flex flex-col gap-2 text-xs text-slate-600 leading-relaxed list-disc pl-4">
              {breakdown.assumptions.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
