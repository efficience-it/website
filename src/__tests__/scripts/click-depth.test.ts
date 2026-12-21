import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { computeDepths, extractLinks, normalize, run } from "../../../.github/workflows/scripts/lib/click-depth";

const SITE_URL = "https://www.itefficience.com";

describe("click-depth", () => {
  let outDir: string;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  function writePage(page: string, links: string[] = []): void {
    const file = path.join(outDir, `${page}.html`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, links.map((link) => `<a class="x" href="${link}">lien</a>`).join(""));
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
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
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

  it("extracts unique internal links from anchors only", () => {
    const html = '<link href="/style.css"><a href="/a">A</a><a class="b" href="/a#b">A</a><a href="https://php.net">P</a>';
    expect(extractLinks(html)).toEqual(["/a"]);
  });

  it("keeps the shortest path and ignores links without a page", () => {
    writePage("index", ["/a", "/b", "/feed.xml"]);
    writePage("a", ["/b", "/c"]);
    writePage("b");
    writePage("c");
    expect(Object.fromEntries(computeDepths(outDir))).toEqual({ "/": 0, "/a": 1, "/b": 1, "/c": 2 });
  });

  it("accepts pages within the target", () => {
    writeChain(3);
    expect(run(outDir)).toBe(true);
    expect(log).toHaveBeenCalledWith("4 pages vérifiées, profondeur maximale : 3 clics.");
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns between the target and the limit", () => {
    writeChain(5);
    expect(run(outDir)).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("/p5 : 5 clics"));
    expect(error).not.toHaveBeenCalled();
  });

  it("fails beyond the limit", () => {
    writeChain(6);
    expect(run(outDir)).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("/p6 : 6 clics"));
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
