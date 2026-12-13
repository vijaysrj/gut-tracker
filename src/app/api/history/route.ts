import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";

// Meals and symptoms for the signed-in person between two instants.
// The browser works out the day/week/month bounds in its own time zone.

function iso(v: string | null) {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export async function GET(req: Request) {
  let me: string;
  try {
    me = await requireUser();
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const from = iso(url.searchParams.get("from"));
  const to = iso(url.searchParams.get("to"));
  if (!from || !to || from >= to) return NextResponse.json({ error: "bad range" }, { status: 400 });
  if (new Date(to).getTime() - new Date(from).getTime() > 40 * 864e5) {
    return NextResponse.json({ error: "range too long" }, { status: 400 });
  }

  await ensureSchema();
  const db = sql();
  const [meals, symptoms] = await Promise.all([
    db`
      SELECT id, eaten_at, description, location_type, place, amount_spent, currency, items,
        calories::float8 AS calories, protein_g::float8 AS protein_g, carbs_g::float8 AS carbs_g,
        fat_g::float8 AS fat_g, fiber_g::float8 AS fiber_g, sugar_g::float8 AS sugar_g, micros
      FROM meals
      WHERE user_email = ${me} AND eaten_at >= ${from} AND eaten_at < ${to}
      ORDER BY eaten_at, id
    `,
    db`
      SELECT id, occurred_at, kind, severity, notes FROM symptoms
      WHERE user_email = ${me} AND occurred_at >= ${from} AND occurred_at < ${to}
      ORDER BY occurred_at, id
    `,
  ]);
  return NextResponse.json({ meals, symptoms });
}
