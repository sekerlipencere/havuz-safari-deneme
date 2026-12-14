// Playwright WebKit, iPhone boyutu: yükle, ağı kes, sayfayı yenile, kaldığı yerden sürdür.
import { webkit, devices } from "playwright";
import { mkdirSync } from "node:fs";

const [, , dosya] = process.argv;
mkdirSync("cikti", { recursive: true });
const uyu = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await webkit.launch();
const c = await b.newContext({ ...devices["iPhone 15"], locale: "tr-TR" });
const p = await c.newPage();
p.on("console", (m) => console.log("  konsol:", m.type(), m.text().slice(0, 300)));
p.on("pageerror", (e) => console.log("  JS HATASI:", e.message));
p.on("dialog", (d) => d.accept());
let hata = 0;
const durum = () => p.evaluate(() => [document.title, ...[...document.querySelectorAll(".durum")].map((x) => x.textContent), document.documentElement.scrollWidth + "/" + innerWidth].join(" | "));

async function ac() {
  await p.goto("http://localhost:8788/yerel-davet");
  await uyu(1500);
}
async function sec() {
  await p.locator("#tahta").tap();
  await uyu(500);
  if (await p.evaluate(() => document.getElementById("havlu").open)) {
    await p.screenshot({ path: "cikti/webkit-havlu.png" });
    const [s] = await Promise.all([p.waitForEvent("filechooser"), p.locator("#havlu-tamam").tap()]);
    return s.setFiles(dosya);
  }
  const [s] = await Promise.all([p.waitForEvent("filechooser"), p.locator("#tahta").tap()]);
  await s.setFiles(dosya);
}
async function bitsin(sn) {
  for (let i = 0; i < sn * 2; i++) {
    if ((await p.title()) === "Geldi!") return true;
    await uyu(500);
  }
  hata++;
  console.log("  SÜRE DOLDU", await durum());
  return false;
}

await ac();
console.log("özellikler:", await p.evaluate(() => JSON.stringify({
  ua: navigator.userAgent, guvenli: isSecureContext, webgl: !document.documentElement.classList.contains("susuz"), wakeLock: !!navigator.wakeLock, zemin: document.getElementById("zemin").textContent,
})));
await p.screenshot({ path: "cikti/webkit-bos.png" });

console.log("1) kesintisiz");
let t = Date.now();
await sec();
await uyu(700);
await p.screenshot({ path: "cikti/webkit-gidiyor.png" });
console.log("  sonuç:", await bitsin(240), await durum(), Math.round((Date.now() - t) / 1000) + " sn");
await p.screenshot({ path: "cikti/webkit-geldi.png" });

console.log("2) ağ kesilir, sayfa yenilenir, aynı dosya yeniden seçilir");
await ac();
// yerelde çok hızlı bitmesin
await p.route("**/api/parca*", async (r) => { await uyu(700); await r.continue(); });
await sec();
await uyu(5000);
await c.setOffline(true);
await uyu(3000);
console.log("  ağ yok:", await durum());
await c.setOffline(false);
await uyu(4000);
console.log("  ağ geldi:", await durum());
await ac();
console.log("  yenilendi:", await durum());
await sec();
console.log("  sonuç:", await bitsin(300), await durum());
await b.close();
process.exit(hata ? 1 : 0);
