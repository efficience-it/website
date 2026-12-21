import fs from "node:fs";
import path from "node:path";

const SITE_URL = "https://www.itefficience.com";
const CLICK = 1;
const SCROLL = 1;
const MAX_ACTIONS = 3;

export function normalize(url: string): string | null {
  if (url.startsWith("#")) return null;
  const { origin, pathname } = new URL(url, SITE_URL);
  if (origin !== SITE_URL) return null;
  return pathname.replace(/\/+$/, "") || "/";
}

function findLinks(html: string): string[] {
  return [...html.matchAll(/<a\s[^>]*?\bhref="([^"]*)"/g)]
    .map((match) => normalize(match[1]))
    .filter((link) => link !== null);
}

export function extractLinks(html: string): Map<string, number> {
  const [stickyHeader = ""] = html.match(/<header\s[^>]*\bsticky\b[^>]*>[\s\S]*?<\/header>/) ?? [];
  return new Map([
    ...findLinks(html).map((link) => [link, SCROLL + CLICK] as const),
    ...findLinks(stickyHeader).map((link) => [link, CLICK] as const),
  ]);
}

function readPage(outDir: string, page: string): string | null {
  const file = path.join(outDir, page === "/" ? "index.html" : `${page}.html`);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : null;
}

export function computeActions(outDir: string): Map<string, number> {
  const actions = new Map<string, number>();
  const queue = [new Set(["/"])];
  for (let cost = 0; cost < queue.length; cost++) {
    for (const page of queue[cost] ?? []) {
      if (actions.has(page)) continue;
      const html = readPage(outDir, page);
      if (html === null) continue;
      actions.set(page, cost);
      for (const [link, price] of extractLinks(html)) {
        (queue[cost + price] ??= new Set()).add(link);
      }
    }
  }
  return actions;
}

function readSitemap(outDir: string): string[] {
  const xml = fs.readFileSync(path.join(outDir, "sitemap.xml"), "utf-8");
  return [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)]
    .map((match) => normalize(match[1]))
    .filter((page) => page !== null);
}

export function run(outDir = path.join(process.cwd(), "out")): boolean {
  const actions = computeActions(outDir);
  const sitemap = readSitemap(outDir);
  if (!actions.has("/") || sitemap.length === 0) {
    console.error("Page d'accueil ou sitemap vide : accès non vérifiable.");
    return false;
  }

  const pages = [...new Set([...sitemap, ...actions.keys()])].sort();
  const tooFar = pages.filter((page) => (actions.get(page) ?? Infinity) > MAX_ACTIONS);
  const describe = (page: string) => {
    const count = actions.get(page);
    return `  - ${page} : ${count === undefined ? "inaccessible" : `${count} actions`}`;
  };

  console.log(`${pages.length} pages vérifiées, maximum : ${Math.max(...actions.values())} actions.`);
  if (tooFar.length > 0) {
    console.error(
      `::error::${tooFar.length} pages inaccessibles ou à plus de ${MAX_ACTIONS} actions de l'accueil\n${tooFar.map(describe).join("\n")}`,
    );
  }
  return tooFar.length === 0;
}
