// Daily protein and fibre targets, set per person.

export type Goals = {
  weight_kg: number | null;
  protein_per_kg: number;
  fiber_g: number;
};

// 1.6 g protein per kg body weight a day is where muscle gain from resistance
// training levels off in most studies (range 1.4–2.2). 30 g fibre a day is the
// usual adult target (ICMR-NIN: about 30 g per 2000 kcal).
export const DEFAULT_GOALS: Goals = { weight_kg: null, protein_per_kg: 1.6, fiber_g: 30 };

export type Targets = { protein_g: number | null; fiber_g: number };

export function targets(g: Goals): Targets {
  return {
    protein_g: g.weight_kg ? Math.round(g.weight_kg * g.protein_per_kg) : null,
    fiber_g: g.fiber_g,
  };
}

/** Accepts a partial body from the settings form; null if anything is out of range. */
export function parseGoals(body: unknown): Goals | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const n = (v: unknown) => (v === null || v === "" || v === undefined ? null : Number(v));
  const weight = n(b.weight_kg);
  const perKg = n(b.protein_per_kg) ?? DEFAULT_GOALS.protein_per_kg;
  const fiber = n(b.fiber_g) ?? DEFAULT_GOALS.fiber_g;
  if (weight !== null && !(weight >= 25 && weight <= 300)) return null;
  if (!(perKg >= 0.5 && perKg <= 3.5)) return null;
  if (!(fiber >= 5 && fiber <= 100)) return null;
  return {
    weight_kg: weight === null ? null : Math.round(weight * 10) / 10,
    protein_per_kg: Math.round(perKg * 10) / 10,
    fiber_g: Math.round(fiber),
  };
}
