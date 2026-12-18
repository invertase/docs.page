import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { checkAsset, sanitizeSvg, svgHasActiveContent } from "./asset-safety";
import { createSafeWriter } from "./build-static";
import { findConfigFile, isReservedDocPath, loadExportConfig } from "./bundle";
import { assertSafeOutDir, EXPORT_MARKER, prepareOutDir } from "./run";
import { extractTar, resolveExportSource } from "./source";

let tmp: string;

beforeEach(() => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "export-safety-")),
  );
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

type TarEntry = {
  name: string;
  type: "0" | "1" | "2" | "5";
  data?: string;
  linkname?: string;
};

/** Build a ustar archive by hand so hostile entries can be included. */
function makeTar(entries: TarEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const data = Buffer.from(entry.data ?? "");
    const header = Buffer.alloc(512);
    header.write(entry.name, 0, 100);
    header.write("0000644\0", 100);
    header.write("0000000\0", 108);
    header.write("0000000\0", 116);
    header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
    header.write("00000000000\0", 136);
    header.write("        ", 148);
    header.write(entry.type, 156);
    header.write(entry.linkname ?? "", 157, 100);
    header.write("ustar\0", 257);
    header.write("00", 263);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

describe("extractTar", () => {
  test("extracts regular files and drops hostile entries", async () => {
    const dest = path.join(tmp, "dest");
    fs.mkdirSync(dest);
    const archive = makeTar([
      { name: "docs/index.mdx", type: "0", data: "# ok" },
      { name: "../escape.txt", type: "0", data: "x" },
      { name: "docs/../../escape2.txt", type: "0", data: "x" },
      { name: "/abs.txt", type: "0", data: "x" },
      { name: "docs/link", type: "2", linkname: "/etc" },
      { name: "docs/hard", type: "1", linkname: "/etc/passwd" },
      { name: "docs/link/passwd", type: "0", data: "x" },
    ]);

    await extractTar(Readable.from(archive), dest);

    expect(fs.readFileSync(path.join(dest, "docs/index.mdx"), "utf8")).toBe(
      "# ok",
    );
    expect(fs.existsSync(path.join(tmp, "escape.txt"))).toBe(false);
    expect(fs.existsSync(path.join(tmp, "escape2.txt"))).toBe(false);
    expect(fs.existsSync(path.join(dest, "abs.txt"))).toBe(false);
    expect(fs.existsSync("/abs.txt")).toBe(false);
    expect(fs.existsSync(path.join(dest, "docs/hard"))).toBe(false);
    const link = path.join(dest, "docs/link");
    if (fs.existsSync(link)) {
      expect(fs.lstatSync(link).isSymbolicLink()).toBe(false);
    }
  });
});

describe("createSafeWriter", () => {
  test("refuses paths outside the root", () => {
    const write = createSafeWriter(tmp);
    write("a/b.txt", "ok");
    expect(fs.readFileSync(path.join(tmp, "a/b.txt"), "utf8")).toBe("ok");
    expect(() => write("../x.txt", "no")).toThrow();
    expect(() => write("a/../../x.txt", "no")).toThrow();
    expect(() => write("/etc/x", "no")).toThrow();
  });
});

describe("output directory safety", () => {
  test("refuses directories containing the cwd, home or repository", () => {
    const repo = path.join(tmp, "outer/repo");
    fs.mkdirSync(repo, { recursive: true });
    expect(() => assertSafeOutDir(repo, repo)).toThrow();
    expect(() => assertSafeOutDir(path.join(tmp, "outer"), repo)).toThrow();
    expect(() => assertSafeOutDir(os.homedir(), repo)).toThrow();
    expect(() => assertSafeOutDir("/", repo)).toThrow();
    expect(() => assertSafeOutDir(path.join(repo, "dist"), repo)).not.toThrow();
  });

  test("refuses the enclosing git repository", () => {
    const repo = path.join(tmp, "git");
    const sub = path.join(repo, "site");
    fs.mkdirSync(sub, { recursive: true });
    Bun.spawnSync(["git", "init", "-q"], { cwd: repo });
    expect(() => assertSafeOutDir(repo, sub)).toThrow();
  });

  test("only replaces directories made by a previous export", async () => {
    const cwd = path.join(tmp, "project");
    const out = path.join(cwd, "dist");
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, "keep.txt"), "mine");

    await expect(prepareOutDir(out, { force: true, cwd })).rejects.toThrow(
      /wasn't created by docs export/,
    );
    expect(fs.existsSync(path.join(out, "keep.txt"))).toBe(true);

    fs.writeFileSync(path.join(out, EXPORT_MARKER), "");
    await prepareOutDir(out, { force: true, cwd });
    expect(fs.readdirSync(out)).toEqual([]);
  });
});

describe("symlinks in the project", () => {
  test("a symlinked config file is refused", () => {
    fs.writeFileSync(path.join(tmp, "secret"), "{}");
    fs.symlinkSync(path.join(tmp, "secret"), path.join(tmp, "docs.json"));
    expect(() => loadExportConfig(tmp)).toThrow(/symbolic link/);
  });

  test("an unused docs.yaml is never read", () => {
    fs.writeFileSync(path.join(tmp, "docs.json"), "{}");
    fs.writeFileSync(path.join(tmp, "secret"), "AWS_KEY=x");
    fs.symlinkSync(path.join(tmp, "secret"), path.join(tmp, "docs.yaml"));
    expect(findConfigFile(tmp)).toBe("docs.json");
    expect(loadExportConfig(tmp).hasConfigFile).toBe(true);
  });

  test("a symlinked docs directory is refused", async () => {
    const project = path.join(tmp, "project");
    const elsewhere = path.join(tmp, "elsewhere");
    fs.mkdirSync(project);
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(path.join(elsewhere, "index.mdx"), "# hi");
    fs.symlinkSync(elsewhere, path.join(project, "docs"));
    await expect(resolveExportSource({ cwd: project })).rejects.toThrow(
      /symbolic link/,
    );
  });
});

