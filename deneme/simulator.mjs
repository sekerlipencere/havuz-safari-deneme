// iOS Simülatörü, gerçek Mobile Safari: videoyu Fotoğraf Arşivi'nden ve Dosyalar'dan seçip yükler.
import { remote } from "webdriverio";
import { mkdirSync, writeFileSync } from "node:fs";

const { UDID, YOL = "foto" } = process.env;
mkdirSync("cikti", { recursive: true });
const uyu = (ms) => new Promise((r) => setTimeout(r, ms));
const d = await remote({
  hostname: "127.0.0.1", port: 4723, logLevel: "warn", connectionRetryTimeout: 900000, connectionRetryCount: 0,
  capabilities: {
    platformName: "iOS", browserName: "Safari", "appium:automationName": "XCUITest", "appium:udid": UDID,
    "appium:noReset": true, "appium:wdaLaunchTimeout": 600000, "appium:wdaConnectionTimeout": 600000,
    "appium:newCommandTimeout": 600, "appium:safariInitialUrl": "http://localhost:8788/yerel-davet",
  },
});
let no = 0;
const iz = async (ad) => {
  const on = `cikti/sim-${YOL}-${String(++no).padStart(2, "0")}-${ad}`;
  await d.saveScreenshot(on + ".png").catch((e) => console.log("görüntü yok", e.message));
};
const agac = async (ad) => {
  await d.switchContext("NATIVE_APP");
  writeFileSync(`cikti/sim-${YOL}-${ad}.xml`, await d.getPageSource());
};
// Adı verilenlerden ekranda ilk görünene dokunur.
async function dokun(adlar, sn = 25) {
  await d.switchContext("NATIVE_APP");
  const kosul = adlar.map((a) => `label == "${a}" OR name == "${a}"`).join(" OR ");
  for (let i = 0; i < sn; i++) {
    for (const e of await d.$$(`-ios predicate string:(${kosul}) AND visible == 1`)) {
      console.log("  dokunuldu:", await e.getAttribute("type"), await e.getAttribute("label"));
      await e.click();
      return true;
    }
    await uyu(1000);
  }
  await iz("bulunamadi");
  await agac("bulunamadi");
  throw new Error("ekranda yok: " + adlar.join(" / "));
}
async function web() {
  const l = await d.getContexts();
  const w = l.map((x) => x.id ?? x).filter((x) => String(x).startsWith("WEBVIEW"));
  await d.switchContext(w[w.length - 1]);
}
const durum = async () => { await web(); return d.execute(() => [document.title, ...[...document.querySelectorAll(".ad,.durum")].map((x) => x.textContent), document.documentElement.scrollWidth + "/" + innerWidth].join(" | ")); };

let kod = 1;
try {
  await web();
  await d.url("http://localhost:8788/yerel-davet");
  await uyu(4000);
  console.log("özellikler:", await d.execute(() => JSON.stringify({ ua: navigator.userAgent, guvenli: isSecureContext, webgl: !document.documentElement.classList.contains("susuz"), wakeLock: !!navigator.wakeLock })));
  await iz("acilis");
  await dokun(["Video seç"]);
  await uyu(1500);
  await iz("havlu");
  await dokun(["Tamam, seçelim"]);
  await uyu(2500);
  await iz("menu");
  await agac("menu");
  if (YOL === "foto") {
    await dokun(["Photo Library", "Fotoğraf Arşivi"]);
    await uyu(6000);
    await iz("foto-secici");
    await agac("foto-secici");
    await d.switchContext("NATIVE_APP");
    const kareler = await d.$$('-ios predicate string:(type == "XCUIElementTypeImage" OR type == "XCUIElementTypeCell") AND label CONTAINS[c] "video"');
    console.log("  seçicideki video sayısı:", kareler.length);
    if (kareler.length) await kareler[kareler.length - 1].click();
    await uyu(1500);
    await iz("secildi");
    await dokun(["Add", "Done", "Ekle", "Bitti"]);
  } else {
    await dokun(["Choose Files", "Choose File", "Dosyaları Seç", "Dosya Seç"]);
    await uyu(6000);
    await iz("dosya-secici");
    await agac("dosya-secici");
    await d.switchContext("NATIVE_APP");
    for (const ad of ["Browse", "On My iPhone"]) {
      const l = await d.$$(`-ios predicate string:label == "${ad}" AND visible == 1`);
      if (l.length) { await l[l.length - 1].click(); await uyu(2500); await iz(ad.replace(/ /g, "-")); }
    }
    await agac("dosya-klasor");
    const f = await d.$$('-ios predicate string:(label BEGINSWITH "deneme" OR name BEGINSWITH "deneme") AND visible == 1');
    console.log("  seçicideki dosya sayısı:", f.length);
    if (f.length) await f[0].click();
    await uyu(1500);
    await iz("secildi");
    await dokun(["Open", "Add", "Done", "Aç"], 8).catch((e) => console.log("  ", e.message));
  }
  for (let i = 0; i < 100; i++) {
    const s = await durum();
    if (i % 3 === 0) console.log("  ", s);
    if (i === 1) await iz("gidiyor");
    if (s.startsWith("Geldi!")) { kod = 0; break; }
    if (s.includes("Yeniden seç") || s.includes("okutmadı")) { console.log("  OKUNMADI:", s); break; }
    await uyu(3000);
  }
  await iz("son");
  console.log(kod ? "BAŞARISIZ" : "TAMAM", await durum());
} catch (e) {
  console.log("DURDU:", e.message);
  await iz("durdu");
  await agac("durdu").catch(() => {});
} finally {
  await d.deleteSession().catch(() => {});
}
process.exit(kod);
