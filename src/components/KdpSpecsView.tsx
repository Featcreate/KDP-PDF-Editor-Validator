import {
  KDP_BLEED_IN,
  KDP_PAPER_SPECS,
  KDP_TRIM_PRESETS,
  inToMm,
  inToPt,
} from '../lib/kdpRules';

interface KdpSpecsViewProps {
  activeTrimId: string;
  onSelectTrim: (trimId: string) => void;
}

const GUTTER_TABLE = [
  { range: '24 – 150 pages', inside: '0.375" (9.6 mm)', outsideNoBleed: '0.25" (6.4 mm)', outsideBleed: '0.375" (9.6 mm)' },
  { range: '151 – 300 pages', inside: '0.500" (12.7 mm)', outsideNoBleed: '0.25" (6.4 mm)', outsideBleed: '0.375" (9.6 mm)' },
  { range: '301 – 500 pages', inside: '0.625" (15.9 mm)', outsideNoBleed: '0.25" (6.4 mm)', outsideBleed: '0.375" (9.6 mm)' },
  { range: '501 – 700 pages', inside: '0.750" (19.1 mm)', outsideNoBleed: '0.25" (6.4 mm)', outsideBleed: '0.375" (9.6 mm)' },
  { range: '701 – 828 pages', inside: '0.875" (22.3 mm)', outsideNoBleed: '0.25" (6.4 mm)', outsideBleed: '0.375" (9.6 mm)' },
];

export function KdpSpecsView({ activeTrimId, onSelectTrim }: KdpSpecsViewProps) {
  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-8">
      <div className="max-w-5xl mx-auto flex flex-col gap-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Amazon KDP Print Specifications
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Standard trim presets, bleed allowances, binding gutter minimums, and paper stock calipers used by the validator.
          </p>
        </div>

        {/* Trim Presets Table */}
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Standard Paperback Trim Sizes
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Trim Preset</th>
                  <th className="py-2.5 px-4">No Bleed (in)</th>
                  <th className="py-2.5 px-4">With Bleed (in)</th>
                  <th className="py-2.5 px-4">Millimeters (No Bleed)</th>
                  <th className="py-2.5 px-4">PDF Points (72 dpi)</th>
                  <th className="py-2.5 px-4 text-right">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {KDP_TRIM_PRESETS.map((preset) => {
                  const bleedW = preset.widthIn + KDP_BLEED_IN;
                  const bleedH = preset.heightIn + KDP_BLEED_IN * 2;
                  const isActive = preset.id === activeTrimId;
                  return (
                    <tr key={preset.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {preset.label}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                        {preset.widthIn.toFixed(2)}" × {preset.heightIn.toFixed(2)}"
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                        {bleedW.toFixed(3)}" × {bleedH.toFixed(3)}"
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                        {inToMm(preset.widthIn).toFixed(1)} × {inToMm(preset.heightIn).toFixed(1)} mm
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                        {inToPt(preset.widthIn).toFixed(1)} × {inToPt(preset.heightIn).toFixed(1)} pt
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectTrim(preset.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                            isActive
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {isActive ? 'Active' : 'Use Trim'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Gutter Table & Paper Calipers */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Minimum Margin & Gutter Requirements
              </h2>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Page Count</th>
                  <th className="py-2.5 px-4">Inside (Gutter)</th>
                  <th className="py-2.5 px-4">Outer (Bleed)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {GUTTER_TABLE.map((row) => (
                  <tr key={row.range}>
                    <td className="py-2.5 px-4 font-medium text-slate-900 tabular-nums">
                      {row.range}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                      {row.inside}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                      {row.outsideBleed}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Paper Caliper & Page Limits
              </h2>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Paper Stock</th>
                  <th className="py-2.5 px-4">Thickness / Page</th>
                  <th className="py-2.5 px-4 text-right">Max Pages</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {Object.values(KDP_PAPER_SPECS).map((spec) => (
                  <tr key={spec.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {spec.label}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                      {spec.caliperInPerPage}"
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                      {spec.maxPages}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </div>
    </div>
  );
}
