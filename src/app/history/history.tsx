"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { GoalBars, GoalsEditor, goalStatus, useGoals } from "../goals";
import { targets, type Goals } from "@/lib/goals";

type Period = "day" | "week" | "month";

type Item = {
  name: string;
  quantity: string;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
};

type Meal = {
  id: number;
  eaten_at: string;
  description: string;
  location_type: string;
  place: string | null;
  amount_spent: string | number | null;
  currency: string | null;
  items: Item[];
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sugar_g: number | null;
  micros: Record<string, number | null>;
};

type Symptom = { id: number; occurred_at: string; kind: string; severity: number | null; notes: string | null };

const MACROS = [
  { key: "calories", label: "Calories", unit: "kcal" },
  { key: "protein_g", label: "Protein", unit: "g" },
  { key: "carbs_g", label: "Carbs", unit: "g" },
  { key: "fat_g", label: "Fat", unit: "g" },
  { key: "fiber_g", label: "Fibre", unit: "g" },
  { key: "sugar_g", label: "Sugar", unit: "g" },
] as const;

const MICROS: { key: string; label: string; unit: string }[] = [
  { key: "sodium_mg", label: "Sodium", unit: "mg" },
  { key: "potassium_mg", label: "Potassium", unit: "mg" },
  { key: "calcium_mg", label: "Calcium", unit: "mg" },
  { key: "iron_mg", label: "Iron", unit: "mg" },
  { key: "magnesium_mg", label: "Magnesium", unit: "mg" },
  { key: "zinc_mg", label: "Zinc", unit: "mg" },
  { key: "vitamin_a_mcg", label: "Vitamin A", unit: "mcg" },
  { key: "vitamin_c_mg", label: "Vitamin C", unit: "mg" },
  { key: "vitamin_d_mcg", label: "Vitamin D", unit: "mcg" },
  { key: "vitamin_b12_mcg", label: "Vitamin B12", unit: "mcg" },
  { key: "folate_mcg", label: "Folate", unit: "mcg" },
];

type MacroKey = (typeof MACROS)[number]["key"];
type Totals = Record<MacroKey, number> & { micros: Record<string, number> };

// ---- local-time date helpers (the browser's time zone is the person's) ----

function startOf(period: Period, d: Date) {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (period === "week") s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); // Monday
  if (period === "month") s.setDate(1);
  return s;
}

function shift(period: Period, start: Date, n: number) {
  const d = new Date(start);
  if (period === "day") d.setDate(d.getDate() + n);
  if (period === "week") d.setDate(d.getDate() + 7 * n);
  if (period === "month") d.setMonth(d.getMonth() + n);
  return d;
}

function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function rangeLabel(period: Period, start: Date, end: Date) {
  const today = startOf("day", new Date());
  if (period === "day") {
    if (start.getTime() === today.getTime()) return "Today";
    if (start.getTime() === shift("day", today, -1).getTime()) return "Yesterday";
    return start.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }
  if (period === "month") return start.toLocaleDateString([], { month: "long", year: "numeric" });
  const last = shift("day", end, -1);
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  return `${start.toLocaleDateString([], opts)} – ${last.toLocaleDateString([], { ...opts, year: "numeric" })}`;
}

