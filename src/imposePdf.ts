// Imposizione del PDF del cliente sul foglio macchina.
//
// Regole:
// - Il file del cliente non viene MAI deformato: viene montato in scala 1:1.
// - Se l'orientamento del lavoro (es. biglietto orizzontale) è diverso da
//   quello della posa nel montaggio migliore (es. pose verticali), il lavoro
//   viene ruotato di 90° invece di essere stirato.
// - Le abbondanze vengono lette dal file (TrimBox/BleedBox, oppure dedotte
//   dalla misura della pagina) e confrontate con quelle impostate.
// - Il retro viene messo "in volta": lo stesso foglio girato destra-sinistra
//   (stessa pinza) oppure "a ribalta" (girato testa-piede).

import { PDFDocument, PDFName, PDFPage, degrees, rgb } from "pdf-lib";

export const PT_PER_MM = 72 / 25.4;
export const MM_PER_PT = 25.4 / 72;

/** Tolleranza (mm) per dire che due misure coincidono. */
const SIZE_TOL_MM = 0.6;

type Box = { x: number; y: number; width: number; height: number }; // in pt

export type BleedStatus = "ok" | "parziale" | "assente";

export type PageAnalysis = {
  /** Misura della pagina come la vede il cliente (mm, già ruotata se il PDF ha /Rotate). */
  pageW: number;
  pageH: number;
  /** Formato finito (al vivo) trovato nel file (mm, orientamento visivo). */
  trimW: number;
  trimH: number;
  /** Da dove abbiamo preso il formato finito. */
  trimSource: "trimbox" | "pagina-al-vivo" | "dedotto-centro" | "pagina";
  /** Il formato finito del file corrisponde a quello impostato (in qualsiasi orientamento). */
  sizeMatches: boolean;
  /** Abbondanza disponibile nel file, la minore dei 4 lati (mm). */
  bleedAvailable: number;
  bleedStatus: BleedStatus;
  /** Orientamento del lavoro nel file. */
  orientation: "orizzontale" | "verticale" | "quadrato";
  /** Rotazione /Rotate della pagina (gradi, senso orario). */
  pageRotate: number;
  /** Riquadro (pt, coordinate della pagina sorgente non ruotata) del formato finito da montare. */
  trimBoxPt: Box;
};

function hasOwnBox(page: PDFPage, name: string) {
  return page.node.get(PDFName.of(name)) !== undefined;
}

function intersect(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.width, b.x + b.width);
  const t = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, r - x), height: Math.max(0, t - y) };
}

const near = (a: number, b: number, tol = SIZE_TOL_MM) => Math.abs(a - b) <= tol;

/**
 * Analizza una pagina del PDF cliente rispetto al formato finito impostato
 * (prodW × prodH, mm) e all'abbondanza richiesta (mm).
 */
