import React from "react";
import { fmt } from "./ui";

// Riepilogo ordinato sopra i disegni del montaggio: le due soluzioni
// (verticale / orizzontale) a confronto, con quella scelta evidenziata.

type FitLike = {
  nUp: number;
  cols: number;
  rows: number;
  coverage: number;
  offsetX: number;
  offsetY: number;
};

export function FitComparison({
  sheet,
  fitV,
  fitO,
  chosen,
  pieces,
  sides,
  piecesLabel = "pezzi",
  right,
}: {
  sheet: { name: string; w: number; h: number };
  fitV: FitLike;
  fitO: FitLike;
  chosen: "v" | "o";
  pieces: number;
  sides: 1 | 2;
  piecesLabel?: string;
  right?: React.ReactNode;
}) {
  const areaM2 = (sheet.w * sheet.h) / 1_000_000;
  const col = (f: FitLike) => {
    const ok = f.nUp > 0;
    const sheets = ok ? Math.ceil(pieces / f.nUp) : NaN;
    return {
      ok,
      pose: ok ? (
        <>
          {f.nUp} <span className="text-slate-400 font-normal">({f.cols}×{f.rows})</span>
        </>
      ) : (
        <span className="text-slate-400 font-normal">non entra</span>
      ),
      sheets,
      passes: sheets * sides,
      resa: f.coverage,
      paper: sheets * areaM2,
      waste: sheets * areaM2 * Math.max(0, 1 - f.coverage),
      border: ok ? `${fmt(f.offsetX, 1)} × ${fmt(f.offsetY, 1)} mm` : "—",
    };
  };
  const v = col(fitV);
  const o = col(fitO);
  const best = chosen === "v" ? v : o;
  const bestFit = chosen === "v" ? fitV : fitO;
  const n = (x: number, d = 0) => (Number.isFinite(x) ? fmt(x, d) : "—");

  const rows: Array<[string, React.ReactNode, React.ReactNode]> = [
    ["Pose per foglio", v.pose, o.pose],
    ["Fogli necessari", n(v.sheets), n(o.sheets)],
    ["Passate macchina", n(v.passes), n(o.passes)],
    ["Resa del foglio", v.ok ? `${fmt(v.resa * 100, 1)} %` : "—", o.ok ? `${fmt(o.resa * 100, 1)} %` : "—"],
    ["Carta totale", v.ok ? `${n(v.paper, 2)} m²` : "—", o.ok ? `${n(o.paper, 2)} m²` : "—"],
    ["Sfrido totale", v.ok ? `${n(v.waste, 2)} m²` : "—", o.ok ? `${n(o.waste, 2)} m²` : "—"],
    ["Bordo libero per lato (sx/dx × sopra/sotto)", v.border, o.border],
  ];

  const head = (label: string, isBest: boolean) => (
    <th
      className={`px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide ${
        isBest ? "bg-emerald-50 text-emerald-800 rounded-t-lg" : "text-slate-500"
      }`}
    >
      {label}
      {isBest && (
        <span className="ml-1.5 rounded bg-emerald-500 px-1.5 py-0.5 text-[10px] normal-case tracking-normal text-white">
          ✓ scelto
        </span>
      )}
    </th>
  );
  const cell = (c: React.ReactNode, isBest: boolean) => (
    <td
      className={`px-3 py-1.5 text-right tabular-nums ${
        isBest ? "bg-emerald-50 font-semibold text-slate-900" : "text-slate-700"
      }`}
    >
      {c}
    </td>
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-semibold text-slate-900">
          Foglio {sheet.name}{" "}
          <span className="font-normal text-slate-500">
            {sheet.w} × {sheet.h} mm
          </span>
        </div>
        <div className="text-xs text-slate-500">
          {fmt(pieces, 0)} {piecesLabel} · {sides === 2 ? "fronte e retro" : "solo fronte"}
          {right}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-separate border-spacing-0">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="px-3 py-2" />
              {head("Verticale", chosen === "v")}
              {head("Orizzontale", chosen === "o")}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, a, b]) => (
              <tr key={label}>
                <td className="px-3 py-1.5 text-left text-slate-600 border-t border-slate-100">
                  {label}
                </td>
                {cell(a, chosen === "v")}
                {cell(b, chosen === "o")}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {best.ok && (
        <p className="text-[11px] text-slate-500">
          Fogli = {fmt(pieces, 0)} {piecesLabel} ÷ {bestFit.nUp} pose = {n(best.sheets)}{" "}
          (arrotondato per eccesso). Passate = fogli × {sides === 2 ? "2 lati" : "1 lato"}{" "}
          stampati.
        </p>
      )}
    </div>
  );
}
