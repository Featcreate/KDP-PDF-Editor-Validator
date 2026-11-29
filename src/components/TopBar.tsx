import { Download, Upload } from 'lucide-react';
import type { WorkspaceTab } from '../types/kdp';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  hasDocument: boolean;
  onUploadClick: () => void;
  onExportPdf: () => void;
  isBusy: boolean;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'preflight', label: 'Preflight' },
  { id: 'editor', label: 'Page Editor' },
  { id: 'cover-calc', label: 'Cover Calculator' },
  { id: 'specs', label: 'KDP Specs' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  hasDocument,
  onUploadClick,
  onExportPdf,
  isBusy,
}: TopBarProps) {
  return (
    <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
      <a
        href="#preflight"
        onClick={(e) => {
          e.preventDefault();
          onSelectTab('preflight');
        }}
        className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded"
      >
        KDP PDF Studio
      </a>

      <nav
        aria-label="Workspace Views"
        className="flex items-center gap-6 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                isActive
                  ? 'text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600"
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center shrink-0">
        {hasDocument ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={onExportPdf}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export KDP PDF
          </button>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            onClick={onUploadClick}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Upload PDF
          </button>
        )}
      </div>
    </header>
  );
}
