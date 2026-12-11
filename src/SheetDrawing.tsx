// Disegno del foglio macchina con le pose, la legenda e il confronto
// fronte/retro. Colori scelti per essere leggibili anche da chi confonde
// rosso e verde (azzurro/blu + arancio).

import React from "react";

const COL = {
  bleed: "#F8C8D4", // abbondanza (rosa chiaro, non magenta)
  bleedEdge: "#E7A1B4", // bordo esterno dell'abbondanza
  piece: "#E8F1FA", // biglietto finito (azzurro chiaro)
  cut: "#0B5EA8", // linea di taglio (blu)
  safe: "#94A3B8", // zona sicura (tratteggio scuro)
  head: "#64748B", // testa (freccia grigio ardesia, discreta)
  marks: "#000000",
  chosen: "#047857", // montaggio scelto (verde)
  sheetEdge: "#64748b",
};

export type DrawFit = {
  placements: Array<{ x: number; y: number; contentW: number; contentH: number; unitW: number; unitH: number }>;
};

/** true se la posa ha orientamento diverso dal lavoro (lavoro ruotato di 90°). */
export function isTurned(fit: DrawFit, art?: { w: number; h: number }) {
  const p = fit.placements[0];
  if (!p || !art) return false;
  if (Math.abs(art.w - art.h) < 0.01 || Math.abs(p.contentW - p.contentH) < 0.01) return false;
  return art.w > art.h !== p.contentW > p.contentH;
}

