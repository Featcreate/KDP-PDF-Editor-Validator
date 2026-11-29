import { useCallback, useEffect, useRef, useState } from 'react';
import { FileUp, BookOpen, Layers, AlertCircle, CheckCircle2, X } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { SidebarSpecs } from './components/SidebarSpecs';
import { PdfCanvasViewer } from './components/PdfCanvasViewer';
import { PreflightPanel } from './components/PreflightPanel';
import { PageEditorPanel } from './components/PageEditorPanel';
import { CoverCalculatorView } from './components/CoverCalculatorView';
import { KdpSpecsView } from './components/KdpSpecsView';
import { MarginRepairModal } from './components/MarginRepairModal';
import {
  VALIDATION_REPORT_SCHEMA_VERSION,
  validatePdfDocument,
} from './lib/pdfValidator';
import {
  applyHeaderAndPageNumbers,
  deletePdfPage,
  generateSamplePdf,
  insertBlankPdfPage,
  movePdfPage,
  normalizePdfBoxes,
  padToMinimumPages,
  repairOuterTopBottomMargins,
  resizePagesToKdpTrim,
  rotatePdfPage,
  shiftPagesForGutter,
  updatePdfMetadata,
  type MarginRepairPagePlan,
} from './lib/pdfEditor';
import {
  KDP_PAPER_SPECS,
  detectClosestCoverTrim,
  detectClosestTrimPreset,
  getMinInsideMarginIn,
} from './lib/kdpRules';
import {
  clearSessionFromIndexedDb,
  loadSessionFromIndexedDb,
  saveSessionToIndexedDb,
} from './lib/sessionStorage';
import type {
  AutoFixAction,
  GuideVisibility,
  HeaderFooterOptions,
  KdpSpecConfig,
  PdfMetadataInfo,
  ValidationReport,
  WorkspaceTab,
} from './types/kdp';

const DEFAULT_CONFIG: KdpSpecConfig = {
  mode: 'interior',
  trimId: '6x9',
  customWidthIn: 6.0,
  customHeightIn: 9.0,
  bleed: false,
  paperType: 'cream',
  coverPageCount: 240,
  unit: 'in',
};

const DEFAULT_GUIDES: GuideVisibility = {
  trim: true,
  bleed: true,
  safeMargins: true,
  violations: true,
};

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isReportSchemaCurrent(report: ValidationReport | null): boolean {
  if (!report || report.reportSchemaVersion !== VALIDATION_REPORT_SCHEMA_VERSION) {
    return false;
  }
  for (const page of report.pages) {
    for (const v of page.violations) {
      if (
        typeof v.measuredDistanceIn !== 'number' ||
        typeof v.requiredDistanceIn !== 'number' ||
        typeof v.violationAmountIn !== 'number'
      ) {
        return false;
      }
    }
  }
  const outerCheck = report.checks.find((c) => c.id === 'outer-margins');
  if (outerCheck && outerCheck.status === 'fail') {
    if (!Array.isArray(outerCheck.marginDetails) || outerCheck.marginDetails.length === 0) {
      return false;
    }
  }
  return true;
}

