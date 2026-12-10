import React, { useEffect, useMemo, useState } from "react";
import { PDFDocument } from "pdf-lib";
import { analyzePage, buildImposedPdf, needsQuarterTurn, type BackMode, type PageAnalysis } from "./imposePdf";
import {
  Alert,
  Button,
  Card,
  Chip,
  Collapsible,
  Field,
  Kpi,
  NumberField,
  Segmented,
  Select,
  Toggle,
  fmt,
} from "./ui";
import { PaperForm, PaperLibrary, PaperPicker } from "./PaperLibrary";
import { SheetLibrary } from "./SheetLibrary";
import { FormatPicker } from "./FormatPicker";
import { FrontBackPreview, MontageLegend, SheetDrawing, isTurned } from "./SheetDrawing";
import { VG7_PAPERS } from "./data/vg7Papers";

/**
 * Imposition Planner — V6.0
 *
 * Novità V6.1 (interfaccia):
 * - Nuova grafica: intestazione, schede "Calcolo / Archivio carte / Fogli".
 * - Maschere guidate a passi, campi numerici con unità e virgola,
 *   formati rapidi (ISO, libri, nostri formati salvabili), rotazione base/altezza (niente più scambio mentre
 *   si digita), facciate con correzione al multiplo di 4.
 * - Archivio carte: modifica, ricerca, spessore in µm / mm / mano,
 *   controllo di plausibilità, incolla da Excel, esporta CSV.
 * - Riepilogo editoriale con dorso e schema copertina stesa.
 *
 * Novità V6.0:
 * - Fogli necessari = ceil(pezzi / pose). Il fronte/retro non riduce la
 *   carta: cambia solo le passate macchina (fogli × lati di stampa).
 *   Le facciate includono sempre le pagine bianche (retro compresi).
 * - Editoriale: spillato = bifogli aperti (4 facciate ciascuno),
 *   brossura/spirale = fogli chiusi singoli (2 facciate ciascuno).
 * - Foglio macchina migliore scelto con criterio selezionabile
 *   (default: minor carta totale consumata in m²) + tabella di confronto.
 * - Libreria carte: dati validati al caricamento, almeno una carta sempre
 *   presente, chiave di salvataggio non più legata alla versione.
 *
 * Funzioni principali:
 * - Prodotto commerciale o editoriale.
 * - Formato chiuso libero oppure ISO.
 * - Formato aperto = base/larghezza × 2, altezza invariata.
 * - Editoriale: spillato, brossura, spirale.
 * - Interni e copertina separati.
 * - Dorso calcolato solo dagli interni.
 * - Alette copertina: no / 6 cm / 8 cm / personalizzato.
 * - Fogli macchina con aggiunta/eliminazione e localStorage.
 * - Doppio montaggio verticale/orizzontale.
 * - Indicazione del foglio macchina usato.
 */

export type Sheet = {
  id: string;
  name: string;
  w: number;
  h: number;
};

// Una carta in libreria. caliperUm è il dato tecnico (spessore singolo
// foglio, µm) che l'operatore NON deve conoscere: si imposta una sola
// volta quando si censisce la carta (da scheda tecnica del fornitore) e
// da quel momento viene usato in automatico dal calcolo del dorso.
export type Paper = {
  id: string;
  family: string;
  manufacturer?: string;
  name: string;
  grammage: number; // g/m²
  caliperUm: number; // spessore singolo foglio, µm
};

type ProductType = "commerciale" | "editoriale";
type Orientation = "auto" | "portrait" | "landscape";
type Binding = "spillato" | "brossura" | "spirale";
type PrintSides = 1 | 2;
type FlapPresetId = "60" | "80" | "custom";
type SortCriterion = "carta" | "resa" | "pose";
type View = "calcolo" | "carte" | "fogli";

const SORT_CRITERIA: Array<{ id: SortCriterion; label: string }> = [
  { id: "carta", label: "Minor carta totale consumata (m²)" },
  { id: "resa", label: "Miglior resa del foglio (%)" },
  { id: "pose", label: "Più pose per foglio (criterio V5.9)" },
];

type GridFit = {
  usableW: number;
  usableH: number;
  nUp: number;
  cols: number;
  rows: number;
  placements: Array<{
    x: number;
    y: number;
    contentW: number;
    contentH: number;
    unitW: number;
    unitH: number;
  }>;
  coverage: number;
  unitW: number;
  unitH: number;
  mX: number;
  mY: number;
  // Ingombro del blocco di pose e posizione del suo angolo in alto a
  // sinistra sul foglio (mm): il blocco è centrato.
  blockW: number;
  blockH: number;
  offsetX: number;
  offsetY: number;
};

type EvalResult = {
  sheet: Sheet;
  fitPortrait: GridFit;
  fitLandscape: GridFit;
  bestFit: GridFit;
  nUp: number;
};

const ISO_SIZES: Record<string, { w: number; h: number }> = {
  A0: { w: 841, h: 1189 },
  A1: { w: 594, h: 841 },
  A2: { w: 420, h: 594 },
  A3: { w: 297, h: 420 },
  A4: { w: 210, h: 297 },
  A5: { w: 148, h: 210 },
  A6: { w: 105, h: 148 },
  A7: { w: 74, h: 105 },
};

// Fogli macchina in uso in Leonardo (da VG7, 10/12/2026).
const DEFAULT_SHEETS: Sheet[] = [
  { id: "70x100", name: "70×100", w: 700, h: 1000 },
  { id: "72x102", name: "72×102", w: 720, h: 1020 },
  { id: "64x88", name: "64×88", w: 640, h: 880 },
  { id: "50x70", name: "50×70", w: 500, h: 700 },
  { id: "dig-32x46-4", name: "32×46,4 digitale", w: 320, h: 464 },
  { id: "dig-33x48-2", name: "33×48,2 digitale", w: 330, h: 482 },
  { id: "dig-32x45", name: "32×45 digitale", w: 320, h: 450 },
  { id: "dig-33x48", name: "33×48 digitale", w: 330, h: 480 },
];

// Fogli di default delle versioni ≤ 6.0: se l'utente non li ha mai
// toccati, al primo avvio vengono sostituiti da quelli di Leonardo.
const OLD_DEFAULT_SHEET_IDS = ["sra3", "a3plus", "50x70", "64x90", "70x100"];

const LS_KEY = "impo_planner_v59_sheets";
// Chiave non legata alla versione, così la libreria sopravvive agli
// aggiornamenti dell'app. La vecchia chiave viene letta una sola volta
// come migrazione.
const LS_KEY_PAPERS = "impo_planner_papers";
const LS_KEY_PAPERS_LEGACY = "impo_planner_v59_papers";

const EDGE_MARGIN = 0.5;

// Libreria di partenza: archivio carte di Leonardo da VG7.
const DEFAULT_PAPERS: Paper[] = VG7_PAPERS;
const DEFAULT_INTERIOR_PAPER_ID = "vg7-serimax-lecta-80";
const DEFAULT_COVER_PAPER_ID =
  "vg7-classic-matt-patinata-opaca-symbol-freelife-satin-fedrigoni-300";
// Carte di prova delle versioni ≤ 6.0 e flag di unione con VG7.
const OLD_DEFAULT_PAPER_IDS = ["pat-opaca-170", "pat-opaca-300"];
const LS_KEY_PAPERS_VG7_MERGED = "impo_planner_papers_vg7_merged";

const FLAP_PRESETS: Array<{ id: FlapPresetId; label: string; mm: number }> = [
  { id: "60", label: "6 cm", mm: 60 },
  { id: "80", label: "8 cm", mm: 80 },
  { id: "custom", label: "Personalizzato", mm: 0 },
];

function getFlapPresetMm(id: FlapPresetId): number {
  return FLAP_PRESETS.find((p) => p.id === id)?.mm ?? 0;
}

function loadSheets(): Sheet[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return DEFAULT_SHEETS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_SHEETS;
    const ids = parsed.map((x: any) => x?.id).sort().join("|");
    if (ids === [...OLD_DEFAULT_SHEET_IDS].sort().join("|")) return DEFAULT_SHEETS;
    return parsed;
  } catch {
    return DEFAULT_SHEETS;
  }
}

function saveSheets(sheets: Sheet[]) {
  localStorage.setItem(LS_KEY, JSON.stringify(sheets));
}

function isValidPaper(p: any): p is Paper {
  return (
    !!p &&
    typeof p.id === "string" &&
    typeof p.name === "string" &&
    Number.isFinite(p.grammage) &&
    p.grammage > 0 &&
    Number.isFinite(p.caliperUm) &&
    p.caliperUm > 0
  );
}

function loadPapers(): Paper[] {
  try {
    const raw =
      localStorage.getItem(LS_KEY_PAPERS) ?? localStorage.getItem(LS_KEY_PAPERS_LEGACY);
    if (!raw) return DEFAULT_PAPERS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PAPERS;
    const valid: Paper[] = parsed.filter(isValidPaper);
    if (valid.length === 0) return DEFAULT_PAPERS;
    // Solo le vecchie carte di prova: si passa all'archivio VG7.
    if (valid.every((p) => OLD_DEFAULT_PAPER_IDS.includes(p.id))) return DEFAULT_PAPERS;
    // Archivio già personalizzato: si aggiungono una volta sola le carte
    // VG7 mancanti (stesso nome e grammatura = già presente).
    if (!localStorage.getItem(LS_KEY_PAPERS_VG7_MERGED)) {
      const have = new Set(valid.map((p) => p.name.trim().toLowerCase() + "|" + p.grammage));
      const missing = VG7_PAPERS.filter(
        (p) => !have.has(p.name.trim().toLowerCase() + "|" + p.grammage)
      );
      return [...valid, ...missing];
    }
    return valid;
  } catch {
    return DEFAULT_PAPERS;
  }
}

