// Local check of one screen with a seeded profile, headless Chrome over the DevTools protocol (no npm deps).
//   node tools/seed_view.mjs <profile.json> [--route #/ledger] [--sel '[data-fold="!led:floor"]'] [--shot out.png]
// Serves this folder on 127.0.0.1:8766, writes the profile (the saved `al-codex-v1` object, e.g. {"led": {...}})
// into localStorage, reloads on the route (a hash change alone keeps the old state), opens <details> under --sel,
// prints its text and saves a phone-width screenshot. Exit 1 when the selector is missing.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const file = args[0];
if (!file || file.startsWith("--")) { console.log("usage: node tools/seed_view.mjs <profile.json> [--route #/ledger] [--sel css] [--shot out.png]"); process.exit(2); }
if (/^#[A-Z]:\//.test(opt("--route", ""))) { console.log("route mangled by Git Bash path conversion: run with MSYS_NO_PATHCONV=1"); process.exit(2); }
const seed = fs.readFileSync(file, "utf8"), route = opt("--route", "#/ledger"), sel = opt("--sel", ""), shot = opt("--shot", "");
const PORT = 8766, DBG = 9336, BASE = `http://127.0.0.1:${PORT}/`;
const server = spawn("python", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: APP, stdio: "ignore" });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "alc-seed-"));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--disable-gpu", "--window-size=420,900", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, code = 1;
const pending = new Map();
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true })).result?.result?.value;
try {
  await sleep(2500);
  const tabs = await (await fetch(`http://127.0.0.1:${DBG}/json`)).json();
  ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: BASE }); await sleep(2500);
  await ev(`localStorage.setItem("al-codex-v1", ${JSON.stringify(seed)}); 1`);
  // fresh load straight onto the route: a reload after the app rewrites a card route (#/e/x -> #/jewellery) would lose the card
  await send("Page.navigate", { url: "about:blank" }); await sleep(300);
  await send("Page.navigate", { url: BASE + route }); await sleep(4000);
  if (opt("--eval", "")) console.log(await ev(opt("--eval", "")));
  if (sel) {
    const txt = await ev(`(() => { const f = document.querySelector(${JSON.stringify(sel)}); if (!f) return null; if (f.tagName === "DETAILS") f.open = true; f.scrollIntoView(); window.scrollBy(0, -70); return f.innerText; })()`);
    console.log(txt == null ? `missing: ${sel}` : txt);
    code = txt == null ? 1 : 0;
  } else code = 0;
  if (shot) { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(shot, Buffer.from(r.result.data, "base64")); console.log("screenshot " + shot); }
} catch (e) { console.log("error", e); code = 1; } finally { try { ws && ws.close(); } catch (e) { /* closed */ } chrome.kill(); server.kill(); process.exit(code); }
