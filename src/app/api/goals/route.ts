import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { DEFAULT_GOALS, parseGoals, type Goals } from "@/lib/goals";

async function currentUser() {
  try {
    return await requireUser();
  } catch {
    return null;
  }
}

export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await ensureSchema();
  const [row] = (await sql()`
    SELECT weight_kg::float8 AS weight_kg, protein_per_kg::float8 AS protein_per_kg, fiber_g::float8 AS fiber_g
    FROM goals WHERE user_email = ${me}
  `) as Goals[];
  return NextResponse.json({ goals: row ?? DEFAULT_GOALS, saved: !!row });
}

export async function PUT(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const goals = parseGoals(await req.json().catch(() => null));
  if (!goals) return NextResponse.json({ error: "bad goals" }, { status: 400 });
  await ensureSchema();
  await sql()`
    INSERT INTO goals (user_email, weight_kg, protein_per_kg, fiber_g, updated_at)
    VALUES (${me}, ${goals.weight_kg}, ${goals.protein_per_kg}, ${goals.fiber_g}, now())
    ON CONFLICT (user_email) DO UPDATE SET weight_kg = EXCLUDED.weight_kg,
      protein_per_kg = EXCLUDED.protein_per_kg, fiber_g = EXCLUDED.fiber_g, updated_at = now()
  `;
  return NextResponse.json({ goals, saved: true });
}