function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function parseYmd(v: string) {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function ExportPanel({ from, to, onClose }: { from: Date; to: Date; onClose: () => void }) {
  const [today] = useState(() => startOf("day", new Date()));
  const [a, setA] = useState(ymd(from));
  const [b, setB] = useState(ymd(shift("day", to, -1)));
  const start = a ? parseYmd(a) : null;
  const end = b ? shift("day", parseYmd(b), 1) : null;
  const valid = start && end && start < end;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const href = valid
    ? `/api/export?from=${start.toISOString()}&to=${end.toISOString()}&tz=${encodeURIComponent(tz)}`
    : undefined;
  const preset = (days: number) => {
    setA(ymd(shift("day", today, -(days - 1))));
    setB(ymd(today));
  };
  return (
    <section className="space-y-3 rounded-xl border border-accent/30 bg-surface p-3">
      <div className="flex items-baseline justify-between">
        <h2 className="font-medium">Export to Excel</h2>
        <button onClick={onClose} className="text-sm text-muted">
          Close
        </button>
      </div>
      <p className="text-xs text-muted">
        A spreadsheet with a daily summary, every meal with its nutrients, each food item, and your symptoms. Good for
        sharing with a nutritionist or doctor.
      </p>
      <div className="flex flex-wrap gap-2 text-xs">
        {[
          ["Last 7 days", 7],
          ["Last 30 days", 30],
          ["Last 3 months", 91],
          ["Last year", 365],
        ].map(([label, days]) => (
          <button key={label} onClick={() => preset(days as number)} className="rounded-full bg-bubble px-3 py-1">
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <label className="space-y-1">
          <span className="text-xs text-muted">From</span>
          <input type="date" value={a} max={b || undefined} onChange={(e) => setA(e.target.value)}
            className="w-full rounded-lg border border-black/10 bg-background px-2 py-1.5 dark:border-white/15" />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-muted">To</span>
          <input type="date" value={b} min={a || undefined} onChange={(e) => setB(e.target.value)}
            className="w-full rounded-lg border border-black/10 bg-background px-2 py-1.5 dark:border-white/15" />
        </label>
      </div>
      <a
        href={href}
        aria-disabled={!valid}
        className={`block rounded-xl bg-accent px-4 py-2.5 text-center font-medium text-white ${valid ? "" : "pointer-events-none opacity-50"}`}
      >
        Download .xlsx
      </a>
    </section>
  );
}

function sum(meals: Meal[]): Totals {
  const t = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0, micros: {} } as Totals;
  for (const m of meals) {
    for (const { key } of MACROS) t[key] += Number(m[key] ?? 0);
    for (const [k, v] of Object.entries(m.micros ?? {})) {
      if (typeof v === "number") t.micros[k] = (t.micros[k] ?? 0) + v;
    }
  }
  return t;
}

const fmt = (v: number) => Math.round(v).toLocaleString("en-IN");

function money(amount: number, currency: string | null) {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency ?? ""} ${amount}`;
  }
}

function time(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// ---- views ----

function MacroGrid({ t, divisor }: { t: Totals; divisor: number }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {MACROS.map(({ key, label, unit }) => (
        <div key={key} className="rounded-xl bg-surface px-3 py-2 dark:border-white/10">
          <div className="text-xs text-muted">{label}</div>
          <div className="text-lg font-semibold tabular-nums">
            {fmt(t[key] / divisor)}
            <span className="ml-0.5 text-xs font-normal text-muted">{unit}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function MealRow({ m, showItems }: { m: Meal; showItems: boolean }) {
  const spent = m.amount_spent == null ? null : Number(m.amount_spent);
  const where =
    m.location_type === "outside"
      ? ["🍽️", m.place, spent != null ? money(spent, m.currency) : null].filter(Boolean).join(" ")
      : "🏠";
  return (
    <li className="rounded-xl border border-black/5 bg-surface px-3 py-2 text-sm dark:border-white/10">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{m.description}</span>
        <span className="shrink-0 text-xs text-muted">{time(m.eaten_at)}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted tabular-nums">
        <span className="font-semibold text-foreground">{fmt(Number(m.calories ?? 0))} kcal</span>
        <span>Protein {fmt(Number(m.protein_g ?? 0))}g</span>
        <span>Carbs {fmt(Number(m.carbs_g ?? 0))}g</span>
        <span>Fat {fmt(Number(m.fat_g ?? 0))}g</span>
        <span>Fibre {fmt(Number(m.fiber_g ?? 0))}g</span>
        <span>{where}</span>
      </div>
      {showItems && m.items?.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 border-t border-black/5 pt-1.5 text-xs text-muted dark:border-white/10">
          {m.items.map((it, i) => (
            <li key={i} className="flex justify-between gap-2">
              <span>
                {it.name} <span className="opacity-70">· {it.quantity}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                {it.calories != null ? `${fmt(it.calories)} kcal` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function GoalMark({ met, label }: { met: boolean | null; label: string }) {
  if (met == null) return null;
  return (
    <span className={met ? "text-emerald-600 dark:text-emerald-400" : "opacity-60"}>
      {met ? "✓" : "✗"} {label}
    </span>
  );
}

function GoalHitTile({ label, n, total, target, onEdit }: {
  label: string;
  n: number | null;
  total: number;
  target: string;
  onEdit: () => void;
}) {
  return (
    <div className="flex-1 rounded-xl bg-surface px-3 py-2">
      <div className="text-xs text-muted">
        {label} <span className="opacity-70">· {target}</span>
      </div>
      <div className="text-lg font-semibold tabular-nums">
        {n == null ? (
          <button onClick={onEdit} className="text-sm font-medium text-accent">
            Set your weight
          </button>
        ) : (
          <>
            {n}
            <span className="text-sm font-normal text-muted"> of {total} days</span>
          </>
        )}
      </div>
    </div>
  );
}

/** Week/month: how many logged days hit each target. */
function GoalSummary({ goals, days, onEdit }: { goals: Goals; days: { meals: Meal[] }[]; onEdit: () => void }) {
  const t = targets(goals);
  const logged = days.filter((d) => d.meals.length > 0);
  const hits = logged.map((d) => {
    const x = sum(d.meals);
    return goalStatus(goals, x.protein_g, x.fiber_g);
  });
  const count = (k: "protein" | "fiber") => hits.filter((h) => h[k]).length;
  return (
    <div className="flex gap-2">
      <GoalHitTile onEdit={onEdit} total={logged.length} label="Protein goal hit" n={t.protein_g == null ? null : count("protein")} target={t.protein_g == null ? "no target" : `${t.protein_g} g`} />
      <GoalHitTile onEdit={onEdit} total={logged.length} label="Fibre goal hit" n={count("fiber")} target={`${t.fiber_g} g`} />
    </div>
  );
}

function SymptomRow({ s }: { s: Symptom }) {
  return (
    <li className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-sm">
      <span className="font-medium capitalize">{s.kind}</span>
      {s.severity != null && <span className="ml-2 text-xs text-muted">{s.severity}/5</span>}
      <span className="float-right text-xs text-muted">{time(s.occurred_at)}</span>
    </li>
  );
}

export default function History() {
  const [period, setPeriod] = useState<Period>("day");
  const [start, setStart] = useState(() => startOf("day", new Date()));
  const [today] = useState(() => startOf("day", new Date()));
  const [loaded, setLoaded] = useState<{ key: string; meals?: Meal[]; symptoms?: Symptom[]; error?: string } | null>(null);
  const router = useRouter();
  const [showMicros, setShowMicros] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { goals, saved: goalsSaved, save: saveGoals } = useGoals();
  const [editingGoals, setEditingGoals] = useState(false);

  const end = useMemo(() => shift(period, start, 1), [period, start]);
  const isCurrent = end.getTime() > today.getTime();
  const key = `${start.toISOString()}_${end.toISOString()}`;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/history?from=${start.toISOString()}&to=${end.toISOString()}`, { cache: "no-store" })
      .then((r) => {
        if (r.status === 401) router.push("/login");
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((d) => !cancelled && setLoaded({ key, ...d }))
      .catch(() => !cancelled && setLoaded({ key, error: "Couldn't load. Try again." }));
    return () => {
      cancelled = true;
    };
  }, [key, start, end, router]);

  const current = loaded?.key === key ? loaded : null;
  const error = current?.error ?? null;
  const data = useMemo(
    () => (current?.meals && current.symptoms ? { meals: current.meals, symptoms: current.symptoms } : null),
    [current],
  );

  function pick(p: Period) {
    setPeriod(p);
    // Keep the anchor day: today if looking at the current range, else the range's first day.
    setStart(startOf(p, isCurrent ? new Date() : start));
  }

  const totals = data ? sum(data.meals) : null;

  // Days with at least one meal, for averages over a week/month.
  const days = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, { date: Date; meals: Meal[]; symptoms: Symptom[] }>();
    const get = (iso: string) => {
      const d = new Date(iso);
      const k = dayKey(d);
      if (!map.has(k)) map.set(k, { date: startOf("day", d), meals: [], symptoms: [] });
      return map.get(k)!;
    };
    data.meals.forEach((m) => get(m.eaten_at).meals.push(m));
    data.symptoms.forEach((s) => get(s.occurred_at).symptoms.push(s));
    return [...map.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [data]);

  const loggedDays = days.filter((d) => d.meals.length > 0).length;
  const outside = data?.meals.filter((m) => m.location_type === "outside") ?? [];
  const spent = outside.reduce((a, m) => a + Number(m.amount_spent ?? 0), 0);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 border-b border-black/5 bg-surface/80 px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] backdrop-blur dark:border-white/10">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <Link href="/" className="text-sm text-accent">
            ‹ Chat
          </Link>
          <h1 className="text-lg font-semibold">History</h1>
          <button onClick={() => setExporting((v) => !v)} className="text-sm font-medium text-accent">
            Export
          </button>
        </div>
        <div className="mx-auto mt-3 grid max-w-2xl grid-cols-3 rounded-xl bg-bubble p-1 text-sm">
          {(["day", "week", "month"] as const).map((p) => (
            <button
              key={p}
              onClick={() => pick(p)}
              className={`rounded-lg py-1.5 capitalize ${period === p ? "bg-surface font-medium shadow-sm" : "text-muted"}`}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="mx-auto mt-2 flex max-w-2xl items-center justify-between">
          <button onClick={() => setStart(shift(period, start, -1))} className="px-3 py-1 text-xl text-muted" aria-label="Previous">
            ‹
          </button>
          <span className="font-medium">{rangeLabel(period, start, end)}</span>
          <button
            onClick={() => setStart(shift(period, start, 1))}
            disabled={isCurrent}
            className="px-3 py-1 text-xl text-muted disabled:opacity-25"
            aria-label="Next"
          >
            ›
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
        {exporting && (
          <ExportPanel key={`${period}${start.getTime()}`} from={start} to={end} onClose={() => setExporting(false)} />
        )}
        {editingGoals && goals && (
          <GoalsEditor goals={goals} save={saveGoals} onClose={() => setEditingGoals(false)} />
        )}
        {error && <p className="text-center text-sm text-red-600">{error}</p>}
        {!data && !error && <p className="text-center text-sm text-muted">Loading…</p>}

        {data && totals && (
          <>
            <section className="space-y-2">
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-medium text-muted">Total</h2>
                <span className="text-xs text-muted">
                  {data.meals.length} meal{data.meals.length === 1 ? "" : "s"}
                  {outside.length > 0 && ` · ${outside.length} outside`}
                  {spent > 0 && ` · ${money(spent, outside[0]?.currency)} spent`}
                </span>
              </div>
              <MacroGrid t={totals} divisor={1} />
            </section>

            {goals && (period === "day" || loggedDays > 0) && (
              <section className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-sm font-medium text-muted">Protein &amp; fibre goals</h2>
                  <button onClick={() => setEditingGoals((v) => !v)} className="text-xs text-accent">
                    {goalsSaved ? "Edit targets" : "Set targets"}
                  </button>
                </div>
                {period === "day" ? (
                  <div className="rounded-xl bg-surface px-3 py-2.5">
                    <GoalBars goals={goals} protein={totals.protein_g} fiber={totals.fiber_g} onEdit={() => setEditingGoals(true)} />
                  </div>
                ) : (
                  <GoalSummary goals={goals} days={days} onEdit={() => setEditingGoals(true)} />
                )}
              </section>
            )}

            {period !== "day" && loggedDays > 1 && (
              <section className="space-y-2">
                <h2 className="text-sm font-medium text-muted">
                  Daily average <span className="font-normal">(over {loggedDays} days logged)</span>
                </h2>
                <MacroGrid t={totals} divisor={loggedDays} />
              </section>
            )}

            {data.meals.length > 0 && (
              <section>
                <button onClick={() => setShowMicros((v) => !v)} className="text-sm font-medium text-muted">
                  {showMicros ? "▾" : "▸"} Vitamins &amp; minerals
                </button>
                {showMicros && (
                  <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-surface px-3 py-2 text-sm sm:grid-cols-3">
                    {MICROS.map(({ key, label, unit }) => (
                      <div key={key} className="flex justify-between gap-2">
                        <span className="text-muted">{label}</span>
                        <span className="tabular-nums">
                          {totals.micros[key] != null
                            ? `${fmt(totals.micros[key] / (period === "day" ? 1 : Math.max(loggedDays, 1)))} ${unit}`
                            : "–"}
                        </span>
                      </div>
                    ))}
                    {period !== "day" && (
                      <p className="col-span-full pt-1 text-xs text-muted">Daily averages</p>
                    )}
                  </div>
                )}
              </section>
            )}

            {days.length === 0 && (
              <p className="pt-8 text-center text-muted">Nothing logged {period === "day" ? "this day" : `this ${period}`}.</p>
            )}

            {days.map((d) => {
              const t = sum(d.meals);
              const hit = goals && d.meals.length > 0 ? goalStatus(goals, t.protein_g, t.fiber_g) : null;
              return (
                <section key={dayKey(d.date)} className="space-y-2">
                  {period !== "day" && (
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-black/5 pb-1 dark:border-white/10">
                      <h3 className="font-medium">
                        {d.date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}
                      </h3>
                      <span className="text-xs text-muted tabular-nums">
                        {fmt(t.calories)} kcal · Protein {fmt(t.protein_g)}g · Carbs {fmt(t.carbs_g)}g · Fat {fmt(t.fat_g)}g · Fibre {fmt(t.fiber_g)}g
                        {hit && (
                          <span className="ml-2 inline-block space-x-1.5">
                            <GoalMark met={hit.protein} label="Protein" />
                            <GoalMark met={hit.fiber} label="Fibre" />
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                  <ul className="space-y-2">
                    {[
                      ...d.meals.map((m) => ({ at: m.eaten_at, el: <MealRow key={`m${m.id}`} m={m} showItems={period === "day"} /> })),
                      ...d.symptoms.map((s) => ({ at: s.occurred_at, el: <SymptomRow key={`s${s.id}`} s={s} /> })),
                    ]
                      .sort((a, b) => a.at.localeCompare(b.at))
                      .map((x) => x.el)}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </main>
    </div>
  );
}
