import fs from "node:fs";
import path from "node:path";

const SITE_URL = "https://www.itefficience.com";
const TARGET_DEPTH = 3;
const MAX_DEPTH = 5;

export function normalize(url: string): string | null {
  const local = url.startsWith(SITE_URL) ? url.slice(SITE_URL.length) || "/" : url;
  if (!local.startsWith("/") || local.startsWith("//")) return null;
  return local.replace(/[#?].*$/, "").replace(/\/+$/, "") || "/";
}

export function extractLinks(html: string): string[] {
  const links = [...html.matchAll(/<a\s[^>]*?\bhref="([^"]*)"/g)].map((match) => normalize(match[1]));
  return [...new Set(links.filter((link) => link !== null))];
}

function readPage(outDir: string, page: string): string | null {
  const file = path.join(outDir, page === "/" ? "index.html" : `${page}.html`);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : null;
}

export function computeDepths(outDir: string): Map<string, number> {
  const depths = new Map<string, number>();
  let level = ["/"];
  for (let depth = 0; level.length > 0; depth++) {
    const next = new Set<string>();
    for (const page of level) {
      const html = readPage(outDir, page);
      if (html === null) continue;
      depths.set(page, depth);
      for (const link of extractLinks(html)) next.add(link);
    }
    level = [...next].filter((page) => !depths.has(page));
  }
  return depths;
}

function readSitemap(outDir: string): string[] {
  const xml = fs.readFileSync(path.join(outDir, "sitemap.xml"), "utf-8");
  return [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)]
    .map((match) => normalize(match[1]))
    .filter((page) => page !== null);
}

export function run(outDir = path.join(process.cwd(), "out")): boolean {
  const depths = computeDepths(outDir);
  const sitemap = readSitemap(outDir);
  if (!depths.has("/") || sitemap.length === 0) {
    console.error("Page d'accueil ou sitemap vide : profondeur non vérifiable.");
    return false;
  }

  const pages = [...new Set([...sitemap, ...depths.keys()])].sort();
  const tooDeep = pages.filter((page) => (depths.get(page) ?? Infinity) > MAX_DEPTH);
  const toImprove = pages.filter((page) => {
    const depth = depths.get(page) ?? Infinity;
    return depth > TARGET_DEPTH && depth <= MAX_DEPTH;
  });
  const describe = (page: string) => {
    const depth = depths.get(page);
    return `  - ${page} : ${depth === undefined ? "inaccessible" : `${depth} clics`}`;
  };

  console.log(`${pages.length} pages vérifiées, profondeur maximale : ${Math.max(...depths.values())} clics.`);
  if (toImprove.length > 0) {
    console.warn(
      `::warning::${toImprove.length} pages à plus de ${TARGET_DEPTH} clics de l'accueil\n${toImprove.map(describe).join("\n")}`,
    );
  }
  if (tooDeep.length > 0) {
    console.error(
      `::error::${tooDeep.length} pages inaccessibles ou à plus de ${MAX_DEPTH} clics de l'accueil\n${tooDeep.map(describe).join("\n")}`,
    );
  }
  return tooDeep.length === 0;
}
