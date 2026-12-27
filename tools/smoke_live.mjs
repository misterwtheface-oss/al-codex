// Live check of the own-domain site (D-067), headless Chrome over the DevTools protocol (no npm deps).
//   node tools/smoke_live.mjs            offline: open the site, wait for the service worker to precache every asset,
//                                        cut the network, reload, and confirm the app and its pictures still load
//   node tools/smoke_live.mjs --forward  old address: seed a profile on misterwtheface-oss.github.io/al-codex, open
//                                        #/ledger there, confirm it lands on the new address with route + profile
// --resolve <ip> maps the new host to an IP (a fresh subdomain the local DNS still caches as missing).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const NEW = "https://lapidary.misterwtheface.com/";
const OLD = "https://misterwtheface-oss.github.io/al-codex/";
const KEY = "al-codex-v1";
const args = process.argv.slice(2);
const forward = args.includes("--forward");
const ip = args.includes("--resolve") ? args[args.indexOf("--resolve") + 1] : "";
const DBG = 9334;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "alc-live-"));
const flags = ["--headless=new", `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu"];
if (ip) flags.push(`--host-resolver-rules=MAP ${new URL(NEW).host} ${ip}`);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [...flags, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws, id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const go = async (url, wait = 4000) => { await send("Page.navigate", { url }); await sleep(wait); };
const until = async (expr, ms) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(500)) if (await evalJs(expr)) return true; return false; };

let ok = false;
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${DBG}/json`)).json()).find((t) => t.type === "page"); } catch { await sleep(200); }
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");

  if (forward) {
    await go(OLD + "#/minerals");
    await evalJs(`localStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify({ top: 4, diff: "Tight", smoke: 1 }))`);
    await go(OLD + "#/ledger", 8000);
    const r = await evalJs(`JSON.stringify({ href: location.href, saved: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || "{}"), tab: document.querySelector("#tabs a.on")?.textContent })`);
    const o = JSON.parse(r || "{}");
    console.log(r);
    ok = o.href === NEW + "#/ledger" && o.saved.smoke === 1 && o.saved.top === 4 && o.tab === "Ledger";
  } else {
    await go(NEW + "#/minerals", 6000);
    const cached = await until(`(async () => { const c = await caches.open("alc-assets"); const m = await c.match("__list_version__"); const l = await (await fetch("precache-list.json")).json(); return !!m && (await m.text()) === l.v; })()`, 90000);
    console.log("precache complete:", cached);
    await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await go(NEW + "#/buy", 5000);
    const r = await evalJs(`JSON.stringify({ title: document.title, tab: document.querySelector("#tabs a.on")?.textContent, imgs: document.images.length, broken: [...document.images].filter((i) => i.complete && !i.naturalWidth).length })`);
    console.log("offline:", r);
    const o = JSON.parse(r || "{}");
    ok = cached && o.title === "Lapidary Codex" && o.tab === "Buying" && o.imgs > 0 && o.broken === 0;
  }
} catch (e) {
  console.error(e);
} finally {
  chrome.kill();
  console.log(ok ? "smoke_live: ok" : "smoke_live: FAILED");
  process.exit(ok ? 0 : 1);
}
