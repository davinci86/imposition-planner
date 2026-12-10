import React, { useState } from "react";
import type { Sheet } from "./App";
import { Alert, Button, Field, NumberField, TextInput } from "./ui";

function SheetForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: Sheet;
  onSave: (s: Sheet) => void;
  onCancel: () => void;
}) {
  const [w, setW] = useState<number>(initial?.w ?? NaN);
  const [h, setH] = useState<number>(initial?.h ?? NaN);
  const [name, setName] = useState(initial?.name ?? "");
  const [tried, setTried] = useState(false);

  const wErr = !(w > 0) ? "Obbligatoria" : undefined;
  const hErr = !(h > 0) ? "Obbligatoria" : undefined;
  const autoName = w > 0 && h > 0 ? `${w / 10}×${h / 10}` : "";

  const save = () => {
    setTried(true);
    if (wErr || hErr) return;
    const label = name.trim() || autoName;
    onSave({
      id:
        initial?.id ??
        label.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + Math.random().toString(36).slice(2, 6),
      name: label,
      w,
      h,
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
        {initial ? "Modifica foglio macchina" : "Nuovo foglio macchina"}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <NumberField label="Base" unit="mm" value={w} onChange={setW} error={tried ? wErr : undefined} />
        <NumberField label="Altezza" unit="mm" value={h} onChange={setH} error={tried ? hErr : undefined} />
        <Field label="Nome" hint={autoName ? `Se vuoto: “${autoName}”` : "Facoltativo"} className="col-span-2 sm:col-span-1">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="es. 72×102 Heidelberg" />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" onClick={save}>
          {initial ? "Salva" : "Aggiungi foglio"}
        </Button>
        <Button onClick={onCancel}>Annulla</Button>
      </div>
    </div>
  );
}

export function SheetLibrary({
  sheets,
  setSheets,
}: {
  sheets: Sheet[];
  setSheets: React.Dispatch<React.SetStateAction<Sheet[]>>;
}) {
  const [editing, setEditing] = useState<Sheet | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const save = (s: Sheet) => {
    setSheets((prev) =>
      prev.some((x) => x.id === s.id) ? prev.map((x) => (x.id === s.id ? s : x)) : [...prev, s]
    );
    setEditing(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="primary" onClick={() => setEditing("new")}>
          + Nuovo foglio
        </Button>
      </div>
      {editing && (
        <SheetForm
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? undefined : editing}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      )}
      {sheets.length === 0 && (
        <Alert tone="warning">Nessun foglio macchina: aggiungine almeno uno per calcolare.</Alert>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {sheets.map((s) => {
          const ratio = Math.min(56 / s.w, 56 / s.h);
          return (
            <div
              key={s.id}
              className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3"
            >
              <div className="w-14 h-14 flex items-center justify-center">
                <div
                  className="border border-slate-400 bg-slate-100"
                  style={{ width: s.w * ratio, height: s.h * ratio }}
                />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium text-slate-900 truncate">{s.name}</div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {s.w} × {s.h} mm · {((s.w * s.h) / 1_000_000).toFixed(3).replace(".", ",")} m²
                </div>
              </div>
              {confirmDelete === s.id ? (
                <div className="flex flex-col gap-1">
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      setSheets((prev) => prev.filter((x) => x.id !== s.id));
                      setConfirmDelete(null);
                    }}
                  >
                    Elimina
                  </Button>
                  <Button size="sm" onClick={() => setConfirmDelete(null)}>
                    Annulla
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                    Modifica
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="hover:text-red-700"
                    onClick={() => setConfirmDelete(s.id)}
                  >
                    Elimina
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-500">
        I fogli sono salvati in questo browser. Base × altezza in mm, come entrano in macchina.
      </p>
    </div>
  );
}
