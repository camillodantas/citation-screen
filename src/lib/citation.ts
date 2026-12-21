/** Shared Citation Screen result shape — used by the real /api/audit route,
 * the simulated fallback, and the OpenUI CitationScreen component. */

export type Status = "pass" | "warn" | "fail";

export type Check = {
  id: string;
  category: string;
  title: string;
  status: Status;
  detail: string;
  fix: string;
  impact: 1 | 2 | 3 | 4 | 5;
  effort: 1 | 2 | 3 | 4 | 5;
  blocker?: boolean;
};

export type Result = {
  url: string;
  host: string;
  score: number;
  grade: string;
  checks: Check[];
  categories: { name: string; score: number; grade: string }[];
  /** "real" = fetched server-side by /api/audit; "simulated" = labelled fallback. */
  source: "real" | "simulated";
  finalUrl?: string;
  httpStatus?: number;
  fetchedAt?: string;
  fallbackReason?: string;
};

export function gradeOf(score: number): string {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 55) return "D";
  if (score >= 40) return "E";
  return "F";
}

export function statusScore(s: Status): number {
  return s === "pass" ? 100 : s === "warn" ? 55 : 10;
}

export function buildResult(
  url: string,
  host: string,
  checks: Check[],
  extra: Partial<Result> = {},
): Result {
  const score = Math.round(
    checks.reduce((sum, c) => sum + statusScore(c.status) * c.impact, 0) /
      Math.max(1, checks.reduce((sum, c) => sum + c.impact, 0)),
  );
  const categories = [...new Set(checks.map((c) => c.category))].map((name) => {
    const inCat = checks.filter((c) => c.category === name);
    const s = Math.round(
      inCat.reduce((sum, c) => sum + statusScore(c.status), 0) / inCat.length,
    );
    return { name, score: s, grade: gradeOf(s) };
  });
  return {
    url,
    host,
    score,
    grade: gradeOf(score),
    checks,
    categories,
    source: "simulated",
    ...extra,
  };
}
