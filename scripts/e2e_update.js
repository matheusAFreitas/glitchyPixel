// Atualiza de verdade, no Windows, de uma versão antiga para o .exe novo, com
// um GitHub de mentira em 127.0.0.1:9444. Roda no CI:
//   node scripts/e2e_update.js novo.exe antiga/glitchyPixel-v0.0.1.exe 0.2.0 pasta-de-saida
const { chromium } = require("playwright-core");
const { spawn, execFileSync } = require("node:child_process");
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const [novo, antiga] = [process.argv[2], process.argv[3]].map(p => path.resolve(p));
const ver = process.argv[4], out = path.resolve(process.argv[5]);
const PORT = 9333, base = "http://127.0.0.1:9444", name = `glitchyPixel-v${ver}.exe`;
const dir = path.dirname(antiga), instalada = path.join(dir, "glitchyPixel.exe");
const exe = fs.readFileSync(novo);
const wait = ms => new Promise(r => setTimeout(r, ms));
const kill = () => { try { execFileSync("taskkill", ["/F", "/T", "/IM", "glitchyPixel*"], { stdio: "ignore" }); } catch (_) { /* nenhum aberto */ } };

http.createServer((q, r) => {
  if (q.url === "/latest") r.end(JSON.stringify({ tag_name: "v" + ver, body: "- **Novidade** de teste", html_url: base,
    assets: [{ name, browser_download_url: base + "/exe" }, { name: "SHA256SUMS.txt", browser_download_url: base + "/sums" }] }));
  else if (q.url === "/exe") { r.setHeader("Content-Length", exe.length); r.end(exe); }
  else r.end(`${crypto.createHash("sha256").update(exe).digest("hex")}  ${name}\n`);
}).listen(9444, "127.0.0.1");

async function connect() {
  for (let i = 0; ; i++) {
    await wait(1000);
    try {
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`), page = b.contexts()[0].pages()[0];
      await page.waitForSelector("#presets .chip", { timeout: 5000 });
      return { b, page };
    } catch (e) { if (i === 45) throw e; }
  }
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  kill(); await wait(2000);
  for (const f of [antiga, instalada]) execFileSync("reg", ["add", "HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments",
    "/v", path.basename(f), "/d", `--remote-debugging-port=${PORT}`, "/f"]);
  spawn(antiga, { detached: true, stdio: "ignore" }).unref();
  const { page } = await connect();
  await page.waitForFunction(v => document.getElementById("btnUpdate").textContent === "Atualizar para " + v, ver);
  await page.click("#btnUpdate");
  await page.screenshot({ path: path.join(out, "3-atualizar.png") });
  await page.click("#btnUpdGo");

  // a antiga some da pasta só depois de fechar; a nova abre no lugar
  for (let i = 0; fs.existsSync(antiga); i++) { assert(i < 60, "a versão antiga continua na pasta"); await wait(1000); }
  assert.deepEqual(fs.readdirSync(dir), ["glitchyPixel.exe"]);
  assert(fs.readFileSync(instalada).equals(exe), "o .exe instalado não é o novo");
  const nova = await connect();
  assert.equal(await nova.page.evaluate(async () => (await window.go.main.App.CheckUpdate()).current), ver);
  await nova.page.screenshot({ path: path.join(out, "4-nova.png") });
  kill();
  console.log("atualizou da 0.0.1 para a", ver);
  process.exit(0);
})().catch(e => {
  console.error(e, fs.readdirSync(dir));
  try { console.error(execFileSync("tasklist", ["/FI", "IMAGENAME eq glitchyPixel*"]).toString()); } catch (_) { /* sem lista */ }
  kill(); process.exit(1);
});
