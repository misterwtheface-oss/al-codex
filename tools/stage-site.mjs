// Copies the files the live site serves into one folder for Cloudflare Pages (deploy-site workflow).
// Docs, tools and tests stay out. Fails if index.html names a local file that is not staged.
// Usage: node tools/stage-site.mjs <outDir>
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) { console.error("usage: node tools/stage-site.mjs <outDir>"); process.exit(2); }

const FILES = ["index.html", "sw.js", "manifest.webmanifest", "precache-list.json"];
const DIRS = ["app", "data", "assets"];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of FILES) cpSync(f, join(out, f));
for (const d of DIRS) cpSync(d, join(out, d), { recursive: true });
writeFileSync(join(out, "_headers"), ["/", "/index.html", "/sw.js", "/precache-list.json", "/manifest.webmanifest"].flatMap((p) => [p, "  Cache-Control: no-cache"]).join("\n") + "\n");

const strip = (u) => u.split(/[?#]/)[0];
const refs = new Set();
for (const m of readFileSync("index.html", "utf8").matchAll(/(?:src|href)="([^"]+)"/g)) {
  if (!/^(https?:|data:|#|mailto:)/.test(m[1])) refs.add(strip(m[1]));
}
const missing = [...refs].filter((r) => r && !existsSync(join(out, r)));
if (missing.length) {
  console.error(`stage-site: ${missing.length} referenced file(s) not staged:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
console.log(`stage-site: ${FILES.length} file + ${DIRS.join(", ")} -> ${out} (${refs.size} references checked)`);
