import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Plus,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { formatDim } from '../lib/kdpRules';
import type {
  HeaderFooterOptions,
  KdpSpecConfig,
  PdfMetadataInfo,
  ValidationReport,
} from '../types/kdp';

interface PageEditorPanelProps {
  report: ValidationReport;
  config: KdpSpecConfig;
  currentPage: number;
  onJumpToPage: (page: number) => void;
  onResizeTrim: (fitMode: 'scale' | 'center') => void;
  onShiftGutter: (gutterIn: number, verticalIn: number) => void;
  onMovePage: (fromIndex: number, toIndex: number) => void;
  onRotatePage: (pageIndex: number, delta: 90 | -90 | 180) => void;
  onInsertBlankAfter: (pageIndex: number) => void;
  onDeletePage: (pageIndex: number) => void;
  onApplyHeaderFooter: (options: HeaderFooterOptions) => void;
  onUpdateMetadata: (meta: PdfMetadataInfo) => void;
  onNormalizeBoxes: () => void;
  isBusy: boolean;
}

type EditorSection = 'layout' | 'pages' | 'numbering' | 'metadata';

export function PageEditorPanel({
  report,
  config,
  currentPage,
  onJumpToPage,
  onResizeTrim,
  onShiftGutter,
  onMovePage,
  onRotatePage,
  onInsertBlankAfter,
  onDeletePage,
  onApplyHeaderFooter,
  onUpdateMetadata,
  onNormalizeBoxes,
  isBusy,
}: PageEditorPanelProps) {
  const [section, setSection] = useState<EditorSection>('layout');
  const [fitMode, setFitMode] = useState<'scale' | 'center'>('scale');
  const [gutterShiftIn, setGutterShiftIn] = useState<number>(0.2);
  const [verticalShiftIn, setVerticalShiftIn] = useState<number>(0);

  const [hfOptions, setHfOptions] = useState<HeaderFooterOptions>({
    addPageNumbers: true,
    pageNumberStartPage: 2,
    pageNumberPosition: 'bottom-outer',
    headerText: '',
    headerStartPage: 2,
    fontSize: 9.5,
    fontFamily: 'times',
    marginFromEdgeIn: 0.45,
  });

  const [metaForm, setMetaForm] = useState<PdfMetadataInfo>(report.metadata);

  useEffect(() => {
    setMetaForm(report.metadata);
  }, [report.metadata]);

  return (
    <aside className="w-96 xl:w-[430px] shrink-0 bg-white flex flex-col overflow-hidden">
      <div className="p-4 border-b border-slate-200 flex flex-col gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">PDF Print Editor</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Modify geometry, margins, page order, numbering, and metadata directly in the PDF.
          </p>
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              { id: 'layout', label: 'Margins' },
              { id: 'pages', label: 'Pages' },
              { id: 'numbering', label: 'Stamps' },
              { id: 'metadata', label: 'Meta' },
            ] as { id: EditorSection; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                section === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-6">
        {section === 'layout' && (
          <>
            <section className="flex flex-col gap-3">
              <h3 className="text-xs font-semibold text-slate-900">
                01. Resize Pages to Target KDP Trim
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Converts all {report.pageCount} page(s) to{' '}
                <span className="font-mono tabular-nums text-slate-800">
                  {formatDim(report.expectedFullWidthIn, config.unit)} ×{' '}
                  {formatDim(report.expectedFullHeightIn, config.unit)}
                </span>{' '}
                and writes aligned MediaBox, CropBox, and TrimBox dictionaries.
              </p>

              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setFitMode('scale')}
                  className={`py-1.5 px-2 text-xs font-medium rounded cursor-pointer ${
                    fitMode === 'scale'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Scale to Fit
                </button>
                <button
                  type="button"
                  onClick={() => setFitMode('center')}
                  className={`py-1.5 px-2 text-xs font-medium rounded cursor-pointer ${
                    fitMode === 'center'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Center (100%)
                </button>
              </div>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => onResizeTrim(fitMode)}
                className="w-full py-2 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md cursor-pointer"
              >
                Apply KDP Trim Resize
              </button>
            </section>

            <hr className="border-slate-200" />

            <section className="flex flex-col gap-3">
              <h3 className="text-xs font-semibold text-slate-900">
                02. Mirrored Gutter & Vertical Offset
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Positive gutter values push odd (recto) pages right and even (verso) pages left away from the binding spine.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="gutter-shift" className="block text-xs text-slate-600 mb-1">
                    Gutter Shift (in)
                  </label>
                  <input
                    id="gutter-shift"
                    type="number"
                    step="0.025"
                    min="-1"
                    max="1"
                    value={gutterShiftIn}
                    onChange={(e) => setGutterShiftIn(parseFloat(e.target.value) || 0)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="v-shift" className="block text-xs text-slate-600 mb-1">
                    Vertical Shift (in)
                  </label>
                  <input
                    id="v-shift"
                    type="number"
                    step="0.025"
                    min="-1"
                    max="1"
                    value={verticalShiftIn}
                    onChange={(e) => setVerticalShiftIn(parseFloat(e.target.value) || 0)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => onShiftGutter(gutterShiftIn, verticalShiftIn)}
                className="w-full py-2 px-4 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 disabled:opacity-50 rounded-md cursor-pointer"
              >
                Shift All Pages
              </button>
            </section>

            <hr className="border-slate-200" />

            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-slate-900">
                03. Print Box Normalization
              </h3>
              <p className="text-xs text-slate-500">
                Synchronizes CropBox and TrimBox to match MediaBox across every page.
              </p>
              <button
                type="button"
                disabled={isBusy}
                onClick={onNormalizeBoxes}
                className="w-full py-2 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 border border-slate-200 rounded-md cursor-pointer"
              >
                Normalize MediaBox / CropBox
              </button>
            </section>
          </>
        )}

        {section === 'pages' && (
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">
                Page Organizer ({report.pageCount} pages)
              </h3>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onInsertBlankAfter(currentPage - 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 border border-blue-200 rounded cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                Blank After p.{currentPage}
              </button>
            </div>

            <div className="border border-slate-200 rounded-md divide-y divide-slate-200">
              {report.pages.map((p, idx) => {
                const isSelected = p.pageNumber === currentPage;
                return (
                  <div
                    key={p.pageNumber}
                    className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                      isSelected ? 'bg-blue-50/70' : 'bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onJumpToPage(p.pageNumber)}
                      className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                    >
                      <span className="font-mono tabular-nums font-semibold text-slate-900 w-6">
                        {p.pageNumber}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 truncate">
                        {p.widthIn.toFixed(2)}"×{p.heightIn.toFixed(2)}"
                        {p.rotation !== 0 ? ` · ${p.rotation}°` : ''}
                        {p.isBlank ? ' · Blank' : ''}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy || idx === 0}
                        onClick={() => onMovePage(idx, idx - 1)}
                        aria-label={`Move page ${p.pageNumber} up`}
                        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || idx === report.pageCount - 1}
                        onClick={() => onMovePage(idx, idx + 1)}
                        aria-label={`Move page ${p.pageNumber} down`}
                        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRotatePage(idx, 90)}
                        aria-label={`Rotate page ${p.pageNumber} 90 degrees`}
                        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || report.pageCount <= 1}
                        onClick={() => onDeletePage(idx)}
                        aria-label={`Delete page ${p.pageNumber}`}
                        className="p-1 text-slate-500 hover:text-red-600 disabled:opacity-30 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {section === 'numbering' && (
          <section className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold text-slate-900">
              Stamp Page Numbers & Running Header
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Draws vector typography directly onto pages within KDP safe margins.
            </p>

            <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={hfOptions.addPageNumbers}
                onChange={(e) =>
                  setHfOptions((prev) => ({ ...prev, addPageNumbers: e.target.checked }))
                }
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Add Page Numbers</span>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="num-pos" className="block text-xs text-slate-600 mb-1">
                  Position
                </label>
                <select
                  id="num-pos"
                  value={hfOptions.pageNumberPosition}
                  onChange={(e) =>
                    setHfOptions((prev) => ({
                      ...prev,
                      pageNumberPosition: e.target.value as HeaderFooterOptions['pageNumberPosition'],
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                >
                  <option value="bottom-outer">Bottom Outer (Mirrored)</option>
                  <option value="bottom-center">Bottom Center</option>
                  <option value="top-outer">Top Outer (Mirrored)</option>
                </select>
              </div>
              <div>
                <label htmlFor="num-start" className="block text-xs text-slate-600 mb-1">
                  Start at Page
                </label>
                <input
                  id="num-start"
                  type="number"
                  min={1}
                  max={report.pageCount}
                  value={hfOptions.pageNumberStartPage}
                  onChange={(e) =>
                    setHfOptions((prev) => ({
                      ...prev,
                      pageNumberStartPage: Math.max(1, parseInt(e.target.value, 10) || 1),
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div>
              <label htmlFor="header-text" className="block text-xs text-slate-600 mb-1">
                Running Header Text (optional)
              </label>
              <input
                id="header-text"
                type="text"
                placeholder="e.g. THE CARTOGRAPHER'S NOTEBOOK"
                value={hfOptions.headerText}
                onChange={(e) =>
                  setHfOptions((prev) => ({ ...prev, headerText: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="hf-font" className="block text-xs text-slate-600 mb-1">
                  Font
                </label>
                <select
                  id="hf-font"
                  value={hfOptions.fontFamily}
                  onChange={(e) =>
                    setHfOptions((prev) => ({
                      ...prev,
                      fontFamily: e.target.value as HeaderFooterOptions['fontFamily'],
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                >
                  <option value="times">Times</option>
                  <option value="helvetica">Helvetica</option>
                  <option value="courier">Courier</option>
                </select>
              </div>
              <div>
                <label htmlFor="hf-size" className="block text-xs text-slate-600 mb-1">
                  Size (pt)
                </label>
                <input
                  id="hf-size"
                  type="number"
                  step="0.5"
                  min={7}
                  max={16}
                  value={hfOptions.fontSize}
                  onChange={(e) =>
                    setHfOptions((prev) => ({
                      ...prev,
                      fontSize: parseFloat(e.target.value) || 9.5,
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="hf-margin" className="block text-xs text-slate-600 mb-1">
                  Inset (in)
                </label>
                <input
                  id="hf-margin"
                  type="number"
                  step="0.05"
                  min={0.35}
                  max={1.25}
                  value={hfOptions.marginFromEdgeIn}
                  onChange={(e) =>
                    setHfOptions((prev) => ({
                      ...prev,
                      marginFromEdgeIn: parseFloat(e.target.value) || 0.45,
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={isBusy || (!hfOptions.addPageNumbers && !hfOptions.headerText.trim())}
              onClick={() => onApplyHeaderFooter(hfOptions)}
              className="w-full py-2 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md cursor-pointer"
            >
              Stamp Running Elements onto PDF
            </button>
          </section>
        )}

        {section === 'metadata' && (
          <section className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold text-slate-900">
              PDF Document Dictionary
            </h3>
            <div>
              <label htmlFor="meta-title" className="block text-xs text-slate-600 mb-1">
                Book Title
              </label>
              <input
                id="meta-title"
                type="text"
                value={metaForm.title}
                onChange={(e) => setMetaForm((m) => ({ ...m, title: e.target.value }))}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="meta-author" className="block text-xs text-slate-600 mb-1">
                Author
              </label>
              <input
                id="meta-author"
                type="text"
                value={metaForm.author}
                onChange={(e) => setMetaForm((m) => ({ ...m, author: e.target.value }))}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="meta-subject" className="block text-xs text-slate-600 mb-1">
                Subject / Edition
              </label>
              <input
                id="meta-subject"
                type="text"
                value={metaForm.subject}
                onChange={(e) => setMetaForm((m) => ({ ...m, subject: e.target.value }))}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="meta-creator" className="block text-xs text-slate-600 mb-1">
                Creator Application
              </label>
              <input
                id="meta-creator"
                type="text"
                value={metaForm.creator}
                onChange={(e) => setMetaForm((m) => ({ ...m, creator: e.target.value }))}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => onUpdateMetadata(metaForm)}
              className="w-full py-2 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md cursor-pointer"
            >
              Save PDF Metadata
            </button>
          </section>
        )}
      </div>
    </aside>
  );
}
