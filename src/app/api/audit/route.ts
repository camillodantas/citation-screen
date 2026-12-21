/**
 * POST /api/audit { url } — REAL server-side audit of one public page.
 *
 * Fetches the page (plus /robots.txt and /llms.txt on the same origin),
 * parses the HTML that actually came back, and returns the same Result
 * shape the UI already renders (src/lib/citation.ts), with source:"real".
 *
 * SSRF guard: only http/https, default ports only, no URL credentials,
 * hostname must be a public FQDN, every DNS answer (and every redirect
 * hop) must be a public IP — localhost / private / reserved / link-local
 * / multicast / CGNAT / documentation ranges are rejected before fetch.
 * Timeout 8s per request, body capped (1.5 MB page, 256 KB robots/llms),
 * max 5 redirects, each hop re-validated. Residual risk: DNS rebinding
 * between validation and connect (TOCTOU) is not fully eliminated without
 * IP pinning; see README.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { buildResult, type Check, type Status } from "@/lib/citation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 1_500_000;
const MAX_TEXT_BYTES = 256_000;
const UA =
  "CitationScreen/1.0 (+https://openui.com; AI-crawler readiness audit)";

/* ---------------- SSRF guard ---------------- */

function isPublicIPv4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255))
    return false;
  const [a, b] = p;
  if (a === 0 || a === 10 || a === 127) return false; // unspecified/private/loopback
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64/10
  if (a === 169 && b === 254) return false; // link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // private
  if (a === 192 && (b === 0 || b === 88 || b === 168)) return false; // 192.0.0/24, 192.88.99/24, private
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return false; // benchmarking/fake-IP + TEST-NET-2
  if (a === 203 && b === 0) return false; // TEST-NET-3
  if (a >= 224) return false; // multicast + reserved + broadcast
  return true;
}

function isPublicIP(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return isPublicIPv4(ip);
  if (kind !== 6) return false;
  const lower = ip.toLowerCase();
  const mapped = lower.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPublicIPv4(mapped[1]);
  if (lower === "::" || lower === "::1") return false;
  const first = parseInt(lower.split(":")[0] || "0", 16);
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique-local
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return false; // multicast
  if (lower.startsWith("2001:db8")) return false; // documentation
  if (lower.startsWith("64:ff9b")) return false; // NAT64 well-known prefix
  return true;
}

class AuditError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

async function assertPublicUrl(u: URL): Promise<void> {
  if (u.protocol !== "http:" && u.protocol !== "https:")
    throw new AuditError("Only http:// and https:// URLs can be audited.");
  if (u.username || u.password)
    throw new AuditError("URLs with embedded credentials are not audited.");
  if (u.port && u.port !== "80" && u.port !== "443")
    throw new AuditError("Only the default http/https ports (80/443) can be audited.");
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  )
    throw new AuditError("Local/internal hostnames cannot be audited.");
  if (isIP(host)) {
    if (!isPublicIP(host))
      throw new AuditError("That IP address is not a public address.");
    return;
  }
  if (!host.includes("."))
    throw new AuditError("That does not look like a public URL. Try something like example.com/guide.");
  let answers: { address: string }[];
  try {
    answers = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new AuditError(`Could not resolve ${host} in DNS.`, 502);
  }
  if (!answers.length)
    throw new AuditError(`${host} does not resolve to a public IP address.`);
  if (answers.every((a) => isPublicIP(a.address))) return;
  // Fake-IP DNS (198.18.0.0/15, used by some proxies/sandboxes) rewrites
  // every answer into the benchmarking range. Don't just allow it: verify
  // the real addresses over DNS-over-HTTPS and require those to be public.
  const fakeIp = (ip: string) => /^198\.(18|19)\./.test(ip);
  if (answers.some((a) => !isPublicIP(a.address) && !fakeIp(a.address)))
    throw new AuditError(`${host} does not resolve to a public IP address.`);
  const real: string[] = [];
  for (const type of ["A", "AAAA"]) {
    try {
      const r = await fetch(
        `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`,
        { signal: AbortSignal.timeout(4_000), headers: { accept: "application/dns-json" } },
      );
      const j = (await r.json()) as { Answer?: { data?: string }[] };
      for (const a of j.Answer ?? [])
        if (a.data && isIP(a.data)) real.push(a.data);
    } catch { /* fall through to block */ }
  }
  if (!real.length || real.some((ip) => !isPublicIP(ip)))
    throw new AuditError(`${host} does not resolve to a public IP address.`);
}