function savePapers(papers: Paper[]) {
  localStorage.setItem(LS_KEY_PAPERS, JSON.stringify(papers));
  // l'unione con VG7 è avvenuta (o l'archivio è già quello VG7)
  localStorage.setItem(LS_KEY_PAPERS_VG7_MERGED, "1");
}

function floorDivPositive(n: number, d: number) {
  return d > 0 ? Math.max(0, Math.floor(n / d)) : 0;
}

function pct(n: number) {
  return `${(n * 100).toFixed(1)}%`;
}

function num(n: number) {
  return `${Number(n.toFixed(2))}`.replace(".", ",");
}

function mm(n: number) {
  return `${Number(n.toFixed(2))} mm`;
}

function m2(n: number) {
  return isFinite(n) ? `${Number(n.toFixed(2))} m²` : "—";
}

// Carta totale consumata in m² (fogli necessari × area del foglio macchina).
function paperM2(ev: { sheet: Sheet; sheetsNeeded: number }) {
  if (!isFinite(ev.sheetsNeeded)) return Infinity;
  return (ev.sheetsNeeded * ev.sheet.w * ev.sheet.h) / 1_000_000;
}

// Ordina i fogli secondo il criterio scelto. I fogli dove il prodotto non
// entra (0 pose) finiscono sempre in fondo.
function rankSheets<T extends EvalResult & { sheetsNeeded: number }>(
  list: T[],
  criterion: SortCriterion
): T[] {
  const byCarta = (a: T, b: T) => paperM2(a) - paperM2(b);
  const byResa = (a: T, b: T) => b.bestFit.coverage - a.bestFit.coverage;
  const byPose = (a: T, b: T) => b.nUp - a.nUp;

  const chain: Array<(a: T, b: T) => number> =
    criterion === "carta"
      ? [byCarta, byResa, byPose]
      : criterion === "resa"
        ? [byResa, byCarta, byPose]
        : [byPose, byResa, byCarta];

  const valid = list.filter((ev) => ev.nUp > 0);
  const invalid = list.filter((ev) => ev.nUp <= 0);

  valid.sort((a, b) => {
    for (const cmp of chain) {
      const d = cmp(a, b);
      if (d !== 0 && !Number.isNaN(d)) return d;
    }
    return 0;
  });

  return [...valid, ...invalid];
}

