import React, { useMemo, useState } from "react";
import type { Paper } from "./App";
import {
  Alert,
  Button,
  Field,
  NumberField,
  Segmented,
  Select,
  TextInput,
  cx,
  fmt,
  parseNum,
} from "./ui";

// Tipi carta come in VG7 (Magazzino > Carta).
export const PAPER_FAMILIES = [
  "Patinata",
  "Monopatinata",
  "Usomano",
  "Naturale",
  "Editoria",
  "Riciclata",
  "Marcata",
  "Colorata",
  "Metallizzata",
  "Cartoncino",
  "Adesiva",
  "Speciale",
  "Altro",
]

// Mano (volume specifico, cm³/g) = spessore µm / grammatura g/m².
// Esempio: uso mano 80 g mano 1,3 → 104 µm.
export function bulkOf(p: { grammage: number; caliperUm: number }) {
  return p.grammage > 0 ? p.caliperUm / p.grammage : NaN;
}

// Intervallo di mano realistico per carte da stampa. Fuori da qui quasi
// sempre è un errore di unità (mm al posto di µm, o simili).
const BULK_MIN = 0.6;
const BULK_MAX = 2.6;

function newId(name: string) {
  return (
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") +
    "-" +
    Math.random().toString(36).slice(2, 6)
  );
}

/** Dorso indicativo per un dato numero di facciate interne. */
function spineFor(pages: number, caliperUm: number) {
  return ((pages / 2) * caliperUm) / 1000;
}

export function paperLabel(p: Paper) {
  return `${p.name} · ${p.grammage} g`;
}

// ---------------------------------------------------------------------------
// Selettore carta usato nel calcolo (interni / copertina)
// ---------------------------------------------------------------------------