export function SheetDrawing({
  sheet,
  fit,
  bleed,
  safety,
  marginX,
  marginY,
  widthPx,
  heightPx,
  turned,
  side,
  backMode = "volta",
  detail = true,
  chosen,
}: {
  sheet: { w: number; h: number };
  fit: DrawFit;
  bleed: number;
  safety: number;
  marginX: number;
  marginY: number;
  widthPx: number;
  heightPx: number;
  /** Lavoro ruotato di 90° nella posa (testa a sinistra). */
  turned: boolean;
  /** Etichetta da scrivere al centro delle pose (F / R), se c'è. */
  side?: "F" | "R";
  backMode?: "volta" | "ribalta";
  detail?: boolean;
  chosen?: boolean;
}) {
  const W = sheet.w;
  const H = sheet.h;
  const isBack = side === "R";

  // Direzione della testa: su = 0, sinistra = 1, giù = 2, destra = 3.
  // Il fronte ruotato ha la testa a sinistra (come nel PDF generato).
  let dir = turned ? 1 : 0;
  if (isBack) {
    if (backMode === "volta") dir = turned ? 3 : 0;
    else dir = turned ? 1 : 2;
  }

  const slots = fit.placements.map((p) => {
    let x = p.x;
    let y = p.y;
    if (isBack && backMode === "volta") x = W - x - p.unitW;
    if (isBack && backMode === "ribalta") y = H - y - p.unitH;
    return { ...p, x, y };
  });

  const xs = new Set<number>();
  const ys = new Set<number>();
  slots.forEach((p) => {
    xs.add(+(p.x + bleed).toFixed(3));
    xs.add(+(p.x + bleed + p.contentW).toFixed(3));
    ys.add(+(p.y + bleed).toFixed(3));
    ys.add(+(p.y + bleed + p.contentH).toFixed(3));
  });
  const L = Math.min(...slots.map((p) => p.x));
  const R = Math.max(...slots.map((p) => p.x + p.unitW));
  const T = Math.min(...slots.map((p) => p.y));
  const B = Math.max(...slots.map((p) => p.y + p.unitH));
  const off = 1;
  const len = Math.max(2, Math.min(4, W / 80));
  const markW = Math.max(0.35, W / 700);

  const mX = marginX + 0.5;
  const mY = marginY + 0.5;
  const pid = `h${Math.round(W)}x${Math.round(H)}${side ?? ""}${detail ? "d" : ""}`;

  return (
    <svg
      width={widthPx}
      height={heightPx}
      viewBox={`0 0 ${W} ${H}`}
      className="bg-white shadow-sm"
      role="img"
      aria-label={side === "R" ? "Retro del foglio" : "Fronte del foglio"}
    >
      <defs>
        <pattern
          id={pid}
          width={W / 70}
          height={W / 70}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={W / 70} height={W / 70} fill="#f1f5f9" />
          <line x1={0} y1={0} x2={0} y2={W / 70} stroke="#cbd5e1" strokeWidth={W / 250} />
        </pattern>
      </defs>
      <rect x={0} y={0} width={W} height={H} fill={`url(#${pid})`} />
      <rect x={mX} y={mY} width={Math.max(0, W - 2 * mX)} height={Math.max(0, H - 2 * mY)} fill="#fff" />

      {slots.map((p, i) => {
        const cx = p.x + bleed;
        const cy = p.y + bleed;
        const minSide = Math.min(p.contentW, p.contentH);
        // Chevron sottile («‹») vicino al lato della testa.
        const a = Math.max(1.5, minSide * 0.075); // profondità
        const h = a * 1.15; // mezza apertura
        const inset = Math.min(5, minSide * 0.09);
        const headW = Math.max(0.35, minSide * 0.016);
        const mx = cx + p.contentW / 2;
        const my = cy + p.contentH / 2;
        let tri = "";
        if (dir === 0) { const t = cy + inset; tri = `M${mx - h} ${t + a} L${mx} ${t} L${mx + h} ${t + a}`; }
        if (dir === 2) { const t = cy + p.contentH - inset; tri = `M${mx - h} ${t - a} L${mx} ${t} L${mx + h} ${t - a}`; }
        if (dir === 1) { const t = cx + inset; tri = `M${t + a} ${my - h} L${t} ${my} L${t + a} ${my + h}`; }
        if (dir === 3) { const t = cx + p.contentW - inset; tri = `M${t - a} ${my - h} L${t} ${my} L${t - a} ${my + h}`; }
        return (
          <g key={i}>
            {bleed > 0 && (
              <rect
                x={p.x}
                y={p.y}
                width={p.unitW}
                height={p.unitH}
                fill={COL.bleed}
                stroke={COL.bleedEdge}
                strokeWidth={Math.max(0.3, W / 900)}
              />
            )}
            <rect
              x={cx}
              y={cy}
              width={p.contentW}
              height={p.contentH}
              fill={COL.piece}
              stroke={COL.cut}
              strokeWidth={detail ? Math.max(0.3, W / 800) : Math.max(0.8, W / 300)}
              strokeDasharray={isBack ? `${W / 80} ${W / 160}` : undefined}
            />
            {detail && safety > 0 && p.contentW > 2 * safety && p.contentH > 2 * safety && (
              <rect
                x={cx + safety}
                y={cy + safety}
                width={p.contentW - 2 * safety}
                height={p.contentH - 2 * safety}
                fill="none"
                stroke={COL.safe}
                strokeWidth={Math.max(0.2, W / 1300)}
                strokeDasharray={`${W / 110} ${W / 160}`}
              />
            )}
            <path d={tri} fill="none" stroke={COL.head} strokeWidth={headW} strokeLinecap="round" strokeLinejoin="round" />
            {side && (
              <text
                x={mx}
                y={my + Math.min(p.contentW, p.contentH) * 0.15}
                fontSize={Math.min(p.contentW, p.contentH) * 0.42}
                fontWeight={700}
                textAnchor="middle"
                fill={COL.cut}
              >
                {side}
              </text>
            )}
          </g>
        );
      })}

      {slots.length > 0 &&
        [...xs].map((x) => (
          <g key={`x${x}`} stroke={COL.marks} strokeWidth={markW}>
            <line x1={x} y1={T - off} x2={x} y2={T - off - len} />
            <line x1={x} y1={B + off} x2={x} y2={B + off + len} />
          </g>
        ))}
      {slots.length > 0 &&
        [...ys].map((y) => (
          <g key={`y${y}`} stroke={COL.marks} strokeWidth={markW}>
            <line x1={L - off} y1={y} x2={L - off - len} y2={y} />
            <line x1={R + off} y1={y} x2={R + off + len} y2={y} />
          </g>
        ))}

      <rect
        x={0}
        y={0}
        width={W}
        height={H}
        fill="none"
        stroke={chosen ? COL.chosen : COL.sheetEdge}
        strokeWidth={chosen ? W / 110 : W / 320}
      />
    </svg>
  );
}