export function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hasRestoredRef = useRef(false);
  const restoredSnapshotRef = useRef<{
    bytes: Uint8Array | null;
    name: string | null;
    config: KdpSpecConfig;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('preflight');
  const [config, setConfig] = useState<KdpSpecConfig>(DEFAULT_CONFIG);
  const [guides, setGuides] = useState<GuideVisibility>(DEFAULT_GUIDES);

  const [fileName, setFileName] = useState<string | null>(null);
  const [originalBytes, setOriginalBytes] = useState<Uint8Array | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [history, setHistory] = useState<Uint8Array[]>([]);

  const [report, setReport] = useState<ValidationReport | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [isRestoring, setIsRestoring] = useState<boolean>(true);
  const [isSavingSession, setIsSavingSession] = useState<boolean>(false);
  const [hasSavedSession, setHasSavedSession] = useState<boolean>(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [isClearModalOpen, setIsClearModalOpen] = useState<boolean>(false);
  const [marginRepairPreview, setMarginRepairPreview] = useState<{
    repairedBytes: Uint8Array;
    afterReport: ValidationReport;
    plans: MarginRepairPagePlan[];
    untouchedCount: number;
    summary: string;
  } | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const runValidation = useCallback(
    async (bytes: Uint8Array, name: string, spec: KdpSpecConfig) => {
      setIsBusy(true);
      try {
        const res = await validatePdfDocument(bytes, name, spec);
        setReport(res);
        setCurrentPage((prev) => Math.max(1, Math.min(prev, res.pageCount)));
      } catch (err) {
        setNotice({
          type: 'error',
          text: err instanceof Error ? err.message : 'Failed to analyze PDF document.',
        });
      } finally {
        setIsBusy(false);
      }
    },
    []
  );

  // Restore saved working session from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;

    async function restore() {
      const result = await loadSessionFromIndexedDb();
      if (cancelled) return;

      if (result.ok && result.session) {
        const s = result.session;
        const reportCurrent = isReportSchemaCurrent(s.report);
        if (s.pdfBytes && s.report && reportCurrent) {
          restoredSnapshotRef.current = {
            bytes: s.pdfBytes,
            name: s.fileName,
            config: s.config,
          };
        } else {
          restoredSnapshotRef.current = null;
        }
        setConfig(s.config);
        setGuides({ ...DEFAULT_GUIDES, ...s.guides });
        setActiveTab(s.activeTab);
        setCurrentPage(s.currentPage);
        setFileName(s.fileName);
        setOriginalBytes(s.originalBytes);
        setPdfBytes(s.pdfBytes);
        setHistory(s.history);
        setReport(reportCurrent ? s.report : null);
        setLastSavedAt(s.savedAt);
        setHasSavedSession(true);

        if (s.fileName) {
          setNotice({
            type: 'info',
            text: reportCurrent
              ? `Restored saved session for ${s.fileName}`
              : `Restored ${s.fileName} and refreshing preflight measurements…`,
          });
        }
      } else if (!result.ok && result.errorMessage) {
        setStorageWarning(result.errorMessage);
      }

      hasRestoredRef.current = true;
      setIsRestoring(false);
    }

    restore();
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-validate whenever spec configuration or active PDF changes (skipping exact restored snapshot)
  useEffect(() => {
    if (!hasRestoredRef.current) return;
    if (pdfBytes && fileName) {
      const snap = restoredSnapshotRef.current;
      if (
        snap &&
        snap.bytes === pdfBytes &&
        snap.name === fileName &&
        snap.config === config
      ) {
        return;
      }
      restoredSnapshotRef.current = null;
      runValidation(pdfBytes, fileName, config);
    }
  }, [pdfBytes, fileName, config, runValidation]);

  const persistCurrentSession = useCallback(
    async (explicit = false) => {
      setIsSavingSession(true);
      const res = await saveSessionToIndexedDb({
        activeTab,
        currentPage,
        config,
        guides,
        fileName,
        pdfBytes,
        originalBytes,
        history,
        report,
      });
      setIsSavingSession(false);

      if (res.ok) {
        setHasSavedSession(true);
        setLastSavedAt(res.savedAt ?? new Date().toISOString());
        setStorageWarning(res.trimmedHistory ? (res.message ?? null) : null);
        if (explicit) {
          setNotice({
            type: 'info',
            text: res.message ?? 'Session saved locally in browser storage.',
          });
        }
      } else {
        setStorageWarning(res.message ?? 'Unable to persist session locally.');
        if (explicit) {
          setNotice({
            type: 'error',
            text: res.message ?? 'Failed to save session locally. Document remains active in memory.',
          });
        }
      }
    },
    [activeTab, currentPage, config, guides, fileName, pdfBytes, originalBytes, history, report]
  );

  // Automatically persist active document, KDP settings, edits, and preflight report to IndexedDB
  useEffect(() => {
    if (!hasRestoredRef.current || isRestoring || isBusy) return;
    // Skip auto-saving if no PDF is loaded and no session was previously saved yet
    if (!pdfBytes && !hasSavedSession) return;
    // Avoid auto-saving an intermediate state where PDF is loaded but report hasn't finished computing
    if (pdfBytes && !report) return;

    // Do not immediately re-write the identical restored snapshot on mount
    const snap = restoredSnapshotRef.current;
    if (
      snap &&
      snap.bytes === pdfBytes &&
      snap.name === fileName &&
      snap.config === config &&
      history.length === 0
    ) {
      // Allow UI-only changes (currentPage, activeTab, guides) after restore to persist normally
    }

    persistCurrentSession(false);
  }, [
    isRestoring,
    isBusy,
    pdfBytes,
    originalBytes,
    history,
    fileName,
    config,
    guides,
    report,
    currentPage,
    activeTab,
    hasSavedSession,
    persistCurrentSession,
  ]);

  const loadNewPdfBytes = useCallback(
    async (bytes: Uint8Array, name: string, overrideConfig?: Partial<KdpSpecConfig>) => {
      setIsBusy(true);
      setNotice(null);
      restoredSnapshotRef.current = null;
      try {
        let nextConfig = { ...config, ...overrideConfig };
        if (!overrideConfig) {
          const initialReport = await validatePdfDocument(bytes, name, nextConfig);
          if (initialReport.pages.length > 0) {
            const p1 = initialReport.pages[0];
            if (p1.widthIn > p1.heightIn * 1.15 && initialReport.pageCount === 1) {
              const detectedCover = detectClosestCoverTrim(p1.widthIn, p1.heightIn);
              const isTarget85Square =
                detectedCover.trimId === '8.5x8.5' && detectedCover.estimatedSpineIn < 0.11;
              const paperType = isTarget85Square ? 'white' : nextConfig.paperType;
              const caliper = KDP_PAPER_SPECS[paperType].caliperInPerPage;
              const estPages = Math.max(
                24,
                Math.min(828, Math.round(detectedCover.estimatedSpineIn / caliper))
              );
              nextConfig = {
                ...nextConfig,
                mode: 'cover',
                trimId: detectedCover.trimId,
                customWidthIn: detectedCover.trimW,
                customHeightIn: detectedCover.trimH,
                paperType,
                coverPageCount: estPages,
                bleed: isTarget85Square ? false : nextConfig.bleed,
              };
            } else {
              const detected = detectClosestTrimPreset(p1.widthIn, p1.heightIn);
              nextConfig = {
                ...nextConfig,
                mode: 'interior',
                trimId: detected.trimId,
                bleed: detected.bleed,
                customWidthIn:
                  detected.trimId === 'custom' ? +p1.widthIn.toFixed(2) : nextConfig.customWidthIn,
                customHeightIn:
                  detected.trimId === 'custom' ? +p1.heightIn.toFixed(2) : nextConfig.customHeightIn,
              };
            }
          }
        }

        setConfig(nextConfig);
        setFileName(name);
        setOriginalBytes(bytes);
        setPdfBytes(bytes);
        setHistory([]);
        setReport(null);
        setCurrentPage(1);
        setActiveTab((prev) => (prev === 'cover-calc' || prev === 'specs' ? 'preflight' : prev));
      } catch (err) {
        setNotice({
          type: 'error',
          text: err instanceof Error ? err.message : 'Could not load PDF file.',
        });
      } finally {
        setIsBusy(false);
      }
    },
    [config]
  );

  const handleFileSelected = async (file: File | undefined | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setNotice({ type: 'error', text: 'Please select a valid .pdf file.' });
      return;
    }
    const buf = await file.arrayBuffer();
    await loadNewPdfBytes(new Uint8Array(buf), file.name);
  };

  const handleLoadSample = async (kind: 'interior-issues' | 'interior-clean' | 'cover-wrap') => {
    setIsBusy(true);
    try {
      const sample = await generateSamplePdf(kind, config);
      await loadNewPdfBytes(sample.bytes, sample.fileName, sample.recommendedConfig);
      setNotice({ type: 'info', text: `Loaded sample PDF: ${sample.fileName}` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate sample PDF.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleLoadFinalCoverAsset = async () => {
    setIsBusy(true);
    try {
      const response = await fetch('/assets/little-planet-gardeners-cover-kdp-300dpi.pdf');
      if (!response.ok) {
        throw new Error(`Could not fetch cover PDF (${response.status})`);
      }
      const buf = await response.arrayBuffer();
      await loadNewPdfBytes(new Uint8Array(buf), 'little-planet-gardeners-cover-kdp-300dpi.pdf', {
        mode: 'cover',
        trimId: '8.5x8.5',
        customWidthIn: 8.5,
        customHeightIn: 8.5,
        bleed: false,
        paperType: 'white',
        coverPageCount: 40,
      });
      setNotice({
        type: 'info',
        text: 'Loaded print-ready KDP Cover PDF (17.34008" × 8.75" @ 300 DPI, 8.5×8.5, 40p White).',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load print-ready cover PDF.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const applyPdfMutation = async (
    mutator: (current: Uint8Array) => Promise<{ bytes: Uint8Array; summary: string }>
  ) => {
    if (!pdfBytes) return;
    setIsBusy(true);
    setNotice(null);
    restoredSnapshotRef.current = null;
    try {
      const result = await mutator(pdfBytes);
      setHistory((prev) => [...prev.slice(-14), pdfBytes]);
      setPdfBytes(result.bytes);
      setNotice({ type: 'info', text: result.summary });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'PDF edit operation failed.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleAutoFix = async (action: AutoFixAction) => {
    if (!report || !pdfBytes) return;
    if (action === 'resize-trim-scale') {
      await applyPdfMutation((b) => resizePagesToKdpTrim(b, config, 'scale'));
    } else if (action === 'resize-trim-center') {
      await applyPdfMutation((b) => resizePagesToKdpTrim(b, config, 'center'));
    } else if (action === 'fix-gutter-shift') {
      const needed = getMinInsideMarginIn(report.pageCount);
      const shiftAmount = Math.max(0.15, +(needed - 0.15).toFixed(3));
      await applyPdfMutation((b) => shiftPagesForGutter(b, shiftAmount, 0));
    } else if (action === 'fix-outer-margins') {
      setIsBusy(true);
      setNotice(null);
      try {
        const repairRes = await repairOuterTopBottomMargins(pdfBytes, report);
        if (repairRes.repairedPages.length === 0) {
          setNotice({ type: 'info', text: repairRes.summary });
          return;
        }
        const afterReport = await validatePdfDocument(
          repairRes.bytes,
          fileName ?? 'document.pdf',
          config
        );
        setMarginRepairPreview({
          repairedBytes: repairRes.bytes,
          afterReport,
          plans: repairRes.repairedPages,
          untouchedCount: repairRes.untouchedCount,
          summary: repairRes.summary,
        });
      } catch (err) {
        setNotice({
          type: 'error',
          text: err instanceof Error ? err.message : 'Unable to prepare margin repair preview.',
        });
      } finally {
        setIsBusy(false);
      }
    } else if (action === 'pad-min-pages') {
      await applyPdfMutation((b) => padToMinimumPages(b, config, 24));
    } else if (action === 'normalize-boxes') {
      await applyPdfMutation((b) => normalizePdfBoxes(b));
    }
  };

  const handleConfirmMarginRepair = async () => {
    if (!marginRepairPreview) return;
    const preview = marginRepairPreview;
    setMarginRepairPreview(null);
    await applyPdfMutation(async () => ({
      bytes: preview.repairedBytes,
      summary: preview.summary,
    }));
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    restoredSnapshotRef.current = null;
    const previous = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setPdfBytes(previous);
    setNotice({ type: 'info', text: 'Reverted last PDF edit.' });
  };

  const handleResetOriginal = () => {
    if (!originalBytes) return;
    restoredSnapshotRef.current = null;
    setHistory([]);
    setPdfBytes(originalBytes);
    setCurrentPage(1);
    setNotice({ type: 'info', text: 'Restored original uploaded PDF.' });
  };

  const handleConfirmClearSession = async () => {
    setIsClearModalOpen(false);
    restoredSnapshotRef.current = null;
    const cleared = await clearSessionFromIndexedDb();
    setConfig(DEFAULT_CONFIG);
    setGuides(DEFAULT_GUIDES);
    setActiveTab('preflight');
    setFileName(null);
    setOriginalBytes(null);
    setPdfBytes(null);
    setHistory([]);
    setReport(null);
    setCurrentPage(1);
    setHasSavedSession(false);
    setLastSavedAt(null);
    setStorageWarning(cleared.ok ? null : (cleared.errorMessage ?? null));
    setNotice({
      type: cleared.ok ? 'info' : 'error',
      text: cleared.ok
        ? 'Cleared saved session and reset workspace.'
        : (cleared.errorMessage ?? 'Reset workspace, but browser storage could not be cleared.'),
    });
  };

  const handleExportPdf = () => {
    if (!pdfBytes || !fileName) return;
    const base = fileName.replace(/\.pdf$/i, '');
    const blob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
    downloadBlob(blob, `${base}-kdp-ready.pdf`);
    setNotice({ type: 'info', text: `Exported ${base}-kdp-ready.pdf` });
  };

  const handleExportReport = () => {
    if (!report) return;
    const base = report.fileName.replace(/\.pdf$/i, '');
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `${base}-kdp-preflight.json`);
  };

  const isModified = Boolean(originalBytes && pdfBytes && pdfBytes !== originalBytes);
  const showDocumentWorkspace = activeTab === 'preflight' || activeTab === 'editor';
  const canClearSession = Boolean(pdfBytes || hasSavedSession);

  return (
    <div className="h-screen flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          handleFileSelected(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        hasDocument={Boolean(pdfBytes)}
        onUploadClick={() => fileInputRef.current?.click()}
        onExportPdf={handleExportPdf}
        isBusy={isBusy || isRestoring}
      />

      {notice && (
        <div
          role="status"
          className={`shrink-0 px-6 py-2 border-b text-xs flex items-center justify-between gap-4 ${
            notice.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="p-0.5 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex">
        {showDocumentWorkspace && (
          <SidebarSpecs
            config={config}
            onChangeConfig={(patch) => setConfig((prev) => ({ ...prev, ...patch }))}
            guides={guides}
            onChangeGuides={(patch) => setGuides((prev) => ({ ...prev, ...patch }))}
            onUploadClick={() => fileInputRef.current?.click()}
            onLoadSample={handleLoadSample}
            onLoadFinalCover={handleLoadFinalCoverAsset}
            actualPageCount={report?.pageCount ?? null}
            fileName={fileName}
            isBusy={isBusy || isRestoring}
            onSaveSession={() => persistCurrentSession(true)}
            onRequestClearSession={() => setIsClearModalOpen(true)}
            isSavingSession={isSavingSession}
            lastSavedAt={lastSavedAt}
            storageWarning={storageWarning}
            canClearSession={canClearSession}
          />
        )}

        {activeTab === 'cover-calc' && (
          <CoverCalculatorView
            config={config}
            onChangeConfig={(patch) => setConfig((prev) => ({ ...prev, ...patch }))}
            onApplyToCoverValidator={() => {
              setConfig((prev) => ({ ...prev, mode: 'cover' }));
              setActiveTab('preflight');
            }}
            onGenerateCoverTemplate={() => handleLoadSample('cover-wrap')}
            onOpenFinalCover={handleLoadFinalCoverAsset}
            isBusy={isBusy}
          />
        )}

        {activeTab === 'specs' && (
          <KdpSpecsView
            activeTrimId={config.trimId}
            onSelectTrim={(trimId) => {
              setConfig((prev) => ({ ...prev, trimId }));
              setActiveTab('preflight');
            }}
          />
        )}

        {showDocumentWorkspace && isRestoring && (
          <main className="flex-1 flex items-center justify-center p-8 bg-slate-50">
            <div className="bg-white border border-slate-200 rounded-lg px-6 py-5 text-xs text-slate-600">
              Restoring local browser session…
            </div>
          </main>
        )}

        {showDocumentWorkspace && !isRestoring && !pdfBytes && (
          <main
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFileSelected(e.dataTransfer.files?.[0]);
            }}
            className={`flex-1 flex items-center justify-center p-8 transition-colors ${
              isDragging ? 'bg-blue-50/70' : 'bg-slate-50'
            }`}
          >
            <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg p-8 flex flex-col gap-6">
              <div className="flex flex-col gap-2">
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance">
                  Validate and fix print-ready Amazon KDP PDFs
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Inspect trim sizes, bleed boxes, alternating recto/verso binding gutters, page count rules, and back-cover barcode zones locally in your browser—then resize, shift margins, reorder pages, and export a clean KDP PDF.
                </p>
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`border border-dashed rounded-md p-8 flex flex-col items-center justify-center text-center gap-2 cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50'
                }`}
              >
                <FileUp className="w-6 h-6 text-slate-500" aria-hidden="true" />
                <span className="text-sm font-semibold text-slate-900">
                  Drop a PDF manuscript or cover here, or click to browse
                </span>
                <span className="text-xs text-slate-500">
                  All parsing, geometry inspection, editing, and IndexedDB session storage run locally in your browser
                </span>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Or load a built-in KDP test document
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleLoadSample('interior-issues')}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                    <span>6×9 Draft Manuscript (With Issues)</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleLoadSample('cover-wrap')}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                  >
                    <Layers className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                    <span>6×9 Full Cover Wrap (240p)</span>
                  </button>
                </div>
              </div>
            </div>
          </main>
        )}

        {showDocumentWorkspace && !isRestoring && pdfBytes && report && (
          <>
            <PdfCanvasViewer
              pdfBytes={pdfBytes}
              report={report}
              config={config}
              guides={guides}
              currentPage={currentPage}
              onPageChange={setCurrentPage}
              canUndo={history.length > 0}
              onUndo={handleUndo}
              onResetOriginal={handleResetOriginal}
              isModified={isModified}
            />

            {activeTab === 'preflight' ? (
              <PreflightPanel
                report={report}
                config={config}
                currentPage={currentPage}
                onJumpToPage={setCurrentPage}
                onAutoFix={handleAutoFix}
                onExportReport={handleExportReport}
                onRevalidate={() => {
                  if (pdfBytes && fileName) {
                    runValidation(pdfBytes, fileName, config);
                  }
                }}
                isBusy={isBusy}
              />
            ) : (
              <PageEditorPanel
                report={report}
                config={config}
                currentPage={currentPage}
                onJumpToPage={setCurrentPage}
                onResizeTrim={(fitMode) =>
                  applyPdfMutation((b) => resizePagesToKdpTrim(b, config, fitMode))
                }
                onShiftGutter={(g, v) =>
                  applyPdfMutation((b) => shiftPagesForGutter(b, g, v))
                }
                onMovePage={(fromIdx, toIdx) =>
                  applyPdfMutation(async (b) => {
                    const res = await movePdfPage(b, fromIdx, toIdx);
                    setCurrentPage(toIdx + 1);
                    return res;
                  })
                }
                onRotatePage={(idx, delta) =>
                  applyPdfMutation((b) => rotatePdfPage(b, idx, delta))
                }
                onInsertBlankAfter={(idx) =>
                  applyPdfMutation(async (b) => {
                    const res = await insertBlankPdfPage(b, idx + 1, config);
                    setCurrentPage(idx + 2);
                    return res;
                  })
                }
                onDeletePage={(idx) =>
                  applyPdfMutation(async (b) => {
                    const res = await deletePdfPage(b, idx);
                    setCurrentPage(Math.max(1, idx));
                    return res;
                  })
                }
                onApplyHeaderFooter={(opts: HeaderFooterOptions) =>
                  applyPdfMutation((b) => applyHeaderAndPageNumbers(b, opts))
                }
                onUpdateMetadata={(meta: PdfMetadataInfo) =>
                  applyPdfMutation((b) => updatePdfMetadata(b, meta))
                }
                onNormalizeBoxes={() => applyPdfMutation((b) => normalizePdfBoxes(b))}
                isBusy={isBusy}
              />
            )}
          </>
        )}
      </div>

      {/* Clear Session Confirmation Dialog */}
      {isClearModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-6 flex flex-col gap-4 shadow-lg">
            <h2 id="clear-modal-title" className="text-base font-semibold text-slate-900">
              Clear saved browser session?
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will delete the saved PDF file, preflight report, page edits, undo history, and KDP target settings from local IndexedDB storage and reset the workspace. Export your edited PDF first if you want to keep a copy.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsClearModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmClearSession}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer"
              >
                Clear Session
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Before/After Margin Repair Preview Modal */}
      {marginRepairPreview && pdfBytes && report && (
        <MarginRepairModal
          beforeBytes={pdfBytes}
          afterBytes={marginRepairPreview.repairedBytes}
          beforeReport={report}
          afterReport={marginRepairPreview.afterReport}
          plans={marginRepairPreview.plans}
          untouchedCount={marginRepairPreview.untouchedCount}
          config={config}
          isBusy={isBusy}
          onCancel={() => setMarginRepairPreview(null)}
          onConfirmApply={handleConfirmMarginRepair}
        />
      )}
    </div>
  );
}

export default App;