export function PaperPicker({
  label,
  papers,
  value,
  onChange,
  onManage,
  disabled,
}: {
  label: string;
  papers: Paper[];
  value: string;
  onChange: (id: string) => void;
  onManage?: () => void;
  disabled?: boolean;
}) {
  const selected = papers.find((p) => p.id === value);
  const [q, setQ] = useState("");
  const families = useMemo(() => {
    const map = new Map<string, Paper[]>();
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = papers.filter(
      (p) =>
        p.id === value ||
        words.every((w) =>
          `${p.name} ${p.grammage} ${p.family} ${p.manufacturer ?? ""}`.toLowerCase().includes(w)
        )
    );
    for (const p of shown) {
      const k = p.family || "Altro";
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(p);
    }
    for (const list of map.values())
      list.sort((a, b) => a.name.localeCompare(b.name) || a.grammage - b.grammage);
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [papers, q, value]);

  return (
    <Field
      label={
        <span className="flex items-center justify-between">
          <span>{label}</span>
          {onManage && (
            <button
              type="button"
              onClick={onManage}
              className="text-[11px] font-normal text-indigo-600 hover:underline"
            >
              Gestisci carte
            </button>
          )}
        </span>
      }
    >
      {papers.length > 15 && (
        <TextInput
          className="mb-1.5 py-1 text-xs"
          placeholder={`Filtra ${papers.length} carte (es. "serimax 80", "patinata 300")`}
          value={q}
          onChange={(e) => {
            const nq = e.target.value;
            setQ(nq);
            // seleziona da solo la prima carta che corrisponde
            const words = nq.trim().toLowerCase().split(/\s+/).filter(Boolean);
            if (words.length) {
              const hit = papers.find((p) =>
                words.every((w) =>
                  `${p.name} ${p.grammage} ${p.family} ${p.manufacturer ?? ""}`
                    .toLowerCase()
                    .includes(w)
                )
              );
              if (hit) onChange(hit.id);
            }
          }}
        />
      )}
      <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        {families.map(([fam, list]) => (
          <optgroup key={fam} label={fam}>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.grammage} g/m²
                {p.manufacturer && !p.name.includes(p.manufacturer) ? ` (${p.manufacturer})` : ""}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
      {selected && (
        <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-500 tabular-nums">
          <span>{selected.grammage} g/m²</span>
          <span>
            spessore <b className="text-slate-700">{selected.caliperUm} µm</b>
          </span>
          <span>mano {fmt(bulkOf(selected), 2)}</span>
        </div>
      )}
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Maschera nuova carta / modifica carta
// ---------------------------------------------------------------------------

type CaliperMode = "um" | "mm" | "mano";

export function PaperForm({
  initial,
  existing,
  onSave,
  onCancel,
}: {
  initial?: Paper;
  existing: Paper[];
  onSave: (p: Paper) => void;
  onCancel: () => void;
}) {
  const [family, setFamily] = useState(initial?.family ?? PAPER_FAMILIES[0]);
  const [manufacturer, setManufacturer] = useState(initial?.manufacturer ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [grammage, setGrammage] = useState<number>(initial?.grammage ?? NaN);
  const [mode, setMode] = useState<CaliperMode>("um");
  const [caliperInput, setCaliperInput] = useState<number>(initial?.caliperUm ?? NaN);
  const [tried, setTried] = useState(false);

  // Converte quanto digitato nell'unità scelta in µm.
  const caliperUm = useMemo(() => {
    if (!Number.isFinite(caliperInput) || caliperInput <= 0) return NaN;
    if (mode === "um") return caliperInput;
    if (mode === "mm") return caliperInput * 1000;
    return Number.isFinite(grammage) ? caliperInput * grammage : NaN; // mano
  }, [caliperInput, mode, grammage]);

  const switchMode = (m: CaliperMode) => {
    // Mantiene lo stesso spessore cambiando solo l'unità di inserimento.
    if (Number.isFinite(caliperUm)) {
      if (m === "um") setCaliperInput(Math.round(caliperUm));
      if (m === "mm") setCaliperInput(Number((caliperUm / 1000).toFixed(3)));
      if (m === "mano" && grammage > 0)
        setCaliperInput(Number((caliperUm / grammage).toFixed(2)));
    }
    setMode(m);
  };

  const bulk = grammage > 0 && caliperUm > 0 ? caliperUm / grammage : NaN;

  const nameErr = !name.trim() ? "Dai un nome alla carta" : undefined;
  const gsmErr =
    !Number.isFinite(grammage) || grammage <= 0
      ? "Grammatura obbligatoria"
      : grammage > 1000
        ? "Grammatura troppo alta"
        : undefined;
  const calErr =
    !Number.isFinite(caliperUm) || caliperUm <= 0
      ? "Spessore obbligatorio: serve per il dorso"
      : caliperUm > 2000
        ? "Oltre 2 mm: controlla l'unità di misura"
        : undefined;
  const calWarn =
    !calErr && Number.isFinite(bulk) && (bulk < BULK_MIN || bulk > BULK_MAX)
      ? `Mano ${fmt(bulk)}: valore insolito per una carta da stampa, controlla il dato`
      : undefined;
  const dup = existing.find(
    (p) =>
      p.id !== initial?.id &&
      p.name.trim().toLowerCase() === name.trim().toLowerCase() &&
      p.grammage === grammage
  );

  const valid = !nameErr && !gsmErr && !calErr && !dup;

  const save = () => {
    setTried(true);
    if (!valid) return;
    onSave({
      id: initial?.id ?? newId(name),
      family,
      manufacturer: manufacturer.trim() || undefined,
      name: name.trim(),
      grammage,
      caliperUm: Math.round(caliperUm * 10) / 10,
    });
  };

  return (
    <div
      className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3"
      onKeyDown={(e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") onCancel();
      }}
    >
      <div className="text-sm font-semibold text-slate-800">
        {initial ? "Modifica carta" : "Nuova carta"}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Nome commerciale" error={tried ? nameErr : undefined} className="sm:col-span-2">
          <TextInput
            autoFocus
            placeholder="es. Arcoset, Munken Print Cream, Symbol Matt…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            invalid={tried && !!nameErr}
          />
        </Field>
        <Field label="Tipo di carta">
          <Select value={family} onChange={(e) => setFamily(e.target.value)}>
            {PAPER_FAMILIES.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </Select>
        </Field>
        <Field label="Cartiera / fornitore" hint="Facoltativo">
          <TextInput
            placeholder="es. Fedrigoni, Arctic Paper…"
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
          />
        </Field>
        <NumberField
          label="Grammatura"
          unit="g/m²"
          value={grammage}
          onChange={setGrammage}
          error={tried ? gsmErr : undefined}
        />
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-medium text-slate-700">Spessore</span>
            <div className="w-40">
              <Segmented
                size="sm"
                value={mode}
                onChange={switchMode}
                options={[
                  { value: "um", label: "µm" },
                  { value: "mm", label: "mm" },
                  { value: "mano", label: "mano", title: "Volume specifico cm³/g" },
                ]}
              />
            </div>
          </div>
          <NumberField
            unit={mode === "um" ? "µm" : mode === "mm" ? "mm" : "cm³/g"}
            value={caliperInput}
            onChange={setCaliperInput}
            error={tried ? calErr : undefined}
            warning={calWarn}
            hint={
              mode === "mano"
                ? "Dalla scheda tecnica: spessore = mano × grammatura"
                : "Dalla scheda tecnica della cartiera, non dall'etichetta del pacco"
            }
          />
        </div>
      </div>

      {Number.isFinite(caliperUm) && caliperUm > 0 && grammage > 0 && (
        <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
          <span>
            Spessore: <b className="text-slate-900">{fmt(caliperUm, 1)} µm</b> (
            {fmt(caliperUm / 1000, 3)} mm)
          </span>
          <span>
            Mano: <b className="text-slate-900">{fmt(bulk, 2)}</b>
          </span>
          <span>
            Dorso 96 pp: <b className="text-slate-900">{fmt(spineFor(96, caliperUm), 1)} mm</b>
          </span>
          <span>
            Dorso 200 pp: <b className="text-slate-900">{fmt(spineFor(200, caliperUm), 1)} mm</b>
          </span>
        </div>
      )}

      {dup && (
        <Alert tone="warning">
          Esiste già “{dup.name}” da {dup.grammage} g/m² in archivio.
        </Alert>
      )}

      <div className="flex gap-2">
        <Button variant="primary" onClick={save}>
          {initial ? "Salva modifiche" : "Aggiungi carta"}
        </Button>
        <Button onClick={onCancel}>Annulla</Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Import da Excel / CSV
// ---------------------------------------------------------------------------

type ParsedRow = { line: number; paper?: Paper; error?: string; raw: string };

function guessFamily(s: string) {
  const t = s.toLowerCase().trim();
  const exact = PAPER_FAMILIES.find((f) => f.toLowerCase() === t);
  if (exact) return exact;
  if (/monopatin/.test(t)) return "Monopatinata";
  if (/patin|lucid|gloss|opac|matt|silk|satin/.test(t)) return "Patinata";
  if (/uso ?mano|offset/.test(t)) return "Usomano";
  if (/ricicl|recycl/.test(t)) return "Riciclata";
  if (/natur/.test(t)) return "Naturale";
  if (/cartoncin|gc1|gc2|board/.test(t)) return "Cartoncino";
  if (/adesiv/.test(t)) return "Adesiva";
  if (/editori|bulk|libro/.test(t)) return "Editoria";
  return "Altro";
}

/**
 * Righe incollate da Excel (tabulazione) o CSV (; o ,).
 * Colonne: Nome · Grammatura · Spessore µm · [Tipo] · [Cartiera]
 * Una riga d'intestazione viene riconosciuta e saltata.
 */
function paperKey(p: { name: string; grammage: number }) {
  return p.name.trim().toLowerCase() + "|" + p.grammage;
}

function parseRows(text: string): ParsedRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: ParsedRow[] = [];
  lines.forEach((raw, i) => {
    if (!raw) return;
    const sep = raw.includes("\t") ? "\t" : raw.includes(";") ? ";" : ",";
    const cols = raw.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    const [name, gsmS, calS, famS, manS] = cols;
    const gsm = parseNum((gsmS ?? "").replace(/g.*$/i, ""));
    let cal = parseNum((calS ?? "").replace(/[µu]m|mm/gi, ""));
    if (i === 0 && !Number.isFinite(gsm)) return; // intestazione
    if (Number.isFinite(cal) && cal > 0 && cal < 3) cal = cal * 1000; // dato in mm
    if (!name) return out.push({ line: i + 1, raw, error: "nome mancante" });
    if (!Number.isFinite(gsm) || gsm <= 0)
      return out.push({ line: i + 1, raw, error: "grammatura non valida" });
    if (!Number.isFinite(cal) || cal <= 0 || cal > 2000)
      return out.push({ line: i + 1, raw, error: "spessore non valido" });
    out.push({
      line: i + 1,
      raw,
      paper: {
        id: newId(name),
        name,
        grammage: gsm,
        caliperUm: Math.round(cal * 10) / 10,
        family: famS ? guessFamily(famS) : guessFamily(name),
        manufacturer: manS || name.match(/\(([^)]+)\)\s*$/)?.[1] || undefined,
      },
    });
  });
  return out;
}

function PaperImport({
  onImport,
  onCancel,
  existing,
}: {
  onImport: (papers: Paper[]) => void;
  onCancel: () => void;
  existing: Paper[];
}) {
  const [text, setText] = useState("");
  const [fileErr, setFileErr] = useState<string | null>(null);
  const rows = useMemo(() => parseRows(text), [text]);
  // Salta le carte già in archivio (stesso nome e grammatura) e i doppioni
  // interni al file (es. stessa carta in due formati d'acquisto).
  const { ok, dupCount } = useMemo(() => {
    const seen = new Set(existing.map((p) => paperKey(p)));
    const ok: ParsedRow[] = [];
    let dupCount = 0;
    for (const r of rows) {
      if (!r.paper) continue;
      const k = paperKey(r.paper);
      if (seen.has(k)) dupCount++;
      else {
        seen.add(k);
        ok.push(r);
      }
    }
    return { ok, dupCount };
  }, [rows, existing]);
  const bad = rows.filter((r) => r.error);

  const loadFile = async (file: File | undefined) => {
    setFileErr(null);
    if (!file) return;
    const content = await file.text();
    if (/\.json$/i.test(file.name) || content.trim().startsWith("[")) {
      try {
        const data = JSON.parse(content);
        if (!Array.isArray(data)) throw new Error();
        // Accetta sia l'export VG7 (nome/grammatura/spessore_um/tipo)
        // sia il formato interno dell'app (name/grammage/caliperUm/family).
        const tsv = data
          .map((x: any) =>
            [
              x.nome ?? x.name ?? "",
              x.grammatura ?? x.grammage ?? "",
              x.spessore_um ?? x.caliperUm ?? "",
              x.tipo ?? x.family ?? "",
              x.cartiera ?? x.manufacturer ?? "",
            ].join("\t")
          )
          .join("\n");
        setText("Nome\tGrammatura\tSpessore\n" + tsv);
      } catch {
        setFileErr("File JSON non riconosciuto: serve un elenco di carte.");
      }
    } else {
      setText(content);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-800">Importa carte</div>
        <label className="text-xs text-slate-600">
          Da file (CSV, TXT o JSON):{" "}
          <input
            type="file"
            accept=".csv,.txt,.json,.tsv"
            onChange={(e) => loadFile(e.target.files?.[0])}
            className="text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-slate-900 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-white"
          />
        </label>
      </div>
      {fileErr && <Alert tone="error">{fileErr}</Alert>}
      <p className="text-xs text-slate-600">
        Oppure copia le colonne da Excel e incollale qui, una carta per riga, in quest'ordine:{" "}
        <b>Nome</b> · <b>Grammatura</b> · <b>Spessore µm</b> · Tipo (facoltativo) · Cartiera
        (facoltativo). Funziona anche con CSV separato da punto e virgola. Se lo spessore è in
        mm (es. 0,104) viene convertito da solo.
      </p>
      <textarea
        className="w-full h-36 rounded-lg border border-slate-300 bg-white p-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
        placeholder={"Arcoset\t80\t104\tUso mano\tFedrigoni\nSymbol Matt Plus\t150\t140\tPatinata opaca\tFedrigoni"}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {rows.length > 0 && (
        <div className="text-xs space-y-1">
          <div className="text-emerald-700">
            {ok.length} carte pronte da importare
            {dupCount > 0 && (
              <span className="text-slate-500"> · {dupCount} già presenti o doppie, saltate</span>
            )}
          </div>
          {bad.slice(0, 20).map((r) => (
            <div key={r.line} className="text-red-600">
              Riga {r.line}: {r.error} — <span className="font-mono">{r.raw}</span>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Button
          variant="primary"
          disabled={ok.length === 0}
          onClick={() => onImport(ok.map((r) => r.paper!))}
        >
          Importa {ok.length > 0 ? ok.length : ""} carte
        </Button>
        <Button onClick={onCancel}>Annulla</Button>
      </div>
    </div>
  );
}

function exportCsv(papers: Paper[]) {
  const head = "Nome;Grammatura g/m2;Spessore um;Tipo;Cartiera";
  const body = papers
    .map((p) =>
      [p.name, p.grammage, String(p.caliperUm).replace(".", ","), p.family, p.manufacturer ?? ""]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(";")
    )
    .join("\n");
  const blob = new Blob(["﻿" + head + "\n" + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "archivio_carte.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Pagina archivio carte
// ---------------------------------------------------------------------------

export function PaperLibrary({
  papers,
  setPapers,
  inUseIds,
}: {
  papers: Paper[];
  setPapers: React.Dispatch<React.SetStateAction<Paper[]>>;
  inUseIds: string[];
}) {
  const [query, setQuery] = useState("");
  const [familyFilter, setFamilyFilter] = useState("");
  const [editing, setEditing] = useState<Paper | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [refPages, setRefPages] = useState(160);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return papers
      .filter((p) => !familyFilter || p.family === familyFilter)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          (p.manufacturer ?? "").toLowerCase().includes(q) ||
          String(p.grammage).startsWith(q)
      )
      .sort(
        (a, b) =>
          a.family.localeCompare(b.family) ||
          a.name.localeCompare(b.name) ||
          a.grammage - b.grammage
      );
  }, [papers, query, familyFilter]);

  const save = (p: Paper) => {
    setPapers((prev) =>
      prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [...prev, p]
    );
    setEditing(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[200px]">
          <TextInput
            placeholder="Cerca per nome, cartiera o grammatura…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="w-48">
          <Select value={familyFilter} onChange={(e) => setFamilyFilter(e.target.value)}>
            <option value="">Tutti i tipi</option>
            {PAPER_FAMILIES.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </Select>
        </div>
        <div className="flex gap-2">
          <Button
            variant="primary"
            onClick={() => {
              setImporting(false);
              setEditing("new");
            }}
          >
            + Nuova carta
          </Button>
          <Button
            onClick={() => {
              setEditing(null);
              setImporting(true);
            }}
          >
            Importa elenco
          </Button>
          <Button variant="ghost" onClick={() => exportCsv(papers)}>
            Esporta CSV
          </Button>
        </div>
      </div>

      {editing && (
        <PaperForm
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? undefined : editing}
          existing={papers}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      )}

      {importing && (
        <PaperImport
          existing={papers}
          onCancel={() => setImporting(false)}
          onImport={(list) => {
            setPapers((prev) => [...prev, ...list]);
            setImporting(false);
          }}
        />
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Carta</th>
              <th className="px-3 py-2 text-left font-medium">Tipo</th>
              <th className="px-3 py-2 text-right font-medium">g/m²</th>
              <th className="px-3 py-2 text-right font-medium">Spessore</th>
              <th className="px-3 py-2 text-right font-medium">Mano</th>
              <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                Dorso{" "}
                <input
                  className="w-12 rounded border border-slate-300 px-1 text-right text-[11px] normal-case"
                  value={refPages}
                  onChange={(e) => {
                    const n = parseNum(e.target.value);
                    if (Number.isFinite(n) && n >= 0) setRefPages(n);
                  }}
                  title="Facciate interne di riferimento"
                />{" "}
                pp
              </th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => {
              const b = bulkOf(p);
              const odd = b < BULK_MIN || b > BULK_MAX;
              const inUse = inUseIds.includes(p.id);
              return (
                <tr key={p.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-900">
                      {p.name}
                      {inUse && (
                        <span className="ml-2 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          in uso
                        </span>
                      )}
                    </div>
                    {p.manufacturer && (
                      <div className="text-[11px] text-slate-500">{p.manufacturer}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{p.family}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.grammage}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(p.caliperUm, 1)} µm</td>
                  <td
                    className={cx("px-3 py-2 text-right tabular-nums", odd && "text-amber-700")}
                    title={odd ? "Valore insolito: verifica lo spessore" : undefined}
                  >
                    {fmt(b, 2)}
                    {odd && " ⚠"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmt(spineFor(refPages, p.caliperUm), 1)} mm
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {confirmDelete === p.id ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="text-xs text-red-700">Eliminare?</span>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setPapers((prev) =>
                              prev.length <= 1 ? prev : prev.filter((x) => x.id !== p.id)
                            );
                            setConfirmDelete(null);
                          }}
                        >
                          Sì
                        </Button>
                        <Button size="sm" onClick={() => setConfirmDelete(null)}>
                          No
                        </Button>
                      </span>
                    ) : (
                      <span className="inline-flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setImporting(false);
                            setEditing(p);
                          }}
                        >
                          Modifica
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={papers.length <= 1}
                          title={papers.length <= 1 ? "Serve almeno una carta" : undefined}
                          onClick={() => setConfirmDelete(p.id)}
                          className="hover:text-red-700"
                        >
                          Elimina
                        </Button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                  Nessuna carta trovata.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500">
        {papers.length} carte in archivio, salvate in questo browser. Il dorso in tabella è
        indicativo: facciate ÷ 2 × spessore, senza colla né maggiorazioni.
      </p>
    </div>
  );
}