function SheetRankingTable({
  list,
  criterion,
}: {
  list: Array<EvalResult & { sheetsNeeded: number }>;
  criterion: SortCriterion;
}) {
  const th = (label: string, active: boolean) => (
    <th className={`px-2 py-1 text-right font-medium ${active ? "text-slate-900 underline" : ""}`}>
      {label}
    </th>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border rounded">
        <thead className="bg-slate-100 text-gray-700">
          <tr>
            <th className="px-2 py-1 text-left font-medium">#</th>
            <th className="px-2 py-1 text-left font-medium">Foglio macchina</th>
            {th("Pose", criterion === "pose")}
            <th className="px-2 py-1 text-right font-medium">Fogli necessari</th>
            {th("Resa", criterion === "resa")}
            {th("Carta totale", criterion === "carta")}
          </tr>
        </thead>
        <tbody>
          {list.map((ev, idx) => (
            <tr
              key={ev.sheet.id}
              className={`border-t ${idx === 0 && ev.nUp > 0 ? "bg-emerald-50 font-semibold" : ""} ${
                ev.nUp <= 0 ? "text-gray-400" : ""
              }`}
            >
              <td className="px-2 py-1">{ev.nUp > 0 ? idx + 1 : "—"}</td>
              <td className="px-2 py-1">
                {ev.sheet.name}
                <span className="text-gray-500 font-normal">
                  {" "}
                  {ev.sheet.w}×{ev.sheet.h}
                </span>
              </td>
              <td className="px-2 py-1 text-right">{ev.nUp > 0 ? ev.nUp : "non entra"}</td>
              <td className="px-2 py-1 text-right">
                {isFinite(ev.sheetsNeeded) ? ev.sheetsNeeded : "—"}
              </td>
              <td className="px-2 py-1 text-right">{ev.nUp > 0 ? pct(ev.bestFit.coverage) : "—"}</td>
              <td className="px-2 py-1 text-right">{m2(paperM2(ev))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-gray-500 mt-1">
        Resa = area netta dei pezzi (senza abbondanze) / area del foglio. Carta totale = fogli
        necessari × area del foglio, senza scarto di avviamento.
      </p>
    </div>
  );
}


function openFromClosed(w: number, h: number) {
  // Regola corretta:
  // il formato aperto raddoppia sempre la base/larghezza.
  // A4 verticale 210×297 -> 420×297
  // A4 orizzontale 297×210 -> 594×210
  return { w: w * 2, h };
}

function computeGridFit({
  sheetW,
  sheetH,
  prodW,
  prodH,
  marginX,
  marginY,
  bleed,
  gapX,
  gapY,
}: {
  sheetW: number;
  sheetH: number;
  prodW: number;
  prodH: number;
  marginX: number;
  marginY: number;
  bleed: number;
  gapX: number;
  gapY: number;
}): GridFit {
  const mX = marginX + EDGE_MARGIN;
  const mY = marginY + EDGE_MARGIN;

  const usableW = Math.max(0, sheetW - 2 * mX);
  const usableH = Math.max(0, sheetH - 2 * mY);

  const unitW = prodW + 2 * bleed;
  const unitH = prodH + 2 * bleed;

  const cols = floorDivPositive(usableW + gapX, unitW + gapX);
  const rows = floorDivPositive(usableH + gapY, unitH + gapY);
  const nUp = cols * rows;

  // Ingombro reale del blocco di pose (pezzi + abbondanze + distanze tra
  // pose, senza distanza dopo l'ultima fila/colonna).
  const blockW = cols > 0 ? cols * unitW + (cols - 1) * gapX : 0;
  const blockH = rows > 0 ? rows * unitH + (rows - 1) * gapY : 0;

  // Come nei software di imposition, il montaggio è centrato sul foglio
  // macchina (non parte dall'angolo): lo spazio avanzato nell'area utile
  // viene diviso in parti uguali sui due lati. Poiché i margini sono
  // simmetrici, centrare nell'area utile equivale a centrare sul foglio.
  const offsetX = mX + Math.max(0, usableW - blockW) / 2;
  const offsetY = mY + Math.max(0, usableH - blockH) / 2;

  const placements: GridFit["placements"] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = offsetX + c * (unitW + gapX);
      const y = offsetY + r * (unitH + gapY);
      placements.push({
        x,
        y,
        contentW: prodW,
        contentH: prodH,
        unitW,
        unitH,
      });
    }
  }

  const coverage = nUp > 0 ? (nUp * prodW * prodH) / (sheetW * sheetH) : 0;

  return {
    usableW,
    usableH,
    nUp,
    cols,
    rows,
    placements,
    coverage,
    unitW,
    unitH,
    mX,
    mY,
    blockW,
    blockH,
    offsetX,
    offsetY,
  };
}

export default function App() {
  const [sheets, setSheets] = useState<Sheet[]>(loadSheets);

  const [productType, setProductType] = useState<ProductType>("editoriale");

  const [prodW, setProdW] = useState(148);
  const [prodH, setProdH] = useState(210);

  const [qtyCommercial, setQtyCommercial] = useState(100);
  const [printSidesCommercial, setPrintSidesCommercial] = useState<PrintSides>(1);

  // PDF del cliente: file principale (fronte, o fronte+retro) ed eventuale
  // retro in un file separato.
  type LoadedPdf = { name: string; doc: PDFDocument; bytes: ArrayBuffer };
  const [frontPdf, setFrontPdf] = useState<LoadedPdf | null>(null);
  const [backPdf, setBackPdf] = useState<LoadedPdf | null>(null);
  const [backMode, setBackMode] = useState<BackMode>("volta");
  const [cropMarks, setCropMarks] = useState(true);
  const [confirmFrontOnly, setConfirmFrontOnly] = useState(false);
  const [imposeBusy, setImposeBusy] = useState(false);
  const [imposeError, setImposeError] = useState<string | null>(null);

  const [copies, setCopies] = useState(100);
  const [facciate, setFacciate] = useState(64);
  const [binding, setBinding] = useState<Binding>("brossura");
  const [autocopertinato, setAutocopertinato] = useState(false);
  const [printSidesInt, setPrintSidesInt] = useState<PrintSides>(2);
  const [printSidesCov, setPrintSidesCov] = useState<PrintSides>(1);

  const [papers, setPapers] = useState<Paper[]>(loadPapers);
  const [interiorPaperId, setInteriorPaperId] = useState<string>(DEFAULT_INTERIOR_PAPER_ID);
  const [coverPaperId, setCoverPaperId] = useState<string>(DEFAULT_COVER_PAPER_ID);

  const [quickPaperFor, setQuickPaperFor] = useState<"interni" | "copertina" | null>(null);
  const [view, setView] = useState<View>("calcolo");

  const [hasFlaps, setHasFlaps] = useState(false);
  const [flapPresetId, setFlapPresetId] = useState<FlapPresetId>("60");
  const [flapCustomMm, setFlapCustomMm] = useState(60);

  const [marginX, setMarginX] = useState(5);
  const [marginY, setMarginY] = useState(5);
  const [bleed, setBleed] = useState(2);
  const [gapX, setGapX] = useState(2);
  const [gapY, setGapY] = useState(2);
  const [safety, setSafety] = useState(3);

  const [forceSheet, setForceSheet] = useState(false);
  const [forcedSheetId, setForcedSheetId] = useState(DEFAULT_SHEETS[0].id);
  const [sortCriterion, setSortCriterion] = useState<SortCriterion>("carta");


  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    saveSheets(sheets);
  }, [sheets]);

  useEffect(() => {
    if (!sheets.some((s) => s.id === forcedSheetId)) {
      setForcedSheetId(sheets[0]?.id || "");
    }
  }, [sheets, forcedSheetId]);

  useEffect(() => {
    savePapers(papers);
  }, [papers]);

  useEffect(() => {
    if (!papers.some((p) => p.id === interiorPaperId)) {
      setInteriorPaperId(papers[0]?.id || "");
    }
  }, [papers, interiorPaperId]);

  useEffect(() => {
    if (!papers.some((p) => p.id === coverPaperId)) {
      setCoverPaperId(papers[0]?.id || "");
    }
  }, [papers, coverPaperId]);

  useEffect(() => {
    if (binding === "spirale" && hasFlaps) {
      setHasFlaps(false);
    }
  }, [binding, hasFlaps]);

  const dimsClosed = useMemo(() => ({ w: prodW, h: prodH }), [prodW, prodH]);
  const dimsOpen = useMemo(() => openFromClosed(prodW, prodH), [prodW, prodH]);

  const interiorPaper = papers.find((p) => p.id === interiorPaperId) || null;
  const coverPaper = autocopertinato
    ? interiorPaper
    : papers.find((p) => p.id === coverPaperId) || null;

  // Il dorso, per spec, dipende SOLO dalla carta interni. Il caliper
  // copertina non entra in questa formula: viene tenuto solo a scopo
  // informativo/futuro (es. costificazione).
  const caliperIntMm = (interiorPaper?.caliperUm ?? 0) / 1000;
  const caliperCovMm = (coverPaper?.caliperUm ?? 0) / 1000;

  const facesValid = facciate > 0 && facciate % 4 === 0;

  const consideredSheets = useMemo(() => {
    if (!forceSheet) return sheets;
    return sheets.filter((s) => s.id === forcedSheetId);
  }, [forceSheet, sheets, forcedSheetId]);

  function getFlapMm() {
    if (!hasFlaps || binding === "spirale") return 0;
    if (flapPresetId === "custom") return Math.max(0, flapCustomMm);
    return getFlapPresetMm(flapPresetId);
  }

  function editorialDimsAndQty() {
    const COVER_FAC = 4;
    const totalFaces = Math.max(0, facciate);
    const interiorFac = Math.max(0, totalFaces - COVER_FAC);
    // Fogli fisici (carte) degli interni: ogni foglio = 2 facciate.
    const interiorLeaves = interiorFac / 2;
    // Pezzi da montare per copia: spillato = bifogli aperti (4 facciate),
    // brossura/spirale = fogli chiusi singoli (2 facciate).
    let interiorPiecesPerCopy = interiorLeaves;

    const spine = interiorLeaves * caliperIntMm;
    const flapMm = getFlapMm();

    let interiorDims = dimsClosed;
    let coverDims = dimsClosed;
    let coverPiecesPerCopy = 1;

    if (binding === "spillato") {
      interiorDims = dimsOpen;
      interiorPiecesPerCopy = interiorFac / 4;
      coverDims = {
        w: dimsOpen.w + 2 * flapMm,
        h: dimsOpen.h,
      };
      coverPiecesPerCopy = 1;
    }

    if (binding === "brossura") {
      interiorDims = dimsClosed;
      const open = openFromClosed(prodW, prodH);
      coverDims = {
        w: open.w + spine + 2 * flapMm,
        h: open.h,
      };
      coverPiecesPerCopy = 1;
    }

    if (binding === "spirale") {
      interiorDims = dimsClosed;
      coverDims = dimsClosed;
      coverPiecesPerCopy = 2;
    }

    const interiorPieces = Math.ceil(copies * interiorPiecesPerCopy);
    const coverPieces = copies * coverPiecesPerCopy;

    return {
      interiorDims,
      coverDims,
      interiorPieces,
      coverPieces,
      interiorFac,
      interiorLeaves,
      spine,
      flapMm,
    };
  }

  function evalForPieceDims(pw: number, ph: number, sheetList: Sheet[]): EvalResult[] {
    return sheetList
      .map((sheet) => {
        const fitPortrait = computeGridFit({
          sheetW: sheet.w,
          sheetH: sheet.h,
          prodW: Math.min(pw, ph),
          prodH: Math.max(pw, ph),
          marginX,
          marginY,
          bleed,
          gapX,
          gapY,
        });

        const fitLandscape = computeGridFit({
          sheetW: sheet.w,
          sheetH: sheet.h,
          prodW: Math.max(pw, ph),
          prodH: Math.min(pw, ph),
          marginX,
          marginY,
          bleed,
          gapX,
          gapY,
        });

        const bestFit =
          fitPortrait.nUp > fitLandscape.nUp ||
          (fitPortrait.nUp === fitLandscape.nUp &&
            fitPortrait.coverage > fitLandscape.coverage)
            ? fitPortrait
            : fitLandscape;

        return {
          sheet,
          fitPortrait,
          fitLandscape,
          bestFit,
          nUp: bestFit.nUp,
        };
      })
      .sort((a, b) => b.nUp - a.nUp || b.bestFit.coverage - a.bestFit.coverage);
  }

  const evalCommercial = useMemo(() => {
    const list = evalForPieceDims(dimsClosed.w, dimsClosed.h, consideredSheets).map((ev) => {
      const sheetsNeeded = ev.nUp > 0 ? Math.ceil(qtyCommercial / ev.nUp) : Infinity;
      return {
        ...ev,
        qty: qtyCommercial,
        sheetsNeeded,
        // Il numero di fogli fisici non cambia con fronte/retro (i pezzi
        // ci stanno comunque); a raddoppiare sono le passate macchina,
        // perché lo stesso foglio deve passare due volte sotto stampa.
        passesNeeded: sheetsNeeded * printSidesCommercial,
      };
    });
    return rankSheets(list, sortCriterion);
  }, [
    sortCriterion,
    dimsClosed,
    consideredSheets,
    qtyCommercial,
    printSidesCommercial,
    marginX,
    marginY,
    bleed,
    gapX,
    gapY,
  ]);

  // Classifica dei fogli per un pezzo di date misure e quantità.
  function rankFor(dims: { w: number; h: number }, pieces: number) {
    return rankSheets(
      evalForPieceDims(dims.w, dims.h, consideredSheets).map((ev) => ({
        ...ev,
        sheetsNeeded: ev.nUp > 0 ? Math.ceil(pieces / ev.nUp) : Infinity,
      })),
      sortCriterion
    );
  }

  async function loadClientPdf(file: File | null, which: "front" | "back") {
    setImposeError(null);
    setConfirmFrontOnly(false);
    const set = which === "front" ? setFrontPdf : setBackPdf;
    set(null);
    if (!file) return;
    try {
      const bytes = await file.arrayBuffer();
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      if (doc.getPageCount() < 1) throw new Error("vuoto");
      set({ name: file.name, doc, bytes });
    } catch {
      setImposeError(
        `Non riesco a leggere il PDF "${file.name}" (file danneggiato, protetto o non è un PDF).`
      );
    }
  }

  // Controlli sul PDF del cliente: quale pagina è il fronte e quale il
  // retro, abbondanze, formato, orientamento, coerenza con fronte/retro.
  const pdfCheck = useMemo(() => {
    if (!frontPdf) return null;
    const frontPages = frontPdf.doc.getPages();
    const frontPage = frontPages[0];
    let backPage = null as null | (typeof frontPages)[number];
    let backOrigin: "file-separato" | "pagina-2" | null = null;
    if (backPdf) {
      backPage = backPdf.doc.getPages()[0];
      backOrigin = "file-separato";
    } else if (frontPages.length >= 2) {
      backPage = frontPages[1];
      backOrigin = "pagina-2";
    }
    const an = (p: typeof frontPage) => analyzePage(p, dimsClosed.w, dimsClosed.h, bleed);
    const front = { page: frontPage, analysis: an(frontPage) };
    const back = backPage ? { page: backPage, analysis: an(backPage) } : null;

    const wantsBack = printSidesCommercial === 2;
    let sidesStatus: "ok-fr" | "ok-solo" | "manca-retro" | "retro-in-piu";
    if (wantsBack) sidesStatus = back ? "ok-fr" : "manca-retro";
    else sidesStatus = back ? "retro-in-piu" : "ok-solo";

    return {
      front,
      back,
      backOrigin,
      frontPageCount: frontPages.length,
      sidesStatus,
      ignoredSecondPage: !!backPdf && frontPages.length >= 2,
    };
  }, [frontPdf, backPdf, dimsClosed, bleed, printSidesCommercial]);

  async function generateImposedPdf() {
    setImposeError(null);

    const ev = evalCommercial[0];
    if (!pdfCheck) {
      setImposeError("Carica prima il PDF del cliente.");
      return;
    }
    if (!ev || ev.bestFit.nUp <= 0) {
      setImposeError(
        "Nessun montaggio valido per il foglio selezionato: sistema prima il formato/foglio."
      );
      return;
    }
    if (pdfCheck.sidesStatus === "manca-retro") {
      setImposeError(
        "Hai scelto fronte e retro ma il file contiene solo il fronte: carica anche il retro (oppure scegli «Solo fronte»)."
      );
      return;
    }
    if (pdfCheck.sidesStatus === "retro-in-piu" && !confirmFrontOnly) {
      setImposeError(
        "Il file ha anche il retro ma hai scelto «Solo fronte»: conferma qui sopra che vuoi montare solo il fronte, oppure passa a fronte e retro."
      );
      return;
    }

    setImposeBusy(true);
    try {
      const outBytes = await buildImposedPdf({
        sheetW: ev.sheet.w,
        sheetH: ev.sheet.h,
        placements: ev.bestFit.placements,
        bleed,
        front: pdfCheck.front,
        back: printSidesCommercial === 2 ? pdfCheck.back : null,
        backMode,
        cropMarks,
      });
      const blob = new Blob([new Uint8Array(outBytes)], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `imposizione_${ev.sheet.name}_${qtyCommercial}pz.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setImposeError(
        "Errore durante la generazione del PDF: " + (e?.message || "sconosciuto")
      );
    } finally {
      setImposeBusy(false);
    }
  }

  function SheetSVG({
    sheet,
    fit,
    label,
    isUsed,
    sheetsForThisFit,
    passesForThisFit,
    artDims,
  }: {
    sheet: Sheet;
    fit: GridFit;
    label: string;
    isUsed?: boolean;
    sheetsForThisFit?: number;
    passesForThisFit?: number;
    /** Misure del lavoro come impostate (per capire se è ruotato). */
    artDims?: { w: number; h: number };
  }) {
    const maxPx = 620 * zoom;
    const scale = Math.min(maxPx / sheet.w, maxPx / sheet.h);

    // Sfrido = complementare della copertura: l'area del foglio non
    // occupata dai pezzi utili (che finisce scartata dopo il taglio).
    const wasteFraction = Math.max(0, 1 - fit.coverage);
    const sheetAreaM2 = (sheet.w * sheet.h) / 1_000_000;
    const wasteAreaM2 = sheetAreaM2 * wasteFraction;
    const coveredAreaM2 = sheetAreaM2 * fit.coverage;

    return (
      <div className="space-y-1">
        <div className="text-xs text-gray-700">
          {label} · resa: <b>{fit.nUp}</b> ({fit.cols}×{fit.rows}) · copertura:{" "}
          <b>{pct(fit.coverage)}</b> ({m2(coveredAreaM2)}) · sfrido:{" "}
          <b>{pct(wasteFraction)}</b> ({m2(wasteAreaM2)})
          {isUsed && (
            <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold align-middle">
              ✓ usato per fogli/passate
            </span>
          )}
        </div>

        {fit.nUp > 0 && (
          <div className="text-xs text-gray-700">
            Montaggio centrato · ingombro pose {Number(fit.blockW.toFixed(2))}×{mm(fit.blockH)} · bordo
            libero per lato: <b>{mm(fit.offsetX)}</b> sx/dx ×{" "}
            <b>{mm(fit.offsetY)}</b> sopra/sotto
          </div>
        )}

        {sheetsForThisFit !== undefined && (
          <div className="text-xs text-gray-700">
            <div>
              Con questo montaggio: fogli necessari{" "}
              <b>{isFinite(sheetsForThisFit) ? sheetsForThisFit : "—"}</b>
              {passesForThisFit !== undefined && (
                <>
                  {" "}
                  · passate macchina{" "}
                  <b>{isFinite(passesForThisFit) ? passesForThisFit : "—"}</b>
                </>
              )}
            </div>
            {isFinite(sheetsForThisFit) && (
              <div>
                Consumo carta totale:{" "}
                <b>{m2(sheetsForThisFit * sheetAreaM2)}</b> · Sfrido totale:{" "}
                <b>{m2(sheetsForThisFit * wasteAreaM2)}</b>
              </div>
            )}
          </div>
        )}

        <SheetDrawing
          sheet={sheet}
          fit={fit}
          bleed={bleed}
          safety={safety}
          marginX={marginX}
          marginY={marginY}
          widthPx={sheet.w * scale}
          heightPx={sheet.h * scale}
          turned={isTurned(fit, artDims)}
          chosen={isUsed}
        />
      </div>
    );
  }

  function PhysicalError({
    dims,
  }: {
    dims: { w: number; h: number };
  }) {
    const largestSheet = consideredSheets.reduce<Sheet | null>((best, s) => {
      if (!best) return s;
      return s.w * s.h > best.w * best.h ? s : best;
    }, null);

    if (!largestSheet) {
      return (
        <div className="text-red-700 bg-red-50 border border-red-200 rounded p-3">
          Nessun foglio macchina disponibile.
        </div>
      );
    }

    const maxSide = Math.max(largestSheet.w, largestSheet.h);
    const minSide = Math.min(largestSheet.w, largestSheet.h);
    const pieceMax = Math.max(dims.w + 2 * bleed, dims.h + 2 * bleed);
    const pieceMin = Math.min(dims.w + 2 * bleed, dims.h + 2 * bleed);

    return (
      <div className="text-red-700 bg-red-50 border border-red-200 rounded p-3 space-y-1">
        <div>
          Il formato non entra su nessun foglio macchina disponibile.
        </div>
        <div className="text-xs">
          Pezzo con abbondanza: circa {mm(pieceMax)} × {mm(pieceMin)}. Foglio massimo disponibile:{" "}
          {largestSheet.name} — {largestSheet.w}×{largestSheet.h} mm.
        </div>
        <div className="text-xs">
          Serve almeno un foglio con lato lungo ≥ {mm(pieceMax)} e lato corto ≥ {mm(pieceMin)}, oltre a margini e distanza.
        </div>
      </div>
    );
  }

  const editorial = productType === "editoriale" ? editorialDimsAndQty() : null;
  const facLower = Math.max(4, Math.floor(facciate / 4) * 4);
  const facUpper = Math.max(4, Math.ceil(facciate / 4) * 4);
  const isLandscape = prodW > prodH;
  const flapMmNow = getFlapMm();

  function addQuickPaper(p: Paper) {
    setPapers((prev) => [...prev, p]);
    if (quickPaperFor === "copertina") setCoverPaperId(p.id);
    else setInteriorPaperId(p.id);
    setQuickPaperFor(null);
  }

  const tabs: Array<{ id: View; label: string; count?: number }> = [
    { id: "calcolo", label: "Calcolo montaggio" },
    { id: "carte", label: "Archivio carte", count: papers.length },
    { id: "fogli", label: "Fogli macchina", count: sheets.length },
  ];

  return (
    <div className="min-h-screen bg-slate-100 font-sans text-slate-900">
      <header className="bg-slate-900 text-white">
        <div className="max-w-[1600px] mx-auto px-4 md:px-6 flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-500 grid grid-cols-2 grid-rows-2 gap-[2px] p-[5px]">
              <span className="bg-white/90 rounded-[1px]" />
              <span className="bg-white/90 rounded-[1px]" />
              <span className="bg-white/90 rounded-[1px]" />
              <span className="bg-white/50 rounded-[1px]" />
            </div>
            <div className="leading-tight">
              <div className="font-semibold tracking-tight">Imposition Planner</div>
              <div className="text-[11px] text-slate-400">Leonardo S.r.l. · uso interno · v6.1</div>
            </div>
          </div>
          <nav className="flex gap-1 ml-auto">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setView(t.id)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  view === t.id
                    ? "bg-white text-slate-900"
                    : "text-slate-300 hover:text-white hover:bg-white/10"
                }`}
              >
                {t.label}
                {t.count !== undefined && (
                  <span
                    className={`ml-1.5 text-[11px] ${view === t.id ? "text-slate-500" : "text-slate-500"}`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {view === "carte" && (
        <main className="max-w-[1200px] mx-auto p-4 md:p-6">
          <h1 className="text-xl font-semibold mb-1">Archivio carte</h1>
          <p className="text-sm text-slate-600 mb-4">
            Ogni carta si censisce una volta sola con grammatura e spessore reale: da lì in poi
            il dorso si calcola da solo scegliendo la carta nel calcolo.
          </p>
          <PaperLibrary
            papers={papers}
            setPapers={setPapers}
            inUseIds={productType === "editoriale" ? [interiorPaperId, coverPaperId] : []}
          />
        </main>
      )}

      {view === "fogli" && (
        <main className="max-w-[1200px] mx-auto p-4 md:p-6">
          <h1 className="text-xl font-semibold mb-1">Fogli macchina</h1>
          <p className="text-sm text-slate-600 mb-4">
            I formati di foglio disponibili in macchina. Il calcolo li confronta tutti e propone
            il migliore.
          </p>
          <SheetLibrary sheets={sheets} setSheets={setSheets} />
        </main>
      )}

      {view === "calcolo" && (
      <main className="max-w-[1600px] mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] xl:grid-cols-[420px_minmax(0,1fr)] gap-5 items-start">
        <div className="space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-1 pb-4">
          <Card title="Prodotto" step={1}>
            <div className="space-y-3">
              <Segmented
                value={productType}
                onChange={setProductType}
                options={[
                  { value: "commerciale", label: "Commerciale" },
                  { value: "editoriale", label: "Editoriale" },
                ]}
              />
              {productType === "editoriale" && (
                <>
                  <Field label="Rilegatura">
                    <Segmented
                      value={binding}
                      onChange={setBinding}
                      options={[
                        { value: "spillato", label: "Punto metallico" },
                        { value: "brossura", label: "Brossura" },
                        { value: "spirale", label: "Spirale" },
                      ]}
                    />
                  </Field>
                  <Toggle
                    checked={autocopertinato}
                    onChange={setAutocopertinato}
                    label="Autocopertinato"
                    hint="Copertina nella stessa carta degli interni"
                  />
                </>
              )}
            </div>
          </Card>

          <Card
            title="Formato chiuso"
            step={2}
            right={
              <span className="text-[11px] text-slate-500 tabular-nums">
                {isLandscape ? "orizzontale" : prodW === prodH ? "quadrato" : "verticale"}
              </span>
            }
          >
            <div className="space-y-3">
              <FormatPicker
                productType={productType}
                w={prodW}
                h={prodH}
                onPick={(w, h) => {
                  setProdW(w);
                  setProdH(h);
                }}
              />
              <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-end">
                <NumberField
                  label="Base"
                  unit="mm"
                  value={prodW}
                  onChange={setProdW}
                  min={1}
                  error={!(prodW > 0) ? "Obbligatoria" : undefined}
                />
                <button
                  type="button"
                  onClick={() => {
                    setProdW(prodH);
                    setProdH(prodW);
                  }}
                  title="Ruota: scambia base e altezza"
                  className="mb-[1px] h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 hover:text-indigo-700"
                >
                  ⇄
                </button>
                <NumberField
                  label="Altezza"
                  unit="mm"
                  value={prodH}
                  onChange={setProdH}
                  min={1}
                  error={!(prodH > 0) ? "Obbligatoria" : undefined}
                />
              </div>
              {productType === "editoriale" && (
                <p className="text-[11px] text-slate-500">
                  Aperto (base × 2): <b className="text-slate-700 tabular-nums">{dimsOpen.w} × {dimsOpen.h} mm</b>.
                  La base è il lato dove si piega/rilega.
                </p>
              )}
            </div>
          </Card>

          <Card title="Tiratura e stampa" step={3}>
            {productType === "commerciale" ? (
              <div className="space-y-3">
                <NumberField
                  label="Quantità pezzi"
                  unit="pz"
                  value={qtyCommercial}
                  onChange={(n) => setQtyCommercial(Math.round(n))}
                  step={100}
                  stepper
                />
                <Field label="Stampa">
                  <Segmented
                    value={printSidesCommercial}
                    onChange={setPrintSidesCommercial}
                    options={[
                      { value: 1, label: "Solo fronte" },
                      { value: 2, label: "Fronte e retro" },
                    ]}
                  />
                </Field>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <NumberField
                    label="Copie"
                    unit="cp"
                    value={copies}
                    onChange={(n) => setCopies(Math.round(n))}
                    step={50}
                  />
                  <NumberField
                    label="Facciate totali"
                    unit="pp"
                    value={facciate}
                    onChange={(n) => setFacciate(Math.round(n))}
                    step={4}
                    min={4}
                    stepper
                    error={!facesValid ? "Deve essere multiplo di 4" : undefined}
                    hint="Copertina compresa (4 facciate)"
                  />
                </div>
                {!facesValid && (
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    Usa:
                    {facLower !== facUpper && facLower >= 4 && (
                      <Button size="sm" onClick={() => setFacciate(facLower)}>
                        {facLower}
                      </Button>
                    )}
                    <Button size="sm" onClick={() => setFacciate(facUpper)}>
                      {facUpper}
                    </Button>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Stampa interni">
                    <Segmented
                      size="sm"
                      value={printSidesInt}
                      onChange={setPrintSidesInt}
                      options={[
                        { value: 1, label: "Fronte" },
                        { value: 2, label: "F / R" },
                      ]}
                    />
                  </Field>
                  <Field label="Stampa copertina">
                    <Segmented
                      size="sm"
                      value={printSidesCov}
                      onChange={setPrintSidesCov}
                      options={[
                        { value: 1, label: "Fronte" },
                        { value: 2, label: "F / R" },
                      ]}
                    />
                  </Field>
                </div>
              </div>
            )}
          </Card>

          {productType === "editoriale" && editorial && (
            <Card title="Carta e dorso" step={4}>
              <div className="space-y-3">
                <PaperPicker
                  label="Carta interni"
                  papers={papers}
                  value={interiorPaperId}
                  onChange={setInteriorPaperId}
                  onManage={() => setView("carte")}
                />
                {autocopertinato ? (
                  <p className="text-xs text-slate-500">
                    Copertina: stessa carta degli interni (autocopertinato).
                  </p>
                ) : (
                  <PaperPicker
                    label="Carta copertina"
                    papers={papers}
                    value={coverPaperId}
                    onChange={setCoverPaperId}
                  />
                )}

                {quickPaperFor ? (
                  <PaperForm
                    existing={papers}
                    onSave={addQuickPaper}
                    onCancel={() => setQuickPaperFor(null)}
                  />
                ) : (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setQuickPaperFor("interni")}>
                      + Nuova carta interni
                    </Button>
                    {!autocopertinato && (
                      <Button size="sm" onClick={() => setQuickPaperFor("copertina")}>
                        + Nuova carta copertina
                      </Button>
                    )}
                  </div>
                )}

                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600">
                      {binding === "brossura" ? "Dorso" : "Spessore blocco"}
                    </span>
                    <span className="text-2xl font-semibold tabular-nums text-slate-900">
                      {fmt(editorial.spine, 1)} <span className="text-sm font-normal text-slate-500">mm</span>
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                    {editorial.interiorFac} facciate interne = {editorial.interiorLeaves} fogli ×{" "}
                    {interiorPaper ? `${interiorPaper.caliperUm} µm` : "—"}
                    {binding !== "brossura" && " · informativo, non entra in copertina"}
                  </div>
                </div>

                {binding !== "spirale" && (
                  <div className="space-y-2">
                    <Toggle
                      checked={hasFlaps}
                      onChange={setHasFlaps}
                      label="Alette in copertina"
                    />
                    {hasFlaps && (
                      <div className="grid grid-cols-[1fr_120px] gap-2 items-end">
                        <Segmented
                          size="sm"
                          value={flapPresetId}
                          onChange={(v) => {
                            setFlapPresetId(v);
                            if (v !== "custom") setFlapCustomMm(getFlapPresetMm(v));
                          }}
                          options={FLAP_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
                        />
                        <NumberField
                          unit="mm"
                          value={flapPresetId === "custom" ? flapCustomMm : getFlapPresetMm(flapPresetId)}
                          onChange={setFlapCustomMm}
                          disabled={flapPresetId !== "custom"}
                        />
                        <p className="col-span-2 text-[11px] text-slate-500">
                          Due alette (sinistra e destra): +{fmt(2 * flapMmNow, 0)} mm sulla
                          larghezza della copertina.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          )}

          <Card title="Foglio macchina" step={productType === "editoriale" ? 5 : 4}>
            <div className="space-y-3">
              <Segmented
                value={forceSheet ? "manual" : "auto"}
                onChange={(v) => setForceSheet(v === "manual")}
                options={[
                  { value: "auto", label: "Scegli il migliore" },
                  { value: "manual", label: "Lo scelgo io" },
                ]}
              />
              {forceSheet ? (
                <Field label="Foglio">
                  <Select value={forcedSheetId} onChange={(e) => setForcedSheetId(e.target.value)}>
                    {sheets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.w}×{s.h})
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field label="Migliore secondo">
                  <Select
                    value={sortCriterion}
                    onChange={(e) => setSortCriterion(e.target.value as SortCriterion)}
                  >
                    {SORT_CRITERIA.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <button
                type="button"
                onClick={() => setView("fogli")}
                className="text-[11px] text-indigo-600 hover:underline"
              >
                Gestisci fogli macchina ({sheets.length})
              </button>
            </div>
          </Card>

          <Collapsible
            title="Margini e distanze"
            summary={`${marginX}/${marginY} · abb. ${bleed} · ${gapX}/${gapY} mm`}
          >
            <div className="grid grid-cols-2 gap-3 pt-2">
              <NumberField
                label="Margine sx/dx"
                unit="mm"
                value={marginX}
                onChange={setMarginX}
                hint="Bordo vuoto a sinistra e a destra"
              />
              <NumberField
                label="Margine sopra/sotto"
                unit="mm"
                value={marginY}
                onChange={setMarginY}
                hint="Bordo vuoto sopra e sotto"
              />
              <NumberField
                label="Abbondanza"
                unit="mm"
                value={bleed}
                onChange={setBleed}
                hint="Per lato, su ogni pezzo"
              />
              <NumberField
                label="Zona di sicurezza"
                unit="mm"
                value={safety}
                onChange={setSafety}
                hint="Solo in anteprima"
              />
              <NumberField
                label="Distanza tra colonne"
                unit="mm"
                value={gapX}
                onChange={setGapX}
              />
              <NumberField
                label="Distanza tra righe"
                unit="mm"
                value={gapY}
                onChange={setGapY}
              />
              <p className="col-span-2 text-[11px] text-slate-500">
                Ai margini si aggiunge sempre un bordo macchina fisso di {EDGE_MARGIN} mm per lato.
              </p>
            </div>
          </Collapsible>
        </div>

        <div className="space-y-5 min-w-0">
          <div className="flex items-center justify-end gap-2 text-xs text-slate-500">
            Zoom anteprima
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.1}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-32 accent-indigo-600"
            />
          </div>
          {productType === "commerciale" && (
            <Card title="Risultato commerciale">

              {(() => {
                const list = evalCommercial;

                if (!list.length || list[0].nUp <= 0) {
                  return <PhysicalError dims={dimsClosed} />;
                }

                const ev = list[0];

                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
                      <Kpi accent label="Foglio macchina" value={ev.sheet.name} sub={`${ev.sheet.w}×${ev.sheet.h} mm`} />
                      <Kpi
                        label="Pose per foglio"
                        value={ev.nUp}
                        sub={`${ev.bestFit.cols}×${ev.bestFit.rows} · ${ev.bestFit === ev.fitPortrait ? "verticale" : "orizzontale"}`}
                      />
                      <Kpi label="Fogli necessari" value={ev.sheetsNeeded.toLocaleString("it-IT")} sub={`ceil(${ev.qty} / ${ev.nUp})`} />
                      <Kpi
                        label="Passate macchina"
                        value={ev.passesNeeded.toLocaleString("it-IT")}
                        sub={printSidesCommercial === 2 ? "fronte e retro" : "solo fronte"}
                      />
                      <Kpi label="Resa foglio" value={pct(ev.bestFit.coverage)} sub={`sfrido ${pct(1 - ev.bestFit.coverage)}`} />
                      <Kpi label="Carta totale" value={m2(paperM2(ev))} sub="senza avviamento" />
                    </div>
                    <div className="rounded-xl border border-dashed border-slate-300 p-4 space-y-3 bg-slate-50">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold">
                          Imposizione PDF <span className="text-gray-400">(beta)</span>
                        </h3>
                        <span className="text-[11px] text-gray-500">
                          usa il foglio/montaggio "best": {ev.sheet.name} ·{" "}
                          {ev.bestFit === ev.fitPortrait ? "verticale" : "orizzontale"} (resa{" "}
                          {ev.nUp})
                        </span>
                      </div>

                      <div className="grid gap-3 md:grid-cols-2">
                        <PdfDrop
                          label={
                            printSidesCommercial === 2
                              ? "1. File del cliente (fronte, oppure fronte e retro insieme)"
                              : "1. File del cliente"
                          }
                          loaded={frontPdf ? `${frontPdf.name} · ${frontPdf.doc.getPageCount()} pag.` : null}
                          onFile={(f) => loadClientPdf(f, "front")}
                        />
                        {(printSidesCommercial === 2 || backPdf) && (
                          <PdfDrop
                            label="2. Retro (solo se è in un file separato)"
                            loaded={backPdf ? `${backPdf.name} · ${backPdf.doc.getPageCount()} pag.` : null}
                            onFile={(f) => loadClientPdf(f, "back")}
                            onClear={backPdf ? () => setBackPdf(null) : undefined}
                          />
                        )}
                      </div>

                      {pdfCheck && (
                        <div className="space-y-2">
                          {pdfCheck.sidesStatus === "ok-fr" && (
                            <Alert tone="success">
                              ✓ Bene: hai caricato <b>fronte e retro</b>
                              {pdfCheck.backOrigin === "pagina-2"
                                ? " nello stesso file (pagina 1 = fronte, pagina 2 = retro)."
                                : " in due file separati."}
                            </Alert>
                          )}
                          {pdfCheck.sidesStatus === "ok-solo" && (
                            <Alert tone="success">
                              ✓ Bene: il file ha solo il fronte, come hai scelto (<b>solo fronte</b>).
                            </Alert>
                          )}
                          {pdfCheck.sidesStatus === "manca-retro" && (
                            <Alert tone="error">
                              <b>Manca il retro.</b> Hai scelto <b>fronte e retro</b>, ma il file
                              contiene solo il fronte. Carica il retro nel riquadro «2. Retro»
                              qui sopra, oppure scegli «Solo fronte».
                            </Alert>
                          )}
                          {pdfCheck.sidesStatus === "retro-in-piu" && (
                            <Alert tone="warning">
                              <div>
                                <b>Attenzione:</b> hai scelto <b>solo fronte</b>, ma il file ha
                                anche il retro. Se vai avanti, <b>il retro non verrà montato</b>.
                                Sei sicuro?
                              </div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <Button size="sm" onClick={() => setPrintSidesCommercial(2)}>
                                  Passa a fronte e retro
                                </Button>
                                <label className="inline-flex items-center gap-1.5 text-xs">
                                  <input
                                    type="checkbox"
                                    checked={confirmFrontOnly}
                                    onChange={(e) => setConfirmFrontOnly(e.target.checked)}
                                  />
                                  Sì, monta solo il fronte
                                </label>
                              </div>
                            </Alert>
                          )}
                          {pdfCheck.frontPageCount > 2 && !pdfCheck.ignoredSecondPage && (
                            <Alert tone="warning">
                              Il file ha <b>{pdfCheck.frontPageCount} pagine</b>: uso solo la 1
                              (fronte){printSidesCommercial === 2 ? " e la 2 (retro)" : ""}. Le
                              altre non vengono montate.
                            </Alert>
                          )}
                          {pdfCheck.ignoredSecondPage && printSidesCommercial === 2 && (
                            <Alert tone="info">
                              Il primo file ha già una seconda pagina, ma uso il retro del file
                              separato. La pagina 2 del primo file viene ignorata.
                            </Alert>
                          )}

                          <PageCheck
                            title="Fronte"
                            an={pdfCheck.front.analysis}
                            prod={dimsClosed}
                            bleed={bleed}
                            slot={ev.bestFit.placements[0]}
                          />
                          {pdfCheck.back && (printSidesCommercial === 2 || pdfCheck.sidesStatus === "retro-in-piu") && (
                            <PageCheck
                              title="Retro"
                              an={pdfCheck.back.analysis}
                              prod={dimsClosed}
                              bleed={bleed}
                              slot={ev.bestFit.placements[0]}
                            />
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-end gap-4">
                        {printSidesCommercial === 2 && (
                          <div className="min-w-[260px]">
                            <div className="text-[11px] text-gray-600 mb-1">Come si gira il foglio per il retro</div>
                            <Segmented
                              size="sm"
                              value={backMode}
                              onChange={setBackMode}
                              options={[
                                { value: "volta", label: "Volta (destra-sinistra)", title: "Il foglio si gira come la pagina di un libro: stessa pinza" },
                                { value: "ribalta", label: "Ribalta (testa-piede)", title: "Il foglio si gira dall'alto in basso: cambia la pinza" },
                              ]}
                            />
                          </div>
                        )}
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={cropMarks}
                            onChange={(e) => setCropMarks(e.target.checked)}
                          />
                          Aggiungi i segni di taglio
                        </label>
                      </div>

                      {imposeError && <Alert tone="error">{imposeError}</Alert>}

                      <button
                        onClick={generateImposedPdf}
                        disabled={
                          !pdfCheck ||
                          imposeBusy ||
                          pdfCheck.sidesStatus === "manca-retro" ||
                          (pdfCheck.sidesStatus === "retro-in-piu" && !confirmFrontOnly)
                        }
                        className="text-sm px-3.5 py-1.5 rounded-lg bg-indigo-600 font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                      >
                        {imposeBusy ? "Generazione…" : "Genera PDF di imposizione"}
                      </button>

                      <div className="text-[11px] text-gray-500">
                        Genera il foglio macchina impaginato (1 pagina, o 2 con il retro) da
                        usare come matrice di stampa. Il lavoro non viene mai deformato: è
                        montato in scala 1:1 e, se serve, ruotato di 90°. Il retro è già
                        posizionato per il tipo di girata scelto.
                      </div>
                    </div>

                    <SheetRankingTable list={list} criterion={sortCriterion} />

                    {list.filter((ev) => ev.nUp > 0).slice(0, 6).map((ev, idx) => (
                      <div
                        key={ev.sheet.id}
                        className={`p-3 rounded border ${idx === 0 ? "bg-slate-50" : ""}`}
                      >
                        <div className="text-sm font-medium mb-1">
                          Foglio macchina: <b>{ev.sheet.name}</b> — {ev.sheet.w}×{ev.sheet.h} mm ·
                          Montaggio:{" "}
                          <b>
                            {ev.bestFit === ev.fitPortrait ? "verticale" : "orizzontale"} (resa{" "}
                            {ev.nUp})
                          </b>{" "}
                          · Fogli necessari:{" "}
                          <b>{isFinite(ev.sheetsNeeded) ? ev.sheetsNeeded : "—"}</b> · Passate
                          macchina:{" "}
                          <b>{isFinite(ev.passesNeeded) ? ev.passesNeeded : "—"}</b> (
                          {printSidesCommercial === 2 ? "fronte/retro" : "solo fronte"}) · Resa:{" "}
                          <b>{pct(ev.bestFit.coverage)}</b> · Carta totale: <b>{m2(paperM2(ev))}</b>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <SheetSVG
                            artDims={dimsClosed}
                            sheet={ev.sheet}
                            fit={ev.fitPortrait}
                            label="Montaggio verticale"
                            isUsed={ev.bestFit === ev.fitPortrait}
                            sheetsForThisFit={
                              ev.fitPortrait.nUp > 0
                                ? Math.ceil(ev.qty / ev.fitPortrait.nUp)
                                : Infinity
                            }
                            passesForThisFit={
                              (ev.fitPortrait.nUp > 0
                                ? Math.ceil(ev.qty / ev.fitPortrait.nUp)
                                : Infinity) * printSidesCommercial
                            }
                          />
                          <SheetSVG
                            artDims={dimsClosed}
                            sheet={ev.sheet}
                            fit={ev.fitLandscape}
                            label="Montaggio orizzontale"
                            isUsed={ev.bestFit === ev.fitLandscape}
                            sheetsForThisFit={
                              ev.fitLandscape.nUp > 0
                                ? Math.ceil(ev.qty / ev.fitLandscape.nUp)
                                : Infinity
                            }
                            passesForThisFit={
                              (ev.fitLandscape.nUp > 0
                                ? Math.ceil(ev.qty / ev.fitLandscape.nUp)
                                : Infinity) * printSidesCommercial
                            }
                          />
                        </div>

                        {idx === 0 && (
                          <div className="mt-3 flex flex-wrap items-start gap-6">
                            {printSidesCommercial === 2 && (
                              <FrontBackPreview
                                sheet={ev.sheet}
                                fit={ev.bestFit}
                                bleed={bleed}
                                marginX={marginX}
                                marginY={marginY}
                                turned={isTurned(ev.bestFit, dimsClosed)}
                                backMode={backMode}
                              />
                            )}
                            <div className="flex-1 min-w-[280px] space-y-1">
                              <div className="text-xs font-semibold text-slate-800">Legenda</div>
                              <MontageLegend />
                            </div>
                          </div>
                        )}

                        <div className="text-xs text-gray-600 mt-1">
                          Formula fogli: ceil({ev.qty} / {ev.nUp}) · Formula passate:{" "}
                          {isFinite(ev.sheetsNeeded) ? ev.sheetsNeeded : "—"} ×{" "}
                          {printSidesCommercial}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </Card>
          )}

          {productType === "editoriale" && (
            <div className="space-y-6">
              {!facesValid ? (
                <Alert tone="error">
                  Le facciate totali devono essere un <b>multiplo di 4</b> (copertina compresa).
                  Correggi il numero nel passo 3.
                </Alert>
              ) : (
                <>
                  {editorial && (() => {
                    const intBest = rankFor(editorial.interiorDims, editorial.interiorPieces)[0];
                    const covBest = rankFor(editorial.coverDims, editorial.coverPieces)[0];
                    const ok = (ev?: { nUp: number }) => !!ev && ev.nUp > 0;
                    return (
                      <Card title="Riepilogo">
                        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
                          <Kpi
                            accent
                            label={binding === "brossura" ? "Dorso" : "Spessore blocco"}
                            value={`${fmt(editorial.spine, 1)} mm`}
                            sub={interiorPaper ? `${interiorPaper.name} ${interiorPaper.grammage} g` : "nessuna carta"}
                          />
                          <Kpi
                            label="Copertina stesa"
                            value={`${fmt(editorial.coverDims.w, 1)} × ${fmt(editorial.coverDims.h, 1)}`}
                            sub="mm, senza abbondanza"
                          />
                          <Kpi
                            label="Fogli interni"
                            value={ok(intBest) ? intBest.sheetsNeeded.toLocaleString("it-IT") : "—"}
                            sub={ok(intBest) ? `${intBest.sheet.name} · ${intBest.nUp} pose` : "non entra"}
                          />
                          <Kpi
                            label="Passate interni"
                            value={ok(intBest) ? (intBest.sheetsNeeded * printSidesInt).toLocaleString("it-IT") : "—"}
                            sub={printSidesInt === 2 ? "fronte e retro" : "solo fronte"}
                          />
                          <Kpi
                            label="Fogli copertina"
                            value={ok(covBest) ? covBest.sheetsNeeded.toLocaleString("it-IT") : "—"}
                            sub={ok(covBest) ? `${covBest.sheet.name} · ${covBest.nUp} pose` : "non entra"}
                          />
                          <Kpi
                            label="Carta totale"
                            value={
                              ok(intBest) && ok(covBest)
                                ? `${fmt(paperM2(intBest) + paperM2(covBest), 1)} m²`
                                : "—"
                            }
                            sub="interni + copertina"
                          />
                        </div>
                        {binding !== "spirale" && (
                          <CoverSpread
                            closedW={prodW}
                            h={prodH}
                            spine={binding === "brossura" ? editorial.spine : 0}
                            flap={editorial.flapMm}
                          />
                        )}
                      </Card>
                    );
                  })()}

                  <div className="rounded-xl border border-slate-200 bg-white">
                    <div className="p-3 border-b flex items-center justify-between">
                      <h2 className="text-lg font-semibold flex items-center gap-2">
                        <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
                        Interni
                      </h2>
                      <span className="text-xs text-gray-600">
                        Stampa: {printSidesInt === 2 ? "F/R" : "solo fronte"}
                      </span>
                    </div>

                    <div className="p-3 space-y-3">
                      {(() => {
                        const { interiorDims, interiorPieces } = editorialDimsAndQty();

                        const list = rankSheets(
                          evalForPieceDims(interiorDims.w, interiorDims.h, consideredSheets).map(
                            (ev) => ({
                              ...ev,
                              sheetsNeeded:
                                ev.nUp > 0 ? Math.ceil(interiorPieces / ev.nUp) : Infinity,
                            })
                          ),
                          sortCriterion
                        );

                        if (!list.length || list[0].nUp <= 0) {
                          return <PhysicalError dims={interiorDims} />;
                        }

                        const best = list[0];

                        return (
                          <div className="space-y-3">
                            <div className="text-xs text-gray-600">
                              Pezzi interni: {interiorPieces} · Dim.: {mm(interiorDims.w)} ×{" "}
                              {mm(interiorDims.h)}
                            </div>

                            <div className="text-sm font-medium">
                              Foglio macchina (best): <b>{best.sheet.name}</b> — {best.sheet.w}×
                              {best.sheet.h} mm
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <SheetSVG
                                artDims={interiorDims}
                                sheet={best.sheet}
                                fit={best.fitPortrait}
                                label="Montaggio verticale"
                                isUsed={best.bestFit === best.fitPortrait}
                                sheetsForThisFit={
                                  best.fitPortrait.nUp > 0
                                    ? Math.ceil(interiorPieces / best.fitPortrait.nUp)
                                    : Infinity
                                }
                                passesForThisFit={
                                  (best.fitPortrait.nUp > 0
                                    ? Math.ceil(interiorPieces / best.fitPortrait.nUp)
                                    : Infinity) * printSidesInt
                                }
                              />
                              <SheetSVG
                                artDims={interiorDims}
                                sheet={best.sheet}
                                fit={best.fitLandscape}
                                label="Montaggio orizzontale"
                                isUsed={best.bestFit === best.fitLandscape}
                                sheetsForThisFit={
                                  best.fitLandscape.nUp > 0
                                    ? Math.ceil(interiorPieces / best.fitLandscape.nUp)
                                    : Infinity
                                }
                                passesForThisFit={
                                  (best.fitLandscape.nUp > 0
                                    ? Math.ceil(interiorPieces / best.fitLandscape.nUp)
                                    : Infinity) * printSidesInt
                                }
                              />
                            </div>

                            <MontageLegend />

                            <div className="text-sm">
                              Fogli necessari (best):{" "}
                              <b>{isFinite(best.sheetsNeeded) ? best.sheetsNeeded : "—"}</b> ·
                              Formula: ceil({interiorPieces} / {best.nUp}) · Passate macchina:{" "}
                              <b>{isFinite(best.sheetsNeeded) ? best.sheetsNeeded * printSidesInt : "—"}</b>{" "}
                              ({best.sheetsNeeded} × {printSidesInt} lati) · Resa:{" "}
                              <b>{pct(best.bestFit.coverage)}</b> · Carta totale:{" "}
                              <b>{m2(paperM2(best))}</b>
                            </div>

                            <SheetRankingTable list={list} criterion={sortCriterion} />
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white">
                    <div className="p-3 border-b flex items-center justify-between">
                      <h2 className="text-lg font-semibold flex items-center gap-2">
                        <span className="inline-block w-2 h-2 rounded-full bg-indigo-500" />
                        Copertina
                      </h2>
                      <span className="text-xs text-gray-600">
                        Stampa: {printSidesCov === 2 ? "F/R" : "solo fronte"}
                      </span>
                    </div>

                    <div className="p-3 space-y-3">
                      {(() => {
                        const { coverDims, coverPieces, spine, flapMm } = editorialDimsAndQty();

                        const list = rankSheets(
                          evalForPieceDims(coverDims.w, coverDims.h, consideredSheets).map(
                            (ev) => ({
                              ...ev,
                              sheetsNeeded:
                                ev.nUp > 0 ? Math.ceil(coverPieces / ev.nUp) : Infinity,
                            })
                          ),
                          sortCriterion
                        );

                        if (!list.length || list[0].nUp <= 0) {
                          return <PhysicalError dims={coverDims} />;
                        }

                        const best = list[0];
                        const isBrossura = binding === "brossura";

                        return (
                          <div className="space-y-3">
                            <div className="text-xs text-gray-600">
                              Pezzi copertina: {coverPieces} · Dim.: {mm(coverDims.w)} ×{" "}
                              {mm(coverDims.h)}
                              {isBrossura && (
                                <>
                                  {" "}
                                  · Dorso aggiunto alla larghezza: <b>{mm(spine)}</b>
                                </>
                              )}
                              {flapMm > 0 && (
                                <>
                                  {" "}
                                  · Alette: <b>2×{mm(flapMm)}</b> (tot. +{mm(2 * flapMm)} larghezza)
                                </>
                              )}
                            </div>

                            <div className="text-sm font-medium">
                              Foglio macchina (best): <b>{best.sheet.name}</b> — {best.sheet.w}×
                              {best.sheet.h} mm
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <SheetSVG
                                artDims={coverDims}
                                sheet={best.sheet}
                                fit={best.fitPortrait}
                                label="Montaggio verticale"
                                isUsed={best.bestFit === best.fitPortrait}
                                sheetsForThisFit={
                                  best.fitPortrait.nUp > 0
                                    ? Math.ceil(coverPieces / best.fitPortrait.nUp)
                                    : Infinity
                                }
                                passesForThisFit={
                                  (best.fitPortrait.nUp > 0
                                    ? Math.ceil(coverPieces / best.fitPortrait.nUp)
                                    : Infinity) * printSidesCov
                                }
                              />
                              <SheetSVG
                                artDims={coverDims}
                                sheet={best.sheet}
                                fit={best.fitLandscape}
                                label="Montaggio orizzontale"
                                isUsed={best.bestFit === best.fitLandscape}
                                sheetsForThisFit={
                                  best.fitLandscape.nUp > 0
                                    ? Math.ceil(coverPieces / best.fitLandscape.nUp)
                                    : Infinity
                                }
                                passesForThisFit={
                                  (best.fitLandscape.nUp > 0
                                    ? Math.ceil(coverPieces / best.fitLandscape.nUp)
                                    : Infinity) * printSidesCov
                                }
                              />
                            </div>

                            <MontageLegend />

                            <div className="text-sm">
                              Fogli necessari (best):{" "}
                              <b>{isFinite(best.sheetsNeeded) ? best.sheetsNeeded : "—"}</b> ·
                              Formula: ceil({coverPieces} / {best.nUp}) · Passate macchina:{" "}
                              <b>{isFinite(best.sheetsNeeded) ? best.sheetsNeeded * printSidesCov : "—"}</b>{" "}
                              ({best.sheetsNeeded} × {printSidesCov} lati) · Resa:{" "}
                              <b>{pct(best.bestFit.coverage)}</b> · Carta totale:{" "}
                              <b>{m2(paperM2(best))}</b>
                            </div>

                            <SheetRankingTable list={list} criterion={sortCriterion} />
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Il dorso è calcolato solo sullo spessore carta degli interni, senza colla,
                    laminazione o maggiorazioni.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </main>
      )}
    </div>
  );
}

// Schema della copertina stesa: aletta | retro | dorso | fronte | aletta.
function CoverSpread({
  closedW,
  h,
  spine,
  flap,
}: {
  closedW: number;
  h: number;
  spine: number;
  flap: number;
}) {
  const parts = [
    ...(flap > 0 ? [{ label: "Aletta", w: flap, tone: "#e0e7ff" }] : []),
    { label: "Retro", w: closedW, tone: "#f8fafc" },
    ...(spine > 0 ? [{ label: "Dorso", w: spine, tone: "#c7d2fe" }] : []),
    { label: "Fronte", w: closedW, tone: "#f8fafc" },
    ...(flap > 0 ? [{ label: "Aletta", w: flap, tone: "#e0e7ff" }] : []),
  ];
  const total = parts.reduce((s, p) => s + p.w, 0);
  if (!(total > 0) || !(h > 0)) return null;
  // Scala unica per base e altezza: il disegno è in proporzione reale.
  const VW = 1000;
  const k = VW / total;
  const H = h * k;
  const PAD_L = 34; // spazio per la quota dell'altezza
  const PAD_B = 48; // spazio per le quote delle larghezze
  const fmtMm = (n: number) => Number(n.toFixed(1)).toLocaleString("it-IT");
  let x = 0;
  return (
    <div className="mt-4">
      <div className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">
        Copertina stesa (in scala, mm)
      </div>
      <svg
        viewBox={`${-PAD_L} -6 ${VW + PAD_L + 6} ${H + PAD_B + 6}`}
        className="w-full max-w-3xl h-auto max-h-[420px]"
        preserveAspectRatio="xMinYMin meet"
      >
        {parts.map((p, i) => {
          const x0 = x;
          const pw = p.w * k;
          x += pw;
          return (
            <g key={i}>
              <rect x={x0} y={0} width={pw} height={H} fill={p.tone} stroke="#64748b" strokeWidth={1} />
              {pw >= 46 && (
                <text x={x0 + pw / 2} y={H / 2} textAnchor="middle" dominantBaseline="middle" fontSize={18} fill="#475569">
                  {p.label}
                </text>
              )}
              <text
                x={x0 + pw / 2}
                y={H + 20}
                textAnchor="middle"
                fontSize={16}
                fill="#0f172a"
                fontWeight={p.label === "Dorso" ? 700 : 400}
              >
                {fmtMm(p.w)}
              </text>
            </g>
          );
        })}
        {/* quota altezza */}
        <line x1={-14} y1={0} x2={-14} y2={H} stroke="#94a3b8" strokeWidth={1} />
        <line x1={-20} y1={0} x2={-8} y2={0} stroke="#94a3b8" strokeWidth={1} />
        <line x1={-20} y1={H} x2={-8} y2={H} stroke="#94a3b8" strokeWidth={1} />
        <text
          x={-20}
          y={H / 2}
          textAnchor="middle"
          fontSize={16}
          fill="#0f172a"
          transform={`rotate(-90 -20 ${H / 2})`}
        >
          {fmtMm(h)}
        </text>
        <text x={VW / 2} y={H + 42} textAnchor="middle" fontSize={15} fill="#64748b">
          Totale {fmtMm(total)} × {fmtMm(h)}
        </text>
      </svg>
    </div>
  );
}

// Riquadro per caricare un PDF del cliente.
function PdfDrop({
  label,
  loaded,
  onFile,
  onClear,
}: {
  label: string;
  loaded: string | null;
  onFile: (f: File | null) => void;
  onClear?: () => void;
}) {
  return (
    <label className="block rounded-lg border border-slate-300 bg-white p-3 cursor-pointer hover:border-indigo-400">
      <div className="text-xs font-medium text-slate-700 mb-1.5">{label}</div>
      <input
        type="file"
        accept="application/pdf,.pdf"
        className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-slate-700"
        onChange={(e) => onFile(e.target.files ? e.target.files[0] : null)}
      />
      {loaded && (
        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-emerald-700">
          <span>✓ {loaded}</span>
          {onClear && (
            <button
              type="button"
              className="text-slate-500 underline hover:text-red-600"
              onClick={(e) => {
                e.preventDefault();
                const input = (e.currentTarget.closest("label") as HTMLLabelElement | null)?.querySelector("input");
                if (input) input.value = "";
                onClear();
              }}
            >
              togli
            </button>
          )}
        </div>
      )}
    </label>
  );
}

// Esito dei controlli su una pagina (fronte o retro) del PDF cliente.
function PageCheck({
  title,
  an,
  prod,
  bleed,
  slot,
}: {
  title: string;
  an: PageAnalysis;
  prod: { w: number; h: number };
  bleed: number;
  slot?: { contentW: number; contentH: number };
}) {
  const slotLandscape = slot ? slot.contentW > slot.contentH : false;
  const rotated = slot ? needsQuarterTurn(an, slot.contentW, slot.contentH) : false;
  const rows: Array<{ tone: "ok" | "warn" | "err" | "info"; text: React.ReactNode }> = [];

  rows.push(
    an.sizeMatches
      ? {
          tone: "ok",
          text: (
            <>
              Formato finito {num(an.trimW)} × {mm(an.trimH)}: corrisponde a quello impostato
              {an.trimSource === "trimbox" ? " (letto dal file)" : ""}.
            </>
          ),
        }
      : {
          tone: "err",
          text: (
            <>
              Formato del file {num(an.trimW)} × {mm(an.trimH)}, ma hai impostato{" "}
              {num(prod.w)} × {mm(prod.h)}. Controlla il file: monto la parte centrale
              senza deformarla, ma potrebbe essere tagliata.
            </>
          ),
        }
  );

  if (bleed > 0) {
    if (an.bleedStatus === "ok")
      rows.push({
        tone: "ok",
        text: (
          <>
            Abbondanza presente: {mm(an.bleedAvailable)} per lato (ne servono {mm(bleed)}).
            {an.bleedAvailable > bleed + 0.05 ? " Uso solo quella che serve." : ""}
          </>
        ),
      });
    else if (an.bleedStatus === "parziale")
      rows.push({
        tone: "warn",
        text: (
          <>
            Abbondanza insufficiente: il file ha solo {mm(an.bleedAvailable)}, ne servono{" "}
            {mm(bleed)}. Rischio di filo bianco al taglio: chiedi un file corretto al cliente.
          </>
        ),
      });
    else
      rows.push({
        tone: "err",
        text: (
          <>
            Il file è senza abbondanza (solo al vivo). Ne servono {mm(bleed)} per lato: se
            ci sono fondi o immagini al bordo resterà un filo bianco. Chiedi il file con
            abbondanze al cliente.
          </>
        ),
      });
  }

  if (slot)
    rows.push({
      tone: "info",
      text: rotated ? (
        <>
          Il lavoro è {an.orientation}, ma il montaggio migliore ha le pose{" "}
          {slotLandscape ? "orizzontali" : "verticali"}: lo <b>ruoto di 90°</b> (senza
          deformarlo).
        </>
      ) : (
        <>Il lavoro è {an.orientation}: lo monto così com'è, senza ruotarlo.</>
      ),
    });

  const icon = { ok: "✓", warn: "⚠", err: "✕", info: "↻" };
  const color = {
    ok: "text-emerald-700",
    warn: "text-amber-700",
    err: "text-red-700",
    info: "text-slate-600",
  };
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
      <div className="font-semibold text-slate-800 mb-1">
        {title}{" "}
        <span className="font-normal text-slate-500">
          · pagina {num(an.pageW)} × {mm(an.pageH)}
        </span>
      </div>
      <ul className="space-y-0.5">
        {rows.map((r, i) => (
          <li key={i} className={`flex gap-1.5 ${color[r.tone]}`}>
            <span className="w-3 shrink-0">{icon[r.tone]}</span>
            <span>{r.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