/* ---------------- guarded fetch ---------------- */

type Fetched = {
  finalUrl: string;
  status: number;
  headers: Headers;
  body: string;
  truncated: boolean;
  redirects: number;
};

async function readCapped(res: Response, maxBytes: number) {
  if (!res.body) return { text: "", truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      chunks.push(value.subarray(0, value.byteLength - (total - maxBytes)));
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return { text: buf.toString("utf8"), truncated };
}

async function fetchGuarded(start: URL, maxBytes: number): Promise<Fetched> {
  let current = start;
  for (let hop = 0; ; hop++) {
    await assertPublicUrl(current);
    let res: Response;
    try {
      res = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,text/plain,*/*;q=0.5" },
        cache: "no-store",
      });
    } catch (e) {
      const msg = e instanceof Error && e.name === "TimeoutError"
        ? `Timed out after ${TIMEOUT_MS / 1000}s fetching ${current.hostname}.`
        : `Could not fetch ${current.hostname} (${e instanceof Error ? e.message : "network error"}).`;
      throw new AuditError(msg, 502);
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      if (!loc) throw new AuditError(`Redirect (${res.status}) without a Location header.`, 502);
      if (hop >= MAX_REDIRECTS)
        throw new AuditError(`Too many redirects (>${MAX_REDIRECTS}).`, 502);
      current = new URL(loc, current);
      continue;
    }
    const { text, truncated } = await readCapped(res, maxBytes);
    return {
      finalUrl: current.toString(),
      status: res.status,
      headers: res.headers,
      body: text,
      truncated,
      redirects: hop,
    };
  }
}

/* ---------------- tiny HTML parsing (regex, no deps) ---------------- */

const decode = (s: string) =>
  s
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ").trim();

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
  let m: RegExpExecArray | null;
  const inner = tag.replace(/^<\/?[a-zA-Z][\w-]*/, "");
  while ((m = re.exec(inner))) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

const tags = (html: string, name: string) =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => attrs(m[0]));

function metaContent(metas: Record<string, string>[], key: string): string {
  const hit = metas.find(
    (m) => (m.name || m.property || m["http-equiv"] || "").toLowerCase() === key,
  );
  return hit?.content ?? "";
}

function jsonLdTypes(html: string): { types: string[]; invalid: number; dates: string[] } {
  const types = new Set<string>();
  const dates: string[] = [];
  let invalid = 0;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    const t = o["@type"];
    if (typeof t === "string") types.add(t);
    if (Array.isArray(t)) t.forEach((x) => typeof x === "string" && types.add(x));
    for (const k of ["dateModified", "datePublished", "dateCreated"])
      if (typeof o[k] === "string") dates.push(o[k] as string);
    Object.values(o).forEach(walk);
  };
  for (const m of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      walk(JSON.parse(m[1].trim()));
    } catch {
      invalid++;
    }
  }
  return { types: [...types], invalid, dates };
}

/* ---------------- robots.txt ---------------- */

const AI_BOTS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User",
  "PerplexityBot", "Google-Extended", "CCBot", "Bytespider", "Meta-ExternalAgent",
];
const SEARCH_BOTS = ["Googlebot", "Bingbot"];

function robotsBlocked(robots: string, bot: string, path: string): boolean {
  // Collect groups; a bot-specific group wins over the * group.
  const groups = new Map<string, { allow: string[]; disallow: string[] }>();
  let agents: string[] = [];
  let rules: { allow: string[]; disallow: string[] } | null = null;
  const flush = () => {
    if (rules) for (const a of agents) groups.set(a, rules);
  };
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const [, field, value] = [m[0], m[1].toLowerCase(), m[2].trim()];
    if (field === "user-agent") {
      if (rules && (rules.allow.length || rules.disallow.length)) {
        flush();
        agents = [];
        rules = null;
      }
      agents.push(value.toLowerCase());
      rules ??= { allow: [], disallow: [] };
    } else if (rules && (field === "allow" || field === "disallow") && value) {
      rules[field].push(value);
    }
  }
  flush();
  const group = groups.get(bot.toLowerCase()) ?? groups.get("*");
  if (!group) return false;
  const matchLen = (pattern: string) => {
    const rx = new RegExp(
      "^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"),
    );
    return rx.test(path) ? pattern.length : -1;
  };
  const bestAllow = Math.max(-1, ...group.allow.map(matchLen));
  const bestDisallow = Math.max(-1, ...group.disallow.map(matchLen));
  return bestDisallow >= 0 && bestDisallow >= bestAllow;
}

