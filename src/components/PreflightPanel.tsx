import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  Wrench,
  XCircle,
} from 'lucide-react';
import { formatBytes, formatDim } from '../lib/kdpRules';
import type {
  AutoFixAction,
  KdpSpecConfig,
  ValidationCheck,
  ValidationReport,
} from '../types/kdp';

interface PreflightPanelProps {
  report: ValidationReport;
  config: KdpSpecConfig;
  currentPage: number;
  onJumpToPage: (page: number) => void;
  onAutoFix: (action: AutoFixAction) => void;
  onExportReport: () => void;
  onRevalidate?: () => void;
  isBusy: boolean;
}

type CheckFilter = 'all' | 'issues' | 'passed';

export function PreflightPanel({
  report,
  config,
  currentPage,
  onJumpToPage,
  onAutoFix,
  onExportReport,
  onRevalidate,
  isBusy,
}: PreflightPanelProps) {
  const [filter, setFilter] = useState<CheckFilter>('all');
  const [subView, setSubView] = useState<'checks' | 'pages'>('checks');

  const filteredChecks = report.checks.filter((c) => {
    if (filter === 'issues') return c.status === 'fail' || c.status === 'warn';
    if (filter === 'passed') return c.status === 'pass';
    return true;
  });

  const renderStatus = (check: ValidationCheck) => {
    if (check.status === 'pass') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          PASS
        </span>
      );
    }
    if (check.status === 'warn') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          WARN
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 shrink-0">
        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
        FAIL
      </span>
    );
  };

  return (
    <aside className="w-96 xl:w-[430px] shrink-0 bg-white flex flex-col overflow-hidden">
      {/* Header Summary */}
      <div className="p-4 border-b border-slate-200 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {report.fileName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {report.pageCount} pages · {formatBytes(report.fileSizeBytes)}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onRevalidate && (
              <button
                type="button"
                disabled={isBusy}
                onClick={onRevalidate}
                title="Re-run preflight checks"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 border border-slate-200 rounded-md cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Re-run
              </button>
            )}
            <button
              type="button"
              onClick={onExportReport}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 border border-slate-200 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Report JSON
            </button>
          </div>
        </div>

        {/* Unboxed Status Metrics */}
        <div className="flex items-center gap-3 text-xs font-medium tabular-nums">
          <span className="text-emerald-700">{report.passCount} Passed</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="text-amber-700">{report.warnCount} Warnings</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="text-red-700">{report.failCount} Errors</span>
        </div>

        {/* Sub-view Switch & Filter */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setSubView('checks')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'checks'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Preflight Checks
            </button>
            <button
              type="button"
              onClick={() => setSubView('pages')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'pages'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Page Table
            </button>
          </div>

          {subView === 'checks' && (
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              {(['all', 'issues', 'passed'] as CheckFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`px-2 py-1 text-xs font-medium rounded capitalize transition-colors cursor-pointer whitespace-nowrap ${
                    filter === f
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Scrollable Results */}
      <div className="flex-1 overflow-y-auto">
        {subView === 'checks' ? (
          <div className="divide-y divide-slate-200">
            {filteredChecks.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No checks match the selected filter.
              </div>
            ) : (
              filteredChecks.map((check) => (
                <div key={check.id} className="p-4 flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-xs font-semibold text-slate-900">
                      {check.title}
                    </h3>
                    {renderStatus(check)}
                  </div>

                  <p className="text-xs font-medium text-slate-700">
                    {check.summary}
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {check.detail}
                  </p>

                  {check.marginDetails && check.marginDetails.length > 0 && (
                    <div className="mt-1 border border-red-200 bg-red-50/40 rounded-md overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-red-200/80 bg-red-50/90 text-[11px] font-semibold text-slate-700">
                              <th className="py-1.5 px-2">Page</th>
                              <th className="py-1.5 px-2">Edge</th>
                              <th className="py-1.5 px-2 text-right">Measured</th>
                              <th className="py-1.5 px-2 text-right">Req. Min</th>
                              <th className="py-1.5 px-2 text-right">Violation</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-red-200/60">
                            {check.marginDetails.map((d, idx) => (
                              <tr
                                key={`${d.pageNumber}-${d.edge}-${idx}`}
                                onClick={() => onJumpToPage(d.pageNumber)}
                                className={`cursor-pointer transition-colors ${
                                  d.pageNumber === currentPage
                                    ? 'bg-red-100/70'
                                    : 'hover:bg-red-50/90'
                                }`}
                              >
                                <td className="py-1.5 px-2 align-top">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onJumpToPage(d.pageNumber);
                                    }}
                                    className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums font-semibold rounded border cursor-pointer ${
                                      d.pageNumber === currentPage
                                        ? 'bg-slate-900 text-white border-slate-900'
                                        : 'bg-white text-slate-800 border-red-200 hover:bg-slate-50'
                                    }`}
                                  >
                                    p. {d.pageNumber}
                                  </button>
                                </td>
                                <td className="py-1.5 px-2 align-top">
                                  <span className="font-semibold uppercase tracking-wide text-[11px] text-slate-800">
                                    {d.edge}
                                  </span>
                                  {d.text && (
                                    <p
                                      className="text-[11px] text-slate-600 truncate max-w-[145px] mt-0.5"
                                      title={d.text}
                                    >
                                      “{d.text}”
                                    </p>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 align-top text-right font-mono tabular-nums text-slate-800">
                                  {d.measuredIn.toFixed(3)}&quot;
                                </td>
                                <td className="py-1.5 px-2 align-top text-right font-mono tabular-nums text-slate-600">
                                  {d.requiredIn.toFixed(3)}&quot;
                                </td>
                                <td className="py-1.5 px-2 align-top text-right font-mono tabular-nums font-semibold text-red-700">
                                  -{d.violationIn.toFixed(3)}&quot;
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {((check.affectedPages.length > 0 && !(check.marginDetails && check.marginDetails.length > 0)) ||
                    check.autoFixAction) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {check.affectedPages.length > 0 &&
                      !(check.marginDetails && check.marginDetails.length > 0) ? (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-xs text-slate-500 mr-1">Pages:</span>
                          {check.affectedPages.slice(0, 8).map((pg) => (
                            <button
                              key={pg}
                              type="button"
                              onClick={() => onJumpToPage(pg)}
                              className={`px-1.5 py-0.5 text-xs font-mono tabular-nums rounded border cursor-pointer ${
                                pg === currentPage
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {pg}
                            </button>
                          ))}
                          {check.affectedPages.length > 8 && (
                            <span className="text-xs text-slate-400">
                              +{check.affectedPages.length - 8} more
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          Click any row to inspect on canvas
                        </span>
                      )}

                      {check.autoFixAction && check.autoFixLabel && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onAutoFix(check.autoFixAction!)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Wrench className="w-3 h-3" aria-hidden="true" />
                          {check.autoFixLabel}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2 px-3">Pg</th>
                  <th className="py-2 px-3">Dimensions</th>
                  <th className="py-2 px-3 text-right">Text</th>
                  <th className="py-2 px-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {report.pages.map((p) => {
                  const issueCount = (p.hasSizeMismatch ? 1 : 0) + p.violations.length;
                  const active = p.pageNumber === currentPage;
                  return (
                    <tr
                      key={p.pageNumber}
                      onClick={() => onJumpToPage(p.pageNumber)}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2 px-3 font-mono tabular-nums font-medium text-slate-900">
                        {p.pageNumber}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                        {formatDim(p.widthIn, config.unit)} × {formatDim(p.heightIn, config.unit)}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-500">
                        {p.isBlank ? 'Blank' : p.textCount}
                      </td>
                      <td className="py-2 px-3 text-right font-medium">
                        {issueCount > 0 ? (
                          <span className="text-red-700 tabular-nums">
                            {issueCount} issue{issueCount > 1 ? 's' : ''}
                          </span>
                        ) : (
                          <span className="text-emerald-700">OK</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </aside>
  );
}
