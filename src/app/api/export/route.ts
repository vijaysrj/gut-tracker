import ExcelJS from "exceljs";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { DEFAULT_GOALS, targets, type Goals } from "@/lib/goals";

// Excel export of the signed-in person's meals and symptoms, for sharing with a
// nutritionist or doctor. Dates and times are shown in the person's time zone.

export const maxDuration = 60;

type Item = {
  name: string;
  quantity: string;
  grams: number | null;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
};

type MealRow = {
  eaten_at: Date | string;
  description: string;
  location_type: string;
  place: string | null;
  amount_spent: number | null;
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

type SymptomRow = { occurred_at: Date | string; kind: string; severity: number | null; notes: string | null };

const MICROS: [string, string][] = [
  ["sodium_mg", "Sodium (mg)"],
  ["potassium_mg", "Potassium (mg)"],
  ["calcium_mg", "Calcium (mg)"],
  ["iron_mg", "Iron (mg)"],
  ["magnesium_mg", "Magnesium (mg)"],
  ["zinc_mg", "Zinc (mg)"],
  ["vitamin_a_mcg", "Vitamin A (mcg)"],
  ["vitamin_c_mg", "Vitamin C (mg)"],
  ["vitamin_d_mcg", "Vitamin D (mcg)"],
  ["vitamin_b12_mcg", "Vitamin B12 (mcg)"],
  ["folate_mcg", "Folate (mcg)"],
];

const MACROS = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g"] as const;
const MACRO_HEADERS = ["Calories (kcal)", "Protein (g)", "Carbs (g)", "Fat (g)", "Fibre (g)", "Sugar (g)"];

function iso(v: string | null) {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

const num = (v: unknown) => (v == null || v === "" ? null : Math.round(Number(v) * 10) / 10);

export async function GET(req: Request) {
  let me: string;
  try {
    me = await requireUser();
  } catch {
    return new Response("unauthorized", { status: 401 });
  }
  const url = new URL(req.url);
  const from = iso(url.searchParams.get("from"));
  const to = iso(url.searchParams.get("to"));
  const tzParam = url.searchParams.get("tz") ?? "";
  const timeZone = /^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/.test(tzParam) ? tzParam : "Asia/Kolkata";
  if (!from || !to || from >= to) return new Response("bad range", { status: 400 });
  if (new Date(to).getTime() - new Date(from).getTime() > 3 * 366 * 864e5) {
    return new Response("range too long", { status: 400 });
  }

  await ensureSchema();
  const db = sql();
  const [meals, symptoms, goalRows] = (await Promise.all([
    db`
      SELECT eaten_at, description, location_type, place, amount_spent::float8 AS amount_spent, currency, items,
        calories::float8 AS calories, protein_g::float8 AS protein_g, carbs_g::float8 AS carbs_g,
        fat_g::float8 AS fat_g, fiber_g::float8 AS fiber_g, sugar_g::float8 AS sugar_g, micros
      FROM meals
      WHERE user_email = ${me} AND eaten_at >= ${from} AND eaten_at < ${to}
      ORDER BY eaten_at, id
    `,
    db`
      SELECT occurred_at, kind, severity, notes FROM symptoms
      WHERE user_email = ${me} AND occurred_at >= ${from} AND occurred_at < ${to}
      ORDER BY occurred_at, id
    `,
    db`
      SELECT weight_kg::float8 AS weight_kg, protein_per_kg::float8 AS protein_per_kg, fiber_g::float8 AS fiber_g
      FROM goals WHERE user_email = ${me}
    `,
  ])) as [MealRow[], SymptomRow[], Goals[]];
  const target = targets(goalRows[0] ?? DEFAULT_GOALS);
  const P = MACROS.indexOf("protein_g");
  const F = MACROS.indexOf("fiber_g");
  const met = (v: number, t: number | null) => (t == null ? null : v >= t ? "Yes" : "No");

  const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" });
  const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false });
  const date = (v: Date | string) => dateFmt.format(new Date(v)); // YYYY-MM-DD
  const time = (v: Date | string) => timeFmt.format(new Date(v));
  const weekday = (v: Date | string) => dayFmt.format(new Date(v));

  const wb = new ExcelJS.Workbook();
  wb.creator = "Gut Tracker";
  wb.created = new Date();

  function sheet(name: string, headers: string[], widths: number[]) {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = headers.map((header, i) => ({ header, width: widths[i] ?? 12 }));
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2F7D4F" } };
    h.alignment = { vertical: "middle", wrapText: true };
    h.height = 30;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
    return ws;
  }

  // 1. Daily summary
  const daily = new Map<
    string,
    { day: string; meals: number; outside: number; spent: number; totals: number[]; ate: string[]; symptoms: string[] }
  >();
  const dayOf = (k: string, v: Date | string) => {
    if (!daily.has(k)) daily.set(k, { day: weekday(v), meals: 0, outside: 0, spent: 0, totals: MACROS.map(() => 0), ate: [], symptoms: [] });
    return daily.get(k)!;
  };
  for (const m of meals) {
    const d = dayOf(date(m.eaten_at), m.eaten_at);
    d.meals++;
    const items = (m.items ?? []).map((i) => `${i.name} (${i.quantity})`).join(", ");
    d.ate.push(`${time(m.eaten_at)} ${m.description}${items ? `: ${items}` : ""}${m.location_type === "outside" ? ` [outside${m.place ? `, ${m.place}` : ""}]` : ""}`);
    if (m.location_type === "outside") {
      d.outside++;
      d.spent += Number(m.amount_spent ?? 0);
    }
    MACROS.forEach((k, i) => (d.totals[i] += Number(m[k] ?? 0)));
  }
  for (const s of symptoms) {
    dayOf(date(s.occurred_at), s.occurred_at).symptoms.push(
      `${s.kind}${s.severity != null ? ` (${s.severity}/5)` : ""} at ${time(s.occurred_at)}`,
    );
  }
  const summary = sheet(
    "Daily summary",
    [
      "Date", "Day", "What I ate", "Meals", "Eaten outside", "Spent outside", ...MACRO_HEADERS,
      `Protein goal met (${target.protein_g ?? "no target"}${target.protein_g != null ? " g" : ""})`,
      `Fibre goal met (${target.fiber_g} g)`, "Symptoms",
    ],
    [12, 6, 70, 8, 10, 12, 12, 11, 11, 10, 10, 10, 14, 14, 50],
  );
  for (const [k, d] of [...daily.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const logged = d.meals > 0;
    summary.addRow([
      k, d.day, d.ate.join("\n") || null, d.meals, d.outside, d.spent || null, ...d.totals.map(num),
      logged ? met(d.totals[P], target.protein_g) : null,
      logged ? met(d.totals[F], target.fiber_g) : null,
      d.symptoms.join("; ") || null,
    ]);
  }

  // 2. Meals
  const mealsWs = sheet(
    "Meals",
    ["Date", "Time", "Meal", "Home / outside", "Place", "Amount spent", "Currency", ...MACRO_HEADERS, ...MICROS.map(([, h]) => h), "What was in it"],
    [12, 7, 36, 12, 18, 10, 8, 12, 11, 11, 10, 10, 10, ...MICROS.map(() => 11), 60],
  );
  for (const m of meals) {
    mealsWs.addRow([
      date(m.eaten_at),
      time(m.eaten_at),
      m.description,
      m.location_type === "outside" ? "Outside" : m.location_type === "home" ? "Home" : "Unknown",
      m.place,
      num(m.amount_spent),
      m.amount_spent != null ? m.currency : null,
      ...MACROS.map((k) => num(m[k])),
      ...MICROS.map(([k]) => num(m.micros?.[k])),
      (m.items ?? []).map((i) => `${i.name} (${i.quantity})`).join(", "),
    ]);
  }

  // 3. Food items, one row per item
  const itemsWs = sheet(
    "Food items",
    ["Date", "Time", "Meal", "Food", "Portion", "Grams", "Calories (kcal)", "Protein (g)", "Carbs (g)", "Fat (g)", "Fibre (g)"],
    [12, 7, 30, 28, 16, 8, 12, 11, 11, 10, 10],
  );
  for (const m of meals) {
    for (const i of m.items ?? []) {
      itemsWs.addRow([
        date(m.eaten_at), time(m.eaten_at), m.description, i.name, i.quantity, num(i.grams),
        num(i.calories), num(i.protein_g), num(i.carbs_g), num(i.fat_g), num(i.fiber_g),
      ]);
    }
  }

  // 4. Symptoms
  const sympWs = sheet("Symptoms", ["Date", "Time", "Symptom", "Severity (1-5)", "Notes"], [12, 7, 20, 10, 50]);
  for (const s of symptoms) {
    sympWs.addRow([date(s.occurred_at), time(s.occurred_at), s.kind, s.severity, s.notes]);
  }

  for (const ws of wb.worksheets) {
    ws.eachRow((row, i) => {
      if (i > 1) row.alignment = { vertical: "top", wrapText: true };
    });
  }

  const first = date(from);
  const last = date(new Date(new Date(to).getTime() - 1));
  const filename = first === last ? `gut-tracker-${first}.xlsx` : `gut-tracker-${first}-to-${last}.xlsx`;
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
