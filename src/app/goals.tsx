"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_GOALS, targets, type Goals } from "@/lib/goals";

/** The signed-in person's protein/fibre goals. `saved` is false until they set their own. */
export function useGoals() {
  const [state, setState] = useState<{ goals: Goals; saved: boolean } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/goals")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && setState(d ?? { goals: DEFAULT_GOALS, saved: false }))
      .catch(() => !cancelled && setState({ goals: DEFAULT_GOALS, saved: false }));
    return () => {
      cancelled = true;
    };
  }, []);
  const save = useCallback(async (g: Goals) => {
    const r = await fetch("/api/goals", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(g),
    });
    if (!r.ok) throw new Error("save failed");
    setState(await r.json());
  }, []);
  return { goals: state?.goals ?? null, saved: state?.saved ?? false, save };
}

export type GoalStatus = { protein: boolean | null; fiber: boolean };

export function goalStatus(goals: Goals, protein: number, fiber: number): GoalStatus {
  const t = targets(goals);
  // Compare whole grams, the same numbers the screen shows.
  return {
    protein: t.protein_g == null ? null : Math.round(protein) >= t.protein_g,
    fiber: Math.round(fiber) >= t.fiber_g,
  };
}

function Bar({ label, value, target, onSet }: { label: string; value: number; target: number | null; onSet?: () => void }) {
  // Round once so "12 / 30 g" and "18 g to go" always add up.
  const shown = Math.round(value);
  const met = target != null && shown >= target;
  const pct = target ? Math.min(100, (shown / target) * 100) : 0;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">
          {met ? "✅ " : ""}
          {label}
        </span>
        {target == null ? (
          onSet ? (
            <button onClick={onSet} className="text-accent">
              Set weight
            </button>
          ) : (
            <span className="text-accent">Set weight in History</span>
          )
        ) : (
          <span className="tabular-nums text-muted">
            {shown} / {target} g
          </span>
        )}
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-bubble">
        <div
          className={`h-full rounded-full ${met ? "bg-emerald-500" : "bg-accent"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {target != null && !met && (
        <div className="mt-0.5 text-[11px] tabular-nums text-muted">{target - shown} g to go</div>
      )}
    </div>
  );
}

/** Protein and fibre progress for one day. */
export function GoalBars({ goals, protein, fiber, onEdit }: { goals: Goals; protein: number; fiber: number; onEdit?: () => void }) {
  const t = targets(goals);
  return (
    <div className="flex gap-4">
      <Bar label="Protein" value={protein} target={t.protein_g} onSet={onEdit} />
      <Bar label="Fibre" value={fiber} target={t.fiber_g} />
    </div>
  );
}

export function GoalsEditor({ goals, save, onClose }: { goals: Goals; save: (g: Goals) => Promise<void>; onClose: () => void }) {
  const [weight, setWeight] = useState(goals.weight_kg?.toString() ?? "");
  const [perKg, setPerKg] = useState(goals.protein_per_kg.toString());
  const [fiber, setFiber] = useState(goals.fiber_g.toString());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const w = Number(weight);
  const protein = weight && w > 0 ? Math.round(w * Number(perKg || 0)) : null;
  const input = "w-full rounded-lg border border-black/10 bg-background px-2 py-1.5 dark:border-white/15";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await save({ weight_kg: weight ? w : null, protein_per_kg: Number(perKg), fiber_g: Number(fiber) });
      onClose();
    } catch {
      setError("Couldn't save. Check the numbers: weight 25–300 kg, protein 0.5–3.5 g/kg, fibre 5–100 g.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-accent/30 bg-surface p-3">
      <div className="flex items-baseline justify-between">
        <h2 className="font-medium">Daily targets</h2>
        <button type="button" onClick={onClose} className="text-sm text-muted">
          Close
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2 text-sm">
        <label className="space-y-1">
          <span className="text-xs text-muted">Body weight (kg)</span>
          <input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="e.g. 72" className={input} />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-muted">Protein (g per kg)</span>
          <input inputMode="decimal" value={perKg} onChange={(e) => setPerKg(e.target.value)} className={input} />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-muted">Fibre (g a day)</span>
          <input inputMode="numeric" value={fiber} onChange={(e) => setFiber(e.target.value)} className={input} />
        </label>
      </div>
      <p className="text-xs text-muted">
        {protein != null ? `Protein target: ${protein} g a day. ` : "Enter your weight to get a protein target. "}
        For building muscle with gym training, 1.6 g per kg is the usual target (1.4–2.2 is the studied range). 30 g of
        fibre a day is the common adult target.
      </p>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <button disabled={busy} className="w-full rounded-xl bg-accent px-4 py-2.5 font-medium text-white disabled:opacity-50">
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

/** Today's protein and fibre against target, for the top of the chat. Re-reads when refreshKey changes. */
export function TodayGoals({ refreshKey }: { refreshKey: unknown }) {
  const { goals } = useGoals();
  const [today, setToday] = useState<{ protein: number; fiber: number } | null>(null);
  // Also re-read when the app comes back to the foreground: an installed iPhone app
  // can stay open for days, and meals may have been logged or fixed elsewhere.
  const [wake, setWake] = useState(0);
  useEffect(() => {
    const onShow = () => document.visibilityState === "visible" && setWake((n) => n + 1);
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);
  useEffect(() => {
    let cancelled = false;
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
    fetch(`/api/history?from=${from.toISOString()}&to=${to.toISOString()}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { meals: { protein_g: number | null; fiber_g: number | null }[] }) => {
        if (cancelled) return;
        setToday({
          protein: d.meals.reduce((a, m) => a + Number(m.protein_g ?? 0), 0),
          fiber: d.meals.reduce((a, m) => a + Number(m.fiber_g ?? 0), 0),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [refreshKey, wake]);
  if (!goals || !today) return null;
  return (
    <a href="/history" className="block border-b border-black/5 bg-surface/60 px-4 py-2 dark:border-white/10">
      <div className="mx-auto max-w-2xl">
        <GoalBars goals={goals} protein={today.protein} fiber={today.fiber} />
      </div>
    </a>
  );
}