describe("reserved paths", () => {
  test("generated files and server routes", () => {
    for (const docPath of [
      "_assets",
      "_assets/x",
      "search.json",
      "llms.txt",
      "sitemap.xml",
      "404.html",
      "_redirects",
    ]) {
      expect(isReservedDocPath(docPath, "static")).toBe(true);
    }
    expect(isReservedDocPath("mcp", "static")).toBe(false);
    expect(isReservedDocPath("mcp", "server")).toBe(true);
    expect(isReservedDocPath("api/agent", "server")).toBe(true);
    expect(isReservedDocPath("guide", "server")).toBe(false);
  });
});

describe("asset safety", () => {
  const illustrator = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [
  <!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/">
  <!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">
]>
<svg version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:x="&ns_extend;" xmlns:i="&ns_ai;" xmlns:xlink="http://www.w3.org/1999/xlink">
  <style>.a{fill:#e69135}</style>
  <g i:extraneous="self"><rect class="a" width="10" height="10"/></g>
</svg>`;

  test("plain SVGs are published", () => {
    for (const svg of [
      '<svg xmlns="http://www.w3.org/2000/svg"><title>x</title><path d="M0 0"/><a href="https://example.com"><text>t</text></a></svg>',
      illustrator,
      '<svg xmlns="http://www.w3.org/2000/svg"><text> onboarding = done</text></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="https://x"><text>javascript: the good parts</text></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="data:image/png;base64,AAAA"/></svg>',
    ]) {
      expect(svgHasActiveContent(svg)).toBe(false);
    }
  });

  test("SVGs with active content are not", () => {
    for (const svg of [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:é="http://www.w3.org/2000/svg"><é:script>alert(1)</é:script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:h="http://www.w3.org/1999/xhtml"><h:script>alert(1)</h:script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)">x</a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="jav&#x61;script:alert(1)">x</a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href=" java	script:alert(1)">x</a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a><set attributeName="href" to="https://x"/></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml;base64,AAAA"/></svg>',
      '<?xml-stylesheet type="text/xsl" href="x.xsl"?><svg xmlns="http://www.w3.org/2000/svg"/>',
      '<!DOCTYPE svg [<!ENTITY x "<script>alert(1)</script>">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>',
      '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><unclosed></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><u:x xmlns:u="undefined-prefix-test"/><q:script/></svg>',
      '<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>',
    ]) {
      expect(svgHasActiveContent(svg)).toBe(true);
    }
  });

  test("published SVGs are rebuilt from what was checked", () => {
    // Attribute defaults from the DTD aren't seen by the parser, so the DTD
    // must not reach the browser.
    const attlist =
      '<!DOCTYPE svg [ <!ATTLIST circle fill CDATA "red"> <!ENTITY w "10"> ]><svg xmlns="http://www.w3.org/2000/svg"><!-- c --><circle r="&w;"/><text>a &amp; b<![CDATA[<x>]]></text><g></g></svg>';
    expect(sanitizeSvg(attlist)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/><text>a &amp; b&lt;x&gt;</text><g></g></svg>\n',
    );
    expect(sanitizeSvg(illustrator)).not.toContain("DOCTYPE");
    expect(
      sanitizeSvg(
        '<!DOCTYPE svg [ <!ATTLIST svg onload CDATA "alert(1)"> ]><svg xmlns="http://www.w3.org/2000/svg"/>',
      ),
    ).not.toContain("onload");
    expect(sanitizeSvg(illustrator)).toContain(
      'xmlns:x="http://ns.adobe.com/Extensibility/1.0/"',
    );
  });

  test("SVGs that aren't plain UTF-8 are not published", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><!-- -\x1b(B-> <script>alert(1)</script> --></svg>';
    expect(sanitizeSvg(svg)).toBeNull();
    expect(
      sanitizeSvg(
        '<?xml version="1.0" encoding="ISO-2022-JP"?><svg xmlns="http://www.w3.org/2000/svg"/>',
      ),
    ).toBeNull();
    expect(sanitizeSvg("\uFFFD\uFFFD<svg/>")).toBeNull();
    expect(
      sanitizeSvg(
        '\uFEFF<?xml version="1.0" encoding="utf-8"?><svg xmlns="http://www.w3.org/2000/svg"/>',
      ),
    ).not.toBeNull();
  });

  test("only inert file types are published", () => {
    for (const file of [
      "a.html",
      "a.htm",
      "a.xhtml",
      "a.xml",
      "a.xsd",
      "a.rng",
      "a.xsl",
      "a.svgz",
      "a.js",
      "a.mjs",
      "a.wasm",
      "noext",
      "a.php",
    ]) {
      expect(checkAsset(file, () => "").ok).toBe(false);
    }
    for (const file of [
      "a.png",
      "a.PNG",
      "a.woff2",
      "a.mp4",
      "a.pdf",
      "a.json",
      "a.zip",
    ]) {
      expect(checkAsset(file, () => "").ok).toBe(true);
    }
  });
});
