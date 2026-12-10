import React, { useEffect, useState } from "react";
import { Button, Chip, TextInput } from "./ui";

// Formati chiusi, espressi in verticale (base × altezza, mm).
type Format = { key: string; w: number; h: number };

const ISO_FORMATS: Format[] = [
  { key: "A6", w: 105, h: 148 },
  { key: "A5", w: 148, h: 210 },
  { key: "A4", w: 210, h: 297 },
  { key: "A3", w: 297, h: 420 },
];

// Formati libro più diffusi nell'editoria italiana (cm). Elenco di
// partenza: i formati abituali di Leonardo si salvano in "I nostri formati".
const BOOK_FORMATS: Format[] = [
  { key: "11×18", w: 110, h: 180 },
  { key: "12×19", w: 120, h: 190 },
  { key: "13×20", w: 130, h: 200 },
  { key: "14×21", w: 140, h: 210 },
  { key: "15×21", w: 150, h: 210 },
  { key: "15×23", w: 150, h: 230 },
  { key: "16×23", w: 160, h: 230 },
  { key: "17×24", w: 170, h: 240 },
  { key: "21×28", w: 210, h: 280 },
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
  w,
  h,
  onPick,
}: {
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

  const all = [...ISO_FORMATS, ...BOOK_FORMATS, ...custom];
  const matched = all.find((f) => same(f, w, h));
  const canSave = w > 0 && h > 0 && !custom.some((f) => same(f, w, h));

  const save = () => {
    const key = name.trim() || `${cm(Math.min(w, h))}×${cm(Math.max(w, h))}`;
    setCustom((prev) => [...prev, { key, w: Math.min(w, h), h: Math.max(w, h) }]);
    setName("");
    setNaming(false);
  };

  const row = (label: string, list: Format[], removable = false) => (
    <div className="flex items-start gap-2">
      <span className="w-16 shrink-0 pt-1 text-[11px] text-slate-500">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {list.map((f) => (
          <span key={f.key + f.w + f.h} className="inline-flex items-center">
            <Chip
              active={matched === f}
              title={`${f.w} × ${f.h} mm`}
              onClick={() => pick(f)}
            >
              {f.key}
            </Chip>
            {removable && (
              <button
                type="button"
                title="Togli dai nostri formati"
                onClick={() => setCustom((prev) => prev.filter((x) => x !== f))}
                className="ml-0.5 text-slate-400 hover:text-red-600 text-xs px-0.5"
              >
                ×
              </button>
            )}
          </span>
        ))}
        {removable && !naming && (
          <button
            type="button"
            disabled={!canSave}
            onClick={() => setNaming(true)}
            title={canSave ? "Salva base × altezza attuali" : "Formato già presente"}
            className="px-2.5 py-1 rounded-full text-xs font-medium border border-dashed border-slate-300 text-slate-600 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-40"
          >
            + Salva formato attuale
          </button>
        )}
        {removable && list.length === 0 && !naming && (
          <span className="text-[11px] text-slate-400 pt-1">nessuno salvato</span>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-2">
      {row("ISO", ISO_FORMATS)}
      {row("Libri", BOOK_FORMATS)}
      {row("Nostri", custom, true)}
      {naming && (
        <div
          className="flex gap-2 pl-[72px]"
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
      <div className="pl-[72px] text-[11px] text-slate-500">
        {matched ? (
          <>Formato: <b className="text-slate-700">{matched.key}</b></>
        ) : (
          <>Formato <b className="text-slate-700">libero</b>: scrivi base e altezza qui sotto</>
        )}
      </div>
    </div>
  );
}