export function analyzePage(
  page: PDFPage,
  prodW: number,
  prodH: number,
  bleed: number
): PageAnalysis {
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;

  const crop = intersect(page.getCropBox(), page.getMediaBox());
  const cropW = crop.width * MM_PER_PT;
  const cropH = crop.height * MM_PER_PT;

  // Misure del prodotto espresse negli assi della pagina sorgente NON ruotata.
  const fitsAs = (w: number, h: number, pw: number, ph: number) =>
    near(w, pw) && near(h, ph);

  let trim: Box;
  let trimSource: PageAnalysis["trimSource"];

  if (hasOwnBox(page, "TrimBox")) {
    trim = intersect(page.getTrimBox(), page.getMediaBox());
    trimSource = "trimbox";
  } else if (fitsAs(cropW, cropH, prodW, prodH) || fitsAs(cropW, cropH, prodH, prodW)) {
    // Pagina grande esattamente come il finito: nessuna abbondanza.
    trim = crop;
    trimSource = "pagina-al-vivo";
  } else {
    // Pagina più grande del finito: supponiamo il finito centrato e il
    // resto come abbondanza (è come esportano InDesign/Illustrator senza
    // TrimBox). Scegliamo l'orientamento del prodotto che ci sta dentro.
    const a = { w: prodW, h: prodH };
    const b = { w: prodH, h: prodW };
    const fitsA = cropW + SIZE_TOL_MM >= a.w && cropH + SIZE_TOL_MM >= a.h;
    const fitsB = cropW + SIZE_TOL_MM >= b.w && cropH + SIZE_TOL_MM >= b.h;
    const marginOf = (d: { w: number; h: number }) => Math.min(cropW - d.w, cropH - d.h);
    let chosen: { w: number; h: number } | null = null;
    if (fitsA && fitsB) chosen = marginOf(a) <= marginOf(b) ? a : b;
    else if (fitsA) chosen = a;
    else if (fitsB) chosen = b;

    // Plausibile solo se l'avanzo per lato è "da abbondanza" (max 10 mm).
    if (chosen && Math.max(cropW - chosen.w, cropH - chosen.h) / 2 <= 10 + SIZE_TOL_MM) {
      const wPt = chosen.w * PT_PER_MM;
      const hPt = chosen.h * PT_PER_MM;
      trim = {
        x: crop.x + (crop.width - wPt) / 2,
        y: crop.y + (crop.height - hPt) / 2,
        width: wPt,
        height: hPt,
      };
      trimSource = "dedotto-centro";
    } else {
      trim = crop;
      trimSource = "pagina";
    }
  }

  // Area dove può esserci abbondanza: BleedBox se c'è, altrimenti la pagina visibile.
  const bleedArea = hasOwnBox(page, "BleedBox")
    ? intersect(page.getBleedBox(), crop)
    : crop;
  const sides = [
    trim.x - bleedArea.x,
    trim.y - bleedArea.y,
    bleedArea.x + bleedArea.width - (trim.x + trim.width),
    bleedArea.y + bleedArea.height - (trim.y + trim.height),
  ].map((v) => Math.max(0, v * MM_PER_PT));
  const bleedAvailable = Math.min(...sides);

  let bleedStatus: BleedStatus;
  if (bleed <= 0 || bleedAvailable >= bleed - 0.05) bleedStatus = "ok";
  else if (bleedAvailable < 0.3) bleedStatus = "assente";
  else bleedStatus = "parziale";

  const rawTrimW = trim.width * MM_PER_PT;
  const rawTrimH = trim.height * MM_PER_PT;
  const trimW = swap ? rawTrimH : rawTrimW;
  const trimH = swap ? rawTrimW : rawTrimH;
  const rawPageW = cropW;
  const rawPageH = cropH;

  const sizeMatches =
    fitsAs(trimW, trimH, prodW, prodH) || fitsAs(trimW, trimH, prodH, prodW);

  const orientation =
    Math.abs(trimW - trimH) < 0.01 ? "quadrato" : trimW > trimH ? "orizzontale" : "verticale";

  return {
    pageW: swap ? rawPageH : rawPageW,
    pageH: swap ? rawPageW : rawPageH,
    trimW,
    trimH,
    trimSource,
    sizeMatches,
    bleedAvailable,
    bleedStatus,
    orientation,
    pageRotate: rot,
    trimBoxPt: trim,
  };
}

export type Placement = {
  x: number; // mm dall'angolo in alto a sinistra del foglio (incluso abbondanza)
  y: number;
  contentW: number;
  contentH: number;
  unitW: number;
  unitH: number;
};

export type BackMode = "volta" | "ribalta";

export type SideSource = { page: PDFPage; analysis: PageAnalysis };

/** true se il lavoro va ruotato di 90° per entrare nella posa (orientamenti diversi). */
export function needsQuarterTurn(an: PageAnalysis, slotW: number, slotH: number): boolean {
  if (Math.abs(slotW - slotH) < 0.01 || an.orientation === "quadrato") return false;
  return (an.orientation === "orizzontale") !== slotW > slotH;
}

/** Rotazione (antioraria, gradi) per raddrizzare il lavoro e metterlo nella posa. */
function rotationFor(an: PageAnalysis, slotW: number, slotH: number): { base: number; extra: number } {
  // /Rotate è in senso orario: per vedere la pagina "dritta" la ruotiamo indietro.
  const base = (360 - an.pageRotate) % 360;
  return { base, extra: needsQuarterTurn(an, slotW, slotH) ? 90 : 0 };
}

/**
 * Crea il PDF di imposizione: una pagina per il fronte e, se c'è, una per il retro.
 */