/* ---------------- audit ---------------- */

const trunc = (s: string, n = 110) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

async function audit(input: string) {
  const trimmed = input.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed))
    throw new AuditError("Only http:// and https:// URLs can be audited.");
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let start: URL;
  try {
    start = new URL(withProtocol);
  } catch {
    throw new AuditError("That URL could not be parsed. Check it and try again.");
  }

  const page = await fetchGuarded(start, MAX_HTML_BYTES);
  const final = new URL(page.finalUrl);
  const html = page.body;
  const origin = final.origin;

  const [robotsRes, llmsRes] = await Promise.all([
    fetchGuarded(new URL("/robots.txt", origin), MAX_TEXT_BYTES).catch(() => null),
    fetchGuarded(new URL("/llms.txt", origin), MAX_TEXT_BYTES).catch(() => null),
  ]);

  const metas = tags(html, "meta");
  const links = tags(html, "link");
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const description = metaContent(metas, "description");
  const canonicalRaw = links.find((l) =>
    (l.rel || "").toLowerCase().split(/\s+/).includes("canonical"),
  )?.href ?? "";
  const lang = attrs(html.match(/<html\b[^>]*>/i)?.[0] ?? "").lang ?? "";
  const viewport = metaContent(metas, "viewport");
  const og = ["og:title", "og:description", "og:image", "og:type"].filter(
    (k) => metaContent(metas, k),
  );
  const headings = [1, 2, 3].map(
    (n) => [...html.matchAll(new RegExp(`<h${n}\\b[^>]*>([\\s\\S]*?)</h${n}>`, "gi"))],
  );
  const h1Text = decode((headings[0][0]?.[1] ?? "").replace(/<[^>]+>/g, " "));
  const ld = jsonLdTypes(html);

  const text = decode(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  );
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const textRatio = html.length ? Math.round((text.length / html.length) * 100) : 0;

  const noindexMeta = metas.some(
    (m) =>
      /^(robots|googlebot|bingbot)$/i.test(m.name || "") &&
      /\b(noindex|none)\b/i.test(m.content || ""),
  );
  const xRobots = page.headers.get("x-robots-tag") ?? "";
  const noindexHeader = /\b(noindex|none)\b/i.test(xRobots);

  const robotsOk = robotsRes !== null && robotsRes.status === 200;
  const blockedAi = robotsOk
    ? AI_BOTS.filter((b) => robotsBlocked(robotsRes.body, b, final.pathname))
    : [];
  const blockedSearch = robotsOk
    ? SEARCH_BOTS.filter((b) => robotsBlocked(robotsRes.body, b, final.pathname))
    : [];

  const llmsOk =
    llmsRes !== null && llmsRes.status === 200 && llmsRes.body.trim().length > 20 &&
    !/^\s*</.test(llmsRes.body);

  const dateEvidence =
    metaContent(metas, "article:modified_time") ||
    metaContent(metas, "article:published_time") ||
    ld.dates[0] ||
    (html.match(/<time\b[^>]*datetime\s*=\s*["']([^"']+)["']/i)?.[1] ?? "");
  const author =
    metaContent(metas, "author") || metaContent(metas, "article:author");

  const slug = final.pathname.split("/").filter(Boolean).pop() ?? "";
  const slugWords = slug.split(/[-_]/).filter(Boolean).length;

  let canonicalStatus: Status = "warn";
  let canonicalDetail = "No canonical link tag in the fetched HTML — signals can split across URL variants.";
  if (canonicalRaw) {
    try {
      const c = new URL(canonicalRaw, final);
      const same =
        c.origin === final.origin &&
        c.pathname.replace(/\/$/, "") === final.pathname.replace(/\/$/, "");
      canonicalStatus = same ? "pass" : "fail";
      canonicalDetail = same
        ? `Canonical is self-referencing: ${trunc(c.toString())}`
        : `Canonical points elsewhere: ${trunc(c.toString())} — this page hands its signals to that URL.`;
    } catch {
      canonicalDetail = `Canonical tag present but unparsable: “${trunc(canonicalRaw, 80)}”.`;
    }
  }

  const checks: Check[] = [
    {
      id: "http-status", category: "Indexability", title: "Page returns HTTP 200",
      status: page.status === 200 ? "pass" : page.status < 400 ? "warn" : "fail",
      detail: `Fetched ${trunc(page.finalUrl)} → HTTP ${page.status}` +
        (page.redirects ? ` after ${page.redirects} redirect${page.redirects === 1 ? "" : "s"}` : "") +
        `, ${Math.round(html.length / 1024)} KB of HTML${page.truncated ? " (truncated at 1.5 MB cap)" : ""}.`,
      fix: "Serve the canonical page with 200; redirect variants in one hop, never chain or soft-404.",
      impact: 5, effort: 2, blocker: true,
    },
    {
      id: "noindex", category: "Indexability", title: "No noindex directive",
      status: noindexMeta || noindexHeader ? "fail" : "pass",
      detail: noindexMeta
        ? "A robots meta tag with noindex is present in the fetched HTML — crawlers must drop this page."
        : noindexHeader
          ? `X-Robots-Tag response header says “${trunc(xRobots, 80)}” — crawlers must drop this page.`
          : "No noindex in the robots meta tag or X-Robots-Tag header of the fetched response.",
      fix: "Remove noindex from the page template and response headers, then request re-indexing.",
      impact: 5, effort: 1, blocker: true,
    },
    {
      id: "robots", category: "Crawler access", title: "robots.txt allows AI/search bots",
      status: !robotsRes
        ? "warn"
        : blockedSearch.length || blockedAi.length >= 5
          ? "fail"
          : blockedAi.length
            ? "warn"
            : "pass",
      detail: !robotsRes
        ? "robots.txt could not be fetched, so crawler access could not be verified."
        : !robotsOk
          ? `No robots.txt served (HTTP ${robotsRes.status}) — no crawler restrictions declared.`
          : blockedAi.length || blockedSearch.length
            ? `robots.txt blocks this path for: ${[...blockedSearch, ...blockedAi].join(", ")}.`
            : `robots.txt (HTTP 200) allows this path for ${AI_BOTS.join(", ")}, ${SEARCH_BOTS.join(", ")}.`,
      fix: "Allow the AI/search user-agents on this path in robots.txt; keep private areas blocked explicitly.",
      impact: 5, effort: 2, blocker: true,
    },
    {
      id: "llms", category: "Crawler access", title: "llms.txt published",
      status: llmsOk ? "pass" : "warn",
      detail: llmsOk
        ? `/llms.txt is live (${llmsRes!.body.trim().length} chars) — a curated map for AI systems.`
        : `No usable /llms.txt on this origin (HTTP ${llmsRes?.status ?? "fetch failed"}).`,
      fix: "Publish /llms.txt: one-line summary plus links to the pages you want AI systems to cite.",
      impact: 2, effort: 1,
    },
    {
      id: "render", category: "Crawler access", title: "Content in initial HTML (no JS wall)",
      status: words >= 300 ? "pass" : words >= 80 ? "warn" : "fail",
      detail: `Initial HTML carries ~${words.toLocaleString("en-US")} words of visible text (text/HTML ratio ${textRatio}%). Many AI crawlers do not execute JavaScript.`,
      fix: "Server-render the main content and headings; treat client JS as enhancement, not the source.",
      impact: 5, effort: 4,
    },
    {
      id: "canonical", category: "Canonical & URL", title: "Canonical points to this URL",
      status: canonicalStatus, detail: canonicalDetail,
      fix: "Emit a self-referencing canonical on the clean URL and strip tracking parameters from internal links.",
      impact: 4, effort: 2, blocker: true,
    },
    {
      id: "https", category: "Canonical & URL", title: "Served over HTTPS",
      status: final.protocol === "https:" ? "pass" : "fail",
      detail: final.protocol === "https:"
        ? `Final URL after redirects is https://${final.hostname} — the baseline crawlers expect.`
        : "Final URL is plain http. Crawlers and browsers treat this as untrusted.",
      fix: "Force HTTPS with a valid certificate and redirect every http variant once.",
      impact: 4, effort: 2,
    },
    {
      id: "slug", category: "Answer readiness", title: "Readable, descriptive URL slug",
      status: !slug ? "warn" : slugWords >= 2 && page.finalUrl.length <= 90 ? "pass" : "warn",
      detail: !slug
        ? "This is the homepage path, so the slug carries no topic signal."
        : `Final slug “${trunc(slug, 60)}” (${slugWords} word${slugWords === 1 ? "" : "s"}). Descriptive slugs help systems classify the page.`,
      fix: "Keep slugs short, lowercase and keyword-descriptive; redirect old variants in one hop.",
      impact: 2, effort: 3,
    },
    {
      id: "headings", category: "Answer readiness", title: "One clear H1 + question-shaped H2s",
      status: headings[0].length === 1 && headings[1].length >= 2
        ? "pass"
        : headings[0].length >= 1 ? "warn" : "fail",
      detail: `Fetched HTML has ${headings[0].length} H1, ${headings[1].length} H2, ${headings[2].length} H3` +
        (h1Text ? `; H1: “${trunc(h1Text, 80)}”.` : "."),
      fix: "One H1 naming the topic; H2s as real questions, each answered in the first two lines below it.",
      impact: 4, effort: 3,
    },
    {
      id: "schema", category: "Structured data", title: "Schema.org markup present",
      status: ld.types.length ? "pass" : "fail",
      detail: ld.types.length
        ? `JSON-LD types found in the fetched HTML: ${ld.types.join(", ")}${ld.invalid ? ` (${ld.invalid} invalid block${ld.invalid === 1 ? "" : "s"})` : ""}.`
        : `No valid JSON-LD in the fetched HTML${ld.invalid ? ` (${ld.invalid} invalid block${ld.invalid === 1 ? "" : "s"})` : ""} — AI systems get no machine-readable summary.`,
      fix: "Add JSON-LD that matches the visible content (type, headline, author, dates) and validate it.",
      impact: 4, effort: 3, blocker: true,
    },
    {
      id: "metadata", category: "Metadata", title: "Title + meta description fit",
      status:
        title.length >= 10 && title.length <= 65 && description.length >= 50 && description.length <= 170
          ? "pass"
          : title || description ? "warn" : "fail",
      detail: `Title (${title.length} chars): “${trunc(title || "— missing —", 80)}” · Description (${description.length} chars): “${trunc(description || "— missing —", 90)}”`,
      fix: "Title under ~60 chars with the entity first; description that answers, not teases, in ~155 chars.",
      impact: 3, effort: 1,
    },
    {
      id: "og", category: "Metadata", title: "Open Graph tags complete",
      status: og.length >= 3 ? "pass" : og.length ? "warn" : "fail",
      detail: og.length
        ? `Present: ${og.join(", ")}. Missing: ${["og:title", "og:description", "og:image", "og:type"].filter((k) => !og.includes(k)).join(", ") || "none"}.`
        : "No og:title / og:description / og:image / og:type in the fetched HTML.",
      fix: "Emit og:title, og:description, og:image and og:type matching the visible page.",
      impact: 2, effort: 1,
    },
    {
      id: "lang-viewport", category: "Metadata", title: "lang attribute + viewport meta",
      status: lang && viewport ? "pass" : lang || viewport ? "warn" : "fail",
      detail: `<html lang="${lang || "— missing —"}"> · viewport: ${viewport ? `“${trunc(viewport, 60)}”` : "missing"}.`,
      fix: 'Set <html lang="…"> to the page language and a responsive viewport meta.',
      impact: 2, effort: 1,
    },
    {
      id: "freshness", category: "Metadata", title: "Visible author + updated date",
      status: author && dateEvidence ? "pass" : author || dateEvidence ? "warn" : "fail",
      detail: `Author meta: ${author ? `“${trunc(author, 60)}”` : "missing"} · date evidence: ${dateEvidence ? trunc(dateEvidence, 40) : "none in meta, JSON-LD or <time>"}.`,
      fix: "Show author name/role and last-updated date on the page and in JSON-LD; update both together.",
      impact: 3, effort: 2,
    },
  ];

  return buildResult(withProtocol, final.hostname, checks, {
    source: "real",
    finalUrl: page.finalUrl,
    httpStatus: page.status,
    fetchedAt: new Date().toISOString(),
  });
}

export async function POST(req: Request) {
  let url = "";
  try {
    const body = (await req.json()) as { url?: unknown };
    url = typeof body.url === "string" ? body.url : "";
  } catch {
    return NextResponse.json({ error: "Send JSON like {\"url\":\"https://example.com\"}." }, { status: 400 });
  }
  if (!url.trim())
    return NextResponse.json({ error: "Paste a URL first." }, { status: 400 });
  try {
    return NextResponse.json(await audit(url));
  } catch (e) {
    if (e instanceof AuditError)
      return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json(
      { error: "Audit failed unexpectedly. Try again." },
      { status: 502 },
    );
  }
}