function Swatch({ children }: { children: React.ReactNode }) {
  return (
    <svg width={26} height={16} viewBox="0 0 26 16" className="shrink-0">
      {children}
    </svg>
  );
}

/** Legenda dei colori del disegno di montaggio. */
export function MontageLegend({ showChosen = true }: { showChosen?: boolean }) {
  const items: Array<[React.ReactNode, string]> = [
    [
      <>
        <defs>
          <pattern id="lg-h" width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={5} height={5} fill="#f1f5f9" />
            <line x1={0} y1={0} x2={0} y2={5} stroke="#cbd5e1" strokeWidth={2} />
          </pattern>
        </defs>
        <rect x={1} y={1} width={24} height={14} fill="url(#lg-h)" stroke={COL.sheetEdge} />
      </>,
      "Margini del foglio / pinza (non si stampa)",
    ],
    [<rect x={1.5} y={1.5} width={23} height={13} fill={COL.bleed} stroke={COL.bleedEdge} strokeWidth={1.2} />, "Abbondanza (si taglia via)"],
    [
      <rect x={1.5} y={1.5} width={23} height={13} fill={COL.piece} stroke={COL.cut} strokeWidth={1.4} />,
      "Pezzo finito · bordo blu = linea di taglio",
    ],
    [
      <rect x={3} y={3} width={20} height={10} fill="none" stroke={COL.safe} strokeDasharray="3 2" />,
      "Zona sicura: testi e loghi dentro qui",
    ],
    [<path d="M8 11 L13 4 L18 11" fill="none" stroke={COL.head} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />, "Testa del pezzo (il lato in alto)"],
    [
      <g stroke="#000" strokeWidth={1.2}>
        <line x1={4} y1={8} x2={22} y2={8} />
        <line x1={13} y1={1} x2={13} y2={15} />
      </g>,
      "Segni di taglio",
    ],
  ];
  if (showChosen)
    items.push([
      <rect x={1.5} y={1.5} width={23} height={13} fill="#fff" stroke={COL.chosen} strokeWidth={2.5} />,
      "Bordo verde = montaggio scelto",
    ]);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
      {items.map(([sw, label], i) => (
        <div key={i} className="flex items-center gap-2">
          <Swatch>{sw}</Swatch>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

/** Fronte e retro a confronto, in piccolo. */
export function FrontBackPreview({
  sheet,
  fit,
  bleed,
  marginX,
  marginY,
  turned,
  backMode,
}: {
  sheet: { w: number; h: number };
  fit: DrawFit;
  bleed: number;
  marginX: number;
  marginY: number;
  turned: boolean;
  backMode: "volta" | "ribalta";
}) {
  const maxPx = 190;
  const s = Math.min(maxPx / sheet.w, maxPx / sheet.h);
  const common = {
    sheet,
    fit,
    bleed,
    safety: 0,
    marginX,
    marginY,
    widthPx: sheet.w * s,
    heightPx: sheet.h * s,
    turned,
    backMode,
    detail: false,
  };
  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-slate-800">Fronte e retro a confronto</div>
      <div className="flex flex-wrap gap-4">
        <figure className="text-center">
          <SheetDrawing {...common} side="F" />
          <figcaption className="mt-1 text-xs text-slate-700">
            <b>F</b> · Fronte
          </figcaption>
        </figure>
        <figure className="text-center">
          <SheetDrawing {...common} side="R" />
          <figcaption className="mt-1 text-xs text-slate-700">
            <b>R</b> · Retro ({backMode})
          </figcaption>
        </figure>
      </div>
      <p className="max-w-sm text-xs text-slate-600">
        {backMode === "volta"
          ? "Il foglio si gira da destra a sinistra (stessa pinza)"
          : "Il foglio si gira dall'alto in basso (cambia la pinza)"}
        : la <b>testa</b> del retro cade sullo stesso bordo della testa del fronte
        {turned || backMode === "ribalta" ? ", per questo il segno è girato." : "."}
      </p>
    </div>
  );
}