export async function buildImposedPdf(opts: {
  sheetW: number;
  sheetH: number;
  placements: Placement[];
  bleed: number;
  front: SideSource;
  back?: SideSource | null;
  backMode: BackMode;
  cropMarks: boolean;
}): Promise<Uint8Array> {
  const { sheetW, sheetH, placements, bleed, front, back, backMode, cropMarks } = opts;
  const outDoc = await PDFDocument.create();
  const sheetWpt = sheetW * PT_PER_MM;
  const sheetHpt = sheetH * PT_PER_MM;

  const sides: Array<{ src: SideSource; isBack: boolean }> = [{ src: front, isBack: false }];
  if (back) sides.push({ src: back, isBack: true });

  for (const { src, isBack } of sides) {
    const an = src.analysis;
    // Abbondanza che mettiamo davvero: quella impostata, se il file ce l'ha;
    // altrimenti quella che c'è (il resto resta bianco: avvisato in app).
    const e = Math.max(0, Math.min(bleed, an.bleedAvailable));

    const outPage = outDoc.addPage([sheetWpt, sheetHpt]);
    const slots: Array<{ L: number; T: number; W: number; H: number }> = [];

    for (const pl of placements) {
      // Riquadro del finito nella posa (mm, dall'alto a sinistra).
      let cx = pl.x + bleed;
      let cy = pl.y + bleed;
      const cw = pl.contentW;
      const ch = pl.contentH;

      // Retro: il foglio è girato, quindi la posa che sta dietro a questa
      // è nella posizione speculare.
      if (isBack && backMode === "volta") cx = sheetW - cx - cw;
      if (isBack && backMode === "ribalta") cy = sheetH - cy - ch;
      slots.push({ L: cx, T: cy, W: cw, H: ch });

      const { base, extra } = rotationFor(an, cw, ch);
      // Sul retro la rotazione aggiuntiva va al contrario, così la testa del
      // retro coincide con la testa del fronte una volta girato il foglio.
      let turn = extra;
      if (isBack) turn = backMode === "volta" ? (360 - extra) % 360 : (180 - extra + 360) % 360;
      const theta = (base + turn) % 360;

      // Finestra da prendere dal file: il finito impostato, centrato sul
      // finito del file, più l'abbondanza. Nessuna scala.
      const t = an.trimBoxPt;
      const tcx = t.x + t.width / 2;
      const tcy = t.y + t.height / 2;
      // Misure del finito negli assi della pagina sorgente (non ruotata).
      const quarter = theta === 90 || theta === 270;
      const srcW = (quarter ? ch : cw) * PT_PER_MM;
      const srcH = (quarter ? cw : ch) * PT_PER_MM;
      const ePt = e * PT_PER_MM;
      const box = {
        left: tcx - srcW / 2 - ePt,
        right: tcx + srcW / 2 + ePt,
        bottom: tcy - srcH / 2 - ePt,
        top: tcy + srcH / 2 + ePt,
      };
      const embedded = await outDoc.embedPage(src.page, box);
      const w = box.right - box.left;
      const h = box.top - box.bottom;

      // Posa con abbondanza, in pt e con origine in basso (come il PDF).
      const L = (cx - e) * PT_PER_MM;
      const slotWpt = (cw + 2 * e) * PT_PER_MM;
      const slotHpt = (ch + 2 * e) * PT_PER_MM;
      const B = sheetHpt - (cy - e) * PT_PER_MM - slotHpt;

      // pdf-lib ruota attorno al punto (x, y): calcoliamo il punto giusto
      // perché il disegno ruotato cada esattamente nella posa.
      let x = L;
      let y = B;
      if (theta === 90) x = L + slotWpt;
      if (theta === 180) {
        x = L + slotWpt;
        y = B + slotHpt;
      }
      if (theta === 270) y = B + slotHpt;

      outPage.drawPage(embedded, { x, y, width: w, height: h, rotate: degrees(theta) });
    }

    if (cropMarks) drawCropMarks(outPage, slots, sheetHpt, bleed);
  }

  return outDoc.save();
}

/** Segni di taglio attorno al blocco delle pose, in corrispondenza di ogni linea di taglio. */
function drawCropMarks(
  page: PDFPage,
  slots: Array<{ L: number; T: number; W: number; H: number }>,
  sheetHpt: number,
  bleed: number
) {
  if (!slots.length) return;
  const left = Math.min(...slots.map((s) => s.L));
  const right = Math.max(...slots.map((s) => s.L + s.W));
  const top = Math.min(...slots.map((s) => s.T));
  const bottom = Math.max(...slots.map((s) => s.T + s.H));

  const uniq = (vals: number[]) =>
    vals
      .sort((a, b) => a - b)
      .filter((v, i, arr) => i === 0 || Math.abs(v - arr[i - 1]) > 0.01);
  const xs = uniq(slots.flatMap((s) => [s.L, s.L + s.W]));
  const ys = uniq(slots.flatMap((s) => [s.T, s.T + s.H]));

  const off = bleed + 1; // i segni partono fuori dall'abbondanza
  const len = 4;
  const color = rgb(0, 0, 0);
  const thickness = 0.3;
  const P = (mm: number) => mm * PT_PER_MM;
  const Y = (mmFromTop: number) => sheetHpt - P(mmFromTop);
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({ start: { x: P(x1), y: Y(y1) }, end: { x: P(x2), y: Y(y2) }, thickness, color });

  for (const x of xs) {
    line(x, top - off, x, top - off - len);
    line(x, bottom + off, x, bottom + off + len);
  }
  for (const y of ys) {
    line(left - off, y, left - off - len, y);
    line(right + off, y, right + off + len, y);
  }
}
