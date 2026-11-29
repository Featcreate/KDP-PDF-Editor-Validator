import { BookOpen, FileText, Layers, Save, Trash2, Upload } from 'lucide-react';
import {
  KDP_PAPER_SPECS,
  KDP_TRIM_PRESETS,
  formatDim,
  getExpectedFullDimensionsIn,
  getMinInsideMarginIn,
} from '../lib/kdpRules';
import type {
  GuideVisibility,
  KdpPaperType,
  KdpSpecConfig,
  MeasurementUnit,
} from '../types/kdp';

interface SidebarSpecsProps {
  config: KdpSpecConfig;
  onChangeConfig: (patch: Partial<KdpSpecConfig>) => void;
  guides: GuideVisibility;
  onChangeGuides: (patch: Partial<GuideVisibility>) => void;
  onUploadClick: () => void;
  onLoadSample: (kind: 'interior-issues' | 'interior-clean' | 'cover-wrap') => void;
  onLoadFinalCover?: () => void;
  actualPageCount: number | null;
  fileName: string | null;
  isBusy: boolean;
  onSaveSession: () => void;
  onRequestClearSession: () => void;
  isSavingSession: boolean;
  lastSavedAt: string | null;
  storageWarning: string | null;
  canClearSession: boolean;
}

function formatSavedTime(iso: string | null): string {
  if (!iso) return 'Not saved';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Saved locally';
  return `Saved ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}

export function SidebarSpecs({
  config,
  onChangeConfig,
  guides,
  onChangeGuides,
  onUploadClick,
  onLoadSample,
  onLoadFinalCover,
  actualPageCount,
  fileName,
  isBusy,
  onSaveSession,
  onRequestClearSession,
  isSavingSession,
  lastSavedAt,
  storageWarning,
  canClearSession,
}: SidebarSpecsProps) {
  const pageCountForMath =
    config.mode === 'cover' ? config.coverPageCount : (actualPageCount ?? config.coverPageCount);
  const expected = getExpectedFullDimensionsIn(config, actualPageCount ?? undefined);
  const minGutter = getMinInsideMarginIn(pageCountForMath);

  return (
    <aside className="w-72 shrink-0 bg-white border-r border-slate-200 overflow-y-auto p-4 flex flex-col gap-5">
      <section aria-labelledby="session-heading" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="session-heading" className="text-xs font-semibold text-slate-900 tracking-wide">
            Local Session
          </h2>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
            {isSavingSession ? 'Saving…' : formatSavedTime(lastSavedAt)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={isBusy || isSavingSession}
            onClick={onSaveSession}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
            Save Session
          </button>
          <button
            type="button"
            disabled={isBusy || !canClearSession}
            onClick={onRequestClearSession}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 disabled:opacity-40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Clear Session
          </button>
        </div>

        {storageWarning && (
          <p className="text-[11px] text-amber-700 leading-snug">
            {storageWarning}
          </p>
        )}
      </section>

      <hr className="border-slate-200" />

      <section aria-labelledby="source-heading" className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 id="source-heading" className="text-xs font-semibold text-slate-900 tracking-wide">
            Source Document
          </h2>
          {fileName && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onUploadClick}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap shrink-0"
            >
              Replace PDF
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={onUploadClick}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
          Open Local PDF File
        </button>

        <div className="flex flex-col gap-1.5 pt-1">
          <span className="text-xs text-slate-500">Test with generated KDP samples</span>
          <div className="grid grid-cols-1 gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onLoadSample('interior-issues')}
              className="flex items-center gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 border border-slate-200 rounded transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
              <span className="truncate">6×9 Draft (With Issues)</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onLoadSample('interior-clean')}
              className="flex items-center gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 border border-slate-200 rounded transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
              <span className="truncate">6×9 Clean Ready (24p)</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onLoadSample('cover-wrap')}
              className="flex items-center gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 border border-slate-200 rounded transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
              <span className="truncate">6×9 Full Cover Wrap</span>
            </button>
            {onLoadFinalCover && (
              <button
                type="button"
                disabled={isBusy}
                onClick={onLoadFinalCover}
                className="flex items-center gap-2 px-2.5 py-1.5 text-left text-xs font-medium text-blue-800 bg-blue-50/70 hover:bg-blue-100/80 border border-blue-200 rounded transition-colors cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                <span className="truncate">8.5×8.5 Cover (300 DPI PDF)</span>
              </button>
            )}
          </div>
        </div>
      </section>

      <hr className="border-slate-200" />

      <section aria-labelledby="spec-heading" className="flex flex-col gap-3">
        <h2 id="spec-heading" className="text-xs font-semibold text-slate-900 tracking-wide">
          KDP Print Target
        </h2>

        <div>
          <span className="block text-xs text-slate-600 mb-1.5">Document Type</span>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => onChangeConfig({ mode: 'interior' })}
              className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                config.mode === 'interior'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Interior
            </button>
            <button
              type="button"
              onClick={() => onChangeConfig({ mode: 'cover' })}
              className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                config.mode === 'cover'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cover Wrap
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="trim-select" className="block text-xs text-slate-600 mb-1">
            Trim Size
          </label>
          <select
            id="trim-select"
            value={config.trimId}
            onChange={(e) => onChangeConfig({ trimId: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
          >
            {KDP_TRIM_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
                {preset.isPopular ? ' (Popular)' : ''}
              </option>
            ))}
            <option value="custom">Custom Trim Size</option>
          </select>
        </div>

        {config.trimId === 'custom' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="custom-w" className="block text-xs text-slate-600 mb-1">
                Width (in)
              </label>
              <input
                id="custom-w"
                type="number"
                step="0.05"
                min="4"
                max="12"
                value={config.customWidthIn}
                onChange={(e) =>
                  onChangeConfig({ customWidthIn: parseFloat(e.target.value) || 6 })
                }
                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="custom-h" className="block text-xs text-slate-600 mb-1">
                Height (in)
              </label>
              <input
                id="custom-h"
                type="number"
                step="0.05"
                min="6"
                max="14"
                value={config.customHeightIn}
                onChange={(e) =>
                  onChangeConfig({ customHeightIn: parseFloat(e.target.value) || 9 })
                }
                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
              />
            </div>
          </div>
        )}

        {config.mode === 'interior' ? (
          <div>
            <span className="block text-xs text-slate-600 mb-1.5">Bleed Setting</span>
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
                Bleed (+0.125")
              </button>
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="cover-pages" className="block text-xs text-slate-600 mb-1">
              Interior Page Count (Spine Math)
            </label>
            <input
              id="cover-pages"
              type="number"
              min="24"
              max="828"
              value={config.coverPageCount}
              onChange={(e) =>
                onChangeConfig({
                  coverPageCount: Math.max(24, Math.min(828, parseInt(e.target.value, 10) || 24)),
                })
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
            />
          </div>
        )}

        <div>
          <label htmlFor="paper-select" className="block text-xs text-slate-600 mb-1">
            Paper Stock
          </label>
          <select
            id="paper-select"
            value={config.paperType}
            onChange={(e) =>
              onChangeConfig({ paperType: e.target.value as KdpPaperType })
            }
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
          >
            {Object.values(KDP_PAPER_SPECS).map((spec) => (
              <option key={spec.id} value={spec.id}>
                {spec.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-slate-600">Display Units</span>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded">
            {(['in', 'mm', 'pt'] as MeasurementUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => onChangeConfig({ unit: u })}
                className={`px-2 py-0.5 text-xs font-mono rounded transition-colors cursor-pointer ${
                  config.unit === u
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>
      </section>

      <hr className="border-slate-200" />

      <section aria-labelledby="target-math-heading" className="flex flex-col gap-2">
        <h2 id="target-math-heading" className="text-xs font-semibold text-slate-900 tracking-wide">
          Required Geometry
        </h2>
        <dl className="grid grid-cols-1 gap-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500">Full Page Size</dt>
            <dd className="font-mono tabular-nums text-slate-900 font-medium">
              {formatDim(expected.fullW, config.unit)} × {formatDim(expected.fullH, config.unit)}
            </dd>
          </div>
          {config.mode === 'interior' ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Min Gutter Margin</dt>
                <dd className="font-mono tabular-nums text-slate-900 font-medium">
                  {formatDim(minGutter, config.unit)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Est. Book Spine</dt>
                <dd className="font-mono tabular-nums text-slate-700">
                  {formatDim(expected.spineW, config.unit)}
                </dd>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Back / Front Trim</dt>
                <dd className="font-mono tabular-nums text-slate-900 font-medium">
                  {formatDim(expected.trimW, config.unit)} × {formatDim(expected.trimH, config.unit)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Spine Width</dt>
                <dd className="font-mono tabular-nums text-slate-900 font-medium">
                  {formatDim(expected.spineW, config.unit)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Cover Outer Bleed</dt>
                <dd className="font-mono tabular-nums text-slate-900 font-medium">
                  {formatDim(0.125, config.unit)} all sides
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Interior Bleed</dt>
                <dd className="font-mono tabular-nums text-slate-700">
                  {config.bleed ? 'Bleed (+0.125")' : 'No Bleed'}
                </dd>
              </div>
            </>
          )}
        </dl>
      </section>

      <hr className="border-slate-200" />

      <section aria-labelledby="guides-heading" className="flex flex-col gap-2">
        <h2 id="guides-heading" className="text-xs font-semibold text-slate-900 tracking-wide">
          Canvas Print Guides
        </h2>
        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={guides.trim}
            onChange={(e) => onChangeGuides({ trim: e.target.checked })}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          <span>Trim Line</span>
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={guides.bleed}
            onChange={(e) => onChangeGuides({ bleed: e.target.checked })}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          <span>Bleed Edge (0.125")</span>
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={guides.safeMargins}
            onChange={(e) => onChangeGuides({ safeMargins: e.target.checked })}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          <span>Safe Zone & Gutter</span>
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={guides.violations}
            onChange={(e) => onChangeGuides({ violations: e.target.checked })}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          <span>Violation Highlights</span>
        </label>
      </section>
    </aside>
  );
}
