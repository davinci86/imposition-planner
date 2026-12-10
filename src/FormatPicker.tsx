import React, { useEffect, useState } from "react";
import { Button, Select, TextInput } from "./ui";

// Formati chiusi, espressi in verticale (base × altezza, mm).
type Format = { key: string; w: number; h: number };

const ISO_FORMATS: Format[] = [
  { key: "A6", w: 105, h: 148 },
  { key: "A5", w: 148, h: 210 },
  { key: "A4", w: 210, h: 297 },
  { key: "A3", w: 297, h: 420 },
];

// Formati lavori di Leonardo (da VG7, 10/12/2026), esclusi quelli ISO
// già elencati sopra e le varianti orizzontali (si ruota con ⇄).
const LEONARDO_EDITORIAL: Format[] = [
  { key: "10×15", w: 100, h: 150 },
  { key: "15×21", w: 150, h: 210 },
  { key: "17×24", w: 170, h: 240 },
  { key: "21×21", w: 210, h: 210 },
];

const LEONARDO_COMMERCIAL: Format[] = [
  { key: "Biglietto 8,5×5,5", w: 55, h: 85 },
  { key: "Biglietto 8,5×5", w: 50, h: 85 },
  { key: "Biglietto 8×5", w: 50, h: 80 },
  { key: "Biglietto 8×5,5", w: 55, h: 80 },
  { key: "Biglietto 9×5", w: 50, h: 90 },
  { key: "Biglietto 9×5,5", w: 55, h: 90 },
  { key: "Biglietto slim 8×4,5", w: 45, h: 80 },
  { key: "Q 5,5", w: 55, h: 55 },
  { key: "Q 6", w: 60, h: 60 },
  { key: "Q 6,5", w: 65, h: 65 },
  { key: "Q 12", w: 120, h: 120 },
  { key: "Q 15", w: 150, h: 150 },
  { key: "Q 21", w: 210, h: 210 },
  { key: "10×15", w: 100, h: 150 },
  { key: "DL", w: 100, h: 210 },
  { key: "⅓ A4", w: 105, h: 297 },
  { key: "15×21", w: 150, h: 210 },
  { key: "17×24", w: 170, h: 240 },
  { key: "½ A3", w: 148, h: 420 },
  { key: "15×42", w: 150, h: 420 },
  { key: "Cav. 10×18", w: 100, h: 180 },
  { key: "Cav. 10×30", w: 100, h: 300 },
  { key: "Cav. 10×40", w: 100, h: 400 },
  { key: "Cav. 14×30", w: 140, h: 300 },
  { key: "Cartellina 46×31,5", w: 315, h: 460 },
];

// Altri formati libro comuni, non presenti in VG7.
const BOOK_FORMATS: Format[] = [
  { key: "11×18", w: 110, h: 180 },
  { key: "12×19", w: 120, h: 190 },
  { key: "13×20", w: 130, h: 200 },
  { key: "14×21", w: 140, h: 210 },
  { key: "15×23", w: 150, h: 230 },
  { key: "16×23", w: 160, h: 230 },
];

const LS_KEY_FORMATS = "impo_planner_formats";

function loadCustom(): Format[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_KEY_FORMATS) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter(
          (f: any) => f && typeof f.key === "string" && f.w > 0 && f.h > 0
        )
      : [];
  } catch {
    return [];
  }
}

const same = (f: Format, w: number, h: number) =>
  (f.w === w && f.h === h) || (f.w === h && f.h === w);

const cm = (mm: number) => String(mm / 10).replace(".", ",");

export function FormatPicker({
  productType,
  w,
  h,
  onPick,
}: {
  productType: "commerciale" | "editoriale";
  w: number;
  h: number;
  onPick: (w: number, h: number) => void;
}) {
  const [custom, setCustom] = useState<Format[]>(loadCustom);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    localStorage.setItem(LS_KEY_FORMATS, JSON.stringify(custom));
  }, [custom]);

  const landscape = w > h;
  const pick = (f: Format) => {
    // mantiene l'orientamento attuale
    if (landscape) onPick(Math.max(f.w, f.h), Math.min(f.w, f.h));
    else onPick(Math.min(f.w, f.h), Math.max(f.w, f.h));
  };

  const editorial = productType === "editoriale";
  const leonardo = editorial ? LEONARDO_EDITORIAL : LEONARDO_COMMERCIAL;
  const all = [...ISO_FORMATS, ...leonardo, ...(editorial ? BOOK_FORMATS : []), ...custom];
  const matched = all.find((f) => same(f, w, h));
  const canSave = w > 0 && h > 0 && !custom.some((f) => same(f, w, h));

  const save = () => {
    const key = name.trim() || `${cm(Math.min(w, h))}×${cm(Math.max(w, h))}`;
    setCustom((prev) => [...prev, { key, w: Math.min(w, h), h: Math.max(w, h) }]);
    setName("");
    setNaming(false);
  };

  const groups: Array<{ id: string; label: string; list: Format[] }> = [
    { id: "iso", label: "ISO", list: ISO_FORMATS },
    {
      id: "leo",
      label: editorial ? "Leonardo – editoria" : "Leonardo – commerciale",
      list: leonardo,
    },
    ...(editorial ? [{ id: "libri", label: "Altri formati libro", list: BOOK_FORMATS }] : []),
    { id: "nostri", label: "Nostri formati", list: custom },
  ];
  const matchedGroup = groups.find((g) => matched && g.list.includes(matched));
  const value = matched && matchedGroup
    ? `${matchedGroup.id}:${matchedGroup.list.indexOf(matched)}`
    : "libero";
  const isCustom = matchedGroup?.id === "nostri";
  const mmLabel = (f: Format) =>
    f.key.includes(cm(f.w)) && f.key.includes(cm(f.h)) ? "" : ` — ${cm(f.w)}×${cm(f.h)} cm`;

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Select
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "libero") return;
            const [gid, idx] = v.split(":");
            const f = groups.find((g) => g.id === gid)?.list[Number(idx)];
            if (f) pick(f);
          }}
        >
          <option value="libero">Formato libero (scrivi base e altezza)</option>
          {groups
            .filter((g) => g.list.length > 0)
            .map((g) => (
              <optgroup key={g.id} label={g.label}>
                {g.list.map((f, i) => (
                  <option key={i} value={`${g.id}:${i}`}>
                    {f.key}
                    {mmLabel(f)}
                  </option>
                ))}
              </optgroup>
            ))}
        </Select>
        {isCustom ? (
          <Button
            size="sm"
            title="Togli dai nostri formati"
            onClick={() => setCustom((prev) => prev.filter((x) => x !== matched))}
          >
            Togli
          </Button>
        ) : (
          !naming && (
            <Button
              size="sm"
              disabled={!canSave || !!matched}
              title={
                matched
                  ? "Formato già in elenco"
                  : "Salva base × altezza attuali tra i nostri formati"
              }
              onClick={() => setNaming(true)}
            >
              Salva
            </Button>
          )
        )}
      </div>
      {naming && (
        <div
          className="flex gap-2"
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setNaming(false);
          }}
        >
          <TextInput
            autoFocus
            placeholder={`Nome (es. Collana saggi) – ${cm(Math.min(w, h))}×${cm(Math.max(w, h))}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button size="sm" variant="primary" onClick={save}>
            Salva
          </Button>
          <Button size="sm" onClick={() => setNaming(false)}>
            Annulla
          </Button>
        </div>
      )}
    </div>
  );
}
