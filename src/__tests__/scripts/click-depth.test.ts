import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { computeActions, extractLinks, normalize, run } from "../../../.github/workflows/scripts/lib/click-depth";

const SITE_URL = "https://www.itefficience.com";

describe("click-depth", () => {
  let outDir: string;
  let log: jest.SpyInstance;
  let error: jest.SpyInstance;

  function writePage(page: string, links: string[] = [], headerLinks: string[] = []): void {
    const file = path.join(outDir, `${page}.html`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const render = (hrefs: string[]) => hrefs.map((href) => `<a class="x" href="${href}">lien</a>`).join("");
    fs.writeFileSync(file, `<header class="sticky">${render(headerLinks)}</header>${render(links)}`);
  }

  function writeSitemap(pages: string[]): void {
    const urls = pages.map((page) => `<url><loc>${SITE_URL}${page}</loc></url>`).join("");
    fs.writeFileSync(path.join(outDir, "sitemap.xml"), `<urlset>${urls}</urlset>`);
  }

  function writeChain(length: number): string[] {
    writePage("index", ["/p1"]);
    const pages = Array.from({ length }, (_, i) => `/p${i + 1}`);
    pages.forEach((page, i) => writePage(page, i + 1 < length ? [`/p${i + 2}`] : ["/"]));
    writeSitemap(["", ...pages]);
    return pages;
  }

  beforeEach(() => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), "click-depth-"));
    log = jest.spyOn(console, "log").mockImplementation(() => {});
    error = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    fs.rmSync(outDir, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it.each([
    ["/", "/"],
    [SITE_URL, "/"],
    [`${SITE_URL}/blog/`, "/blog"],
    ["/blog?page=2#haut", "/blog"],
    ["#haut", null],
    ["//cdn.example.com/a", null],
    [`${SITE_URL}.example.com/a`, null],
    ["https://symfony.com/doc", null],
    ["mailto:contact@example.com", null],
  ])("normalizes %s", (url, expected) => {
    expect(normalize(url)).toBe(expected);
  });

  it("counts one action in the sticky header and two elsewhere", () => {
    const html =
      '<header class="sticky top-0"><a href="/a">A</a></header><header class="x"><a href="/b">B</a></header>' +
      '<link href="/style.css"><a href="/a#b">A</a><a href="https://php.net">P</a>';
    expect(Object.fromEntries(extractLinks(html))).toEqual({ "/a": 1, "/b": 2 });
  });

  it("counts a scroll for every link without a sticky header", () => {
    expect(Object.fromEntries(extractLinks('<a href="/a">A</a>'))).toEqual({ "/a": 2 });
  });

  it("keeps the cheapest path and ignores links without a page", () => {
    writePage("index", ["/b", "/c", "/feed.xml"], ["/a"]);
    writePage("a", ["/d"], ["/b"]);
    writePage("b");
    writePage("c", ["/d"]);
    writePage("d");
    expect(Object.fromEntries(computeActions(outDir))).toEqual({ "/": 0, "/a": 1, "/b": 2, "/c": 2, "/d": 3 });
  });

  it("accepts pages within the limit", () => {
    writeChain(1);
    expect(run(outDir)).toBe(true);
    expect(log).toHaveBeenCalledWith("2 pages vérifiées, maximum : 2 actions.");
    expect(error).not.toHaveBeenCalled();
  });

  it("fails beyond the limit", () => {
    writeChain(2);
    expect(run(outDir)).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("/p2 : 4 actions"));
  });

  it("fails when a sitemap page is unreachable", () => {
    writePage("index");
    writePage("orphan");
    writeSitemap(["", "/orphan"]);
    expect(run(outDir)).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("/orphan : inaccessible"));
  });

  it("fails when the export is empty", () => {
    writeSitemap([]);
    expect(run(outDir)).toBe(false);
  });

  it("checks the out directory by default", () => {
    writeChain(1);
    fs.mkdirSync(path.join(outDir, "out"));
    for (const file of ["index.html", "p1.html", "sitemap.xml"]) {
      fs.renameSync(path.join(outDir, file), path.join(outDir, "out", file));
    }
    jest.spyOn(process, "cwd").mockReturnValue(outDir);
    expect(run()).toBe(true);
  });
});
