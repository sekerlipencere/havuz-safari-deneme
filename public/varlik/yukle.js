import { havuz, sicrat } from "./su.js";

const $ = (id) => document.getElementById(id);
const DAVET = location.pathname.slice(1);
const AYNI_ANDA = 3;
const DURGUN_MS = 45000; // bu süre tek bayt ilerlemeyen parça baştan denenir
const KAYIT_OMRU = 6.5 * 864e5;
const GB = 1024 ** 3;
const azHareket = matchMedia("(prefers-reduced-motion: reduce)");

const su = havuz($("su"), $("zemin"));
const duyur = (m) => { $("duyuru").textContent = m; };

/* ---------- küçük yardımcılar ---------- */
const sayi = (n, k) => n.toLocaleString("tr", { minimumFractionDigits: k, maximumFractionDigits: k });
const boyutYaz = (b) => (b >= GB ? sayi(b / GB, 1) + " GB" : sayi(b && Math.max(b / 1048576, 0.1), b > 0 && b < 10485760 ? 1 : 0) + " MB");
const sureYaz = (s) =>
  s < 60 ? "1 dakikadan az kaldı" : s < 3600 ? `${Math.round(s / 60)} dk kaldı` : `${Math.floor(s / 3600)} sa ${Math.round((s % 3600) / 60)} dk kaldı`;

const depo = {
  al(fp) { try { return JSON.parse(localStorage.getItem("havuz:" + fp)); } catch { return null; } },
  yaz(fp, v) { try { localStorage.setItem("havuz:" + fp, JSON.stringify(v)); } catch { /* depo kapalı olabilir */ } },
  sil(fp) { try { localStorage.removeItem("havuz:" + fp); } catch { /* depo kapalı olabilir */ } },
  hepsi() {
    try {
      return Object.keys(localStorage).filter((k) => k.startsWith("havuz:")).map((k) => ({ ...depo.al(k.slice(6)), fp: k.slice(6) }));
    } catch { return []; }
  },
};

// Telefonda ne olduğunu uzaktan görebilmek için: hata adı, boyut, tarayıcı. Dosya adı gitmez.
let kayitSayisi = 0;
const kayit = (olay, ek = {}) => {
  if (++kayitSayisi > 20) return;
  try {
    fetch("/api/kayit", {
      method: "POST", keepalive: true,
      headers: { "x-davet": DAVET, "content-type": "application/json" },
      body: JSON.stringify({ olay, ...ek, tarayici: navigator.userAgent }),
    }).catch(() => {});
  } catch { /* tanı kaydı yüklemeyi bozmasın */ }
};

class Okunmaz extends Error {} // telefon dosyayı okutmuyor

// Android'de seçilen dosya bir "content://" bağlantısıdır. Fotoğraf seçici (Photo Picker) bu
// dosyanın tarihini her soruşta "şimdi" diye verebiliyor; Chrome da dosya değişti sanıp sonraki
// okumaları NotReadableError ile kesiyor. İki önlem var:
//  1. `accept` listesine video olmayan uydurma bir tür eklenir; Chrome o zaman Photo Picker yerine
//     yalnızca videoları gösteren "Dosyalar" penceresini açar (SelectFileDialog.java).
//  2. Yine de okumak sorunluysa diye dosya seçildiği an TEK akış olarak açılır ve baştan sona
//     oradan okunur. Denetim yalnızca açılışta yapıldığı için sonrası kesilmez.
const ANDROID = /Android/i.test(navigator.userAgent);
const IPHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// Safari akışı bekletemiyor, dosyanın tamamını belleğe dolduruyor; orada yalnızca küçük dosyada son çare.
const AKIS_SINIRI = 250 * 1048576;
const OKUNMADI = ANDROID ? "Telefon dosyayı okutmadı. Dosyalar’dan seçince geçiyor." : "Telefon dosyaya erişimi kapattı. Yeniden seç, kaldığı yerden sürer.";

class Akis {
  constructor(f) {
    this.okur = f.stream().getReader();
    this.konum = 0; // akıştan çıkarılmış bayt
    this.artik = []; // okunmuş ama henüz istenmemiş parçalar
    this.sira = Promise.resolve();
    this.ilk = this.al(0, Math.min(262144, f.size), true); // açılış hemen gerçekleşsin
    this.ilk.catch(() => {});
  }
  // [a, b) aralığını verir. İstekler artan sırada gelmeli; `bak` ise baytlar akışta kalır.
  al(a, b, bak = false) {
    const is = this.sira.then(() => this.#al(a, b, bak));
    this.sira = is.catch(() => {});
    return is;
  }
  async #al(a, b, bak) {
    if (a < this.konum) throw new Error("akış geçmişte kaldı");
    const parcalar = [];
    while (this.konum < b) {
      let p = this.artik.shift();
      if (!p) {
        const { done, value } = await this.okur.read();
        if (done) throw new Error("akış erken bitti");
        p = value;
      }
      const basla = Math.max(0, a - this.konum), bitir = Math.min(p.byteLength, b - this.konum);
      if (bitir > basla) parcalar.push(p.subarray(basla, bitir));
      if (bitir < p.byteLength) this.artik.unshift(p.subarray(bitir));
      this.konum += bitir;
    }
    const v = new Uint8Array(b - a);
    let o = 0;
    for (const p of parcalar) { v.set(p, o); o += p.byteLength; }
    if (bak) { this.artik.unshift(v); this.konum = a; }
    return v.buffer;
  }
  birak() { this.okur.cancel().catch(() => {}); }
}

// iPhone'da (iOS 26.x raporları) dosyanın ikinci ve sonraki dilimleri bazen hata bile vermeden asılı
// kalıyor. Her okumanın süresi var; biri tutmazsa öbür yol denenir, tutan yol hatırlanır.
const YOLLAR = {
  dilim: (d) => d.arrayBuffer(),
  okuyucu: (d) => new Promise((tamam, ret) => {
    const r = new FileReader();
    r.onload = () => tamam(r.result);
    r.onerror = () => ret(r.error);
    r.readAsArrayBuffer(d);
  }),
};
let iyiYol = "dilim";
const sureli = (soz, ms) => {
  let z;
  return Promise.race([soz, new Promise((_, ret) => { z = setTimeout(() => ret(new Error("asılı kaldı")), ms); })]).finally(() => clearTimeout(z));
};
async function oku(f, a, b) {
  const hatalar = [];
  for (let tur = 0; tur < 2; tur++) {
    for (const yol of [iyiYol, ...Object.keys(YOLLAR).filter((y) => y !== iyiYol)]) {
      try {
        const v = await sureli(YOLLAR[yol](f.slice(a, b)), b - a > 1048576 ? 6000 : 3000);
        if (v.byteLength !== b - a) throw new Error(`eksik ${v.byteLength}/${b - a}`);
        if (iyiYol !== yol) kayit("okuma yolu değişti", { yol, a, boyut: f.size, hatalar });
        iyiYol = yol;
        return v;
      } catch (e) {
        hatalar.push(`${yol}: ${e?.name} ${e?.message}`.slice(0, 120));
      }
    }
    await bekle(300);
  }
  throw new Okunmaz(hatalar[0]);
}


// Aynı dosyayı yeniden seçince tanımak için: boyut + örnek özeti.
// iPhone her seçimde yeni ad ve tarih verebildiği için onlara güvenilmez.
async function parmakIzi(f, akis) {
  const n = 262144;
  const v = akis
    ? await akis.ilk // sonu akıştan okunamaz; boyut + ilk 256 KB yeter
    : await new Blob([await oku(f, 0, Math.min(n, f.size)), await oku(f, Math.max(0, f.size - n), f.size)]).arrayBuffer();
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", v));
  return f.size + "-" + [...h.slice(0, 10)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// MP4/MOV başlığından çözünürlük ve codec: kasada "orijinali mi geldi" görülsün diye.
const CODEC = {
  hvc1: "HEVC", hev1: "HEVC", dvh1: "HEVC", dvhe: "HEVC", avc1: "H.264", avc3: "H.264", av01: "AV1", vp09: "VP9",
  apch: "ProRes", apcn: "ProRes", apcs: "ProRes", apco: "ProRes", ap4h: "ProRes",
};
async function videoBilgisi(f) {
  const dort = (d, i) => String.fromCharCode(d.getUint8(i), d.getUint8(i + 1), d.getUint8(i + 2), d.getUint8(i + 3));
  try {
    for (let o = 0, tur = 0; o + 16 <= f.size && tur < 64; tur++) {
      const b = new DataView(await oku(f, o, o + 16));
      let boy = b.getUint32(0);
      if (boy === 1) boy = Number(b.getBigUint64(8));
      if (boy === 0) boy = f.size - o;
      if (boy < 8) return "";
      if (dort(b, 4) === "moov") {
        if (boy > 16 * 1048576) return "";
        const d = new DataView(await oku(f, o, o + boy));
        for (let i = 0; i < d.byteLength - 52; i++) {
          if (d.getUint32(i) !== 0x73747364) continue; // "stsd"
          const c = CODEC[dort(d, i + 16)];
          if (c) return `${d.getUint16(i + 44)}x${d.getUint16(i + 46)} ${c}`;
        }
        return "";
      }
      o += boy;
    }
  } catch { /* bilgi olmasa da yükleme sürer */ }
  return "";
}

// Videonun bir karesini simidin ortasına koyar. Tarayıcı çözemezse simge kalır.
function kareAl(f) {
  return new Promise((bitti) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(f);
    let kapandi = false;
    const son = (c) => {
      if (kapandi) return;
      kapandi = true;
      clearTimeout(z);
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      bitti(c);
    };
    const z = setTimeout(() => son(null), 9000);
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.onerror = () => son(null);
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 0) / 3); };
    v.onseeked = () => {
      if (!v.videoWidth) return son(null);
      const c = document.createElement("canvas");
      c.width = c.height = 150;
      const k = Math.min(v.videoWidth, v.videoHeight);
      c.getContext("2d").drawImage(v, (v.videoWidth - k) / 2, (v.videoHeight - k) / 2, k, k, 0, 0, 150, 150);
      son(c);
    };
    v.src = url;
    v.load();
  });
}

/* ---------- ağ ---------- */
class Durdu extends Error {}
class Kesin extends Error {} // tekrar denemenin anlamı yok
class Bayat extends Error {} // sunucudaki yarım yükleme artık yok, baştan başla

const uyuyanlar = new Set();
const uyandir = () => { for (const f of [...uyuyanlar]) f(); };
addEventListener("online", uyandir);

function bekle(ms, sinyal) {
  return new Promise((tamam) => {
    const b = () => {
      clearTimeout(z);
      uyuyanlar.delete(b);
      sinyal?.removeEventListener("abort", b);
      tamam();
    };
    const z = setTimeout(b, ms);
    if (sinyal) uyuyanlar.add(b);
    sinyal?.addEventListener("abort", b);
  });
}

function iste(yontem, yol, { baslik = {}, govde, sinyal, ilerle } = {}) {
  return new Promise((tamam, ret) => {
    const x = new XMLHttpRequest();
    let son = performance.now();
    const kalp = setInterval(() => { if (performance.now() - son > DURGUN_MS) x.abort(); }, 3000);
    const kes = () => x.abort();
    const kapat = () => { clearInterval(kalp); sinyal?.removeEventListener("abort", kes); };
    sinyal?.addEventListener("abort", kes);
    x.open(yontem, yol);
    for (const [a, d] of Object.entries(baslik)) x.setRequestHeader(a, d);
    x.upload.onprogress = (e) => { son = performance.now(); ilerle?.(e.loaded); };
    x.onload = () => {
      kapat();
      let v = {};
      try { v = JSON.parse(x.responseText); } catch { /* araya giren bir hata sayfası */ }
      if (x.status >= 200 && x.status < 300) return tamam(v);
      if (x.status === 410) return ret(new Bayat());
      const gecici = x.status >= 500 ? x.status !== 507 : [408, 425, 429].includes(x.status);
      ret(gecici ? new Error("HTTP " + x.status) : new Kesin(v.hata || "Bu video gönderilemedi."));
    };
    x.onerror = () => { kapat(); ret(new Error("ağ")); };
    x.onabort = () => { kapat(); ret(sinyal?.aborted ? new Durdu() : new Error("durgun")); };
    x.send(govde);
  });
}

// Ağ hatasında vazgeçmez: giderek seyrekleşerek, bağlantı gelince de hemen dener.
async function israrla(is, sinyal, aksadi) {
  for (let d = 0; ; d++) {
    if (sinyal.aborted) throw new Durdu();
    try {
      return await is();
    } catch (e) {
      if (e instanceof Durdu || e instanceof Kesin || e instanceof Bayat || e instanceof Okunmaz) throw e;
      aksadi?.(e, d);
      await bekle(Math.min(20000, 800 * 2 ** d) * (0.7 + Math.random() * 0.6), sinyal);
    }
  }
}

/* ---------- kulvar ---------- */
const kulvarlar = [];
const CARPI = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15"/></svg>';
const FILM = '<svg viewBox="0 0 50 50" aria-hidden="true"><path d="M19 15.5v19a1.6 1.6 0 0 0 2.5 1.3l14-9.5a1.6 1.6 0 0 0 0-2.6l-14-9.5a1.6 1.6 0 0 0-2.5 1.3z"/></svg>';

class Kulvar {
  constructor({ ad, boyut, fp, dosya }) {
    Object.assign(this, { ad, boyut, fp, dosya, hal: dosya ? "sirada" : "bekler", tamam: 0, ucan: new Map(), aksak: false, olcum: [] });
    if (dosya) this.hal = "hazir"; // parmak izi çıkana kadar
    const li = (this.li = document.createElement("li"));
    li.className = "kulvar";
    li.innerHTML = `<div class="kunye"><div class="yazilar"><span class="ad"></span><span class="durum"></span></div><button type="button" class="birak"></button></div>
      <div class="ip" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i><i></i><div class="simit"><div class="halka">${FILM}</div></div></div>`;
    li.querySelector(".ad").textContent = ad;
    li.querySelector(".ip").setAttribute("aria-label", ad);
    this.dugme = li.querySelector(".birak");
    this.dugme.onclick = () => (this.hal === "sorun" && !this.kesin ? this.yeniden() : this.vazgec());
    this.simit = li.querySelector(".simit");
    $("kulvarlar").append(li);
    kulvarlar.push(this);
    this.tanin(fp);
  }
  tanin(fp) {
    this.fp = fp;
    const k = depo.al(fp);
    if (k) this.tamam = this.kayitliBayt(k);
    this.ciz();
  }

  parcaBoyu(i, parca) { return Math.min(parca, this.boyut - i * parca); }
  kayitliBayt(k) { return Object.keys(k.etag).reduce((t, i) => t + this.parcaBoyu(+i, k.parca), 0); }
  get gonderilen() {
    let t = this.tamam;
    for (const v of this.ucan.values()) t += v;
    return Math.min(t, this.boyut);
  }
  get oran() { return this.hal === "bitti" ? 1 : this.gonderilen / this.boyut; }

  ciz() {
    const { li, hal } = this;
    for (const h of ["bitti", "bekler", "sorun"]) li.classList.toggle(h, hal === h);
    const yuzde = Math.floor(this.oran * 100);
    li.style.setProperty("--p", this.oran.toFixed(4));
    li.querySelector(".ip").setAttribute("aria-valuenow", yuzde);
    li.querySelector(".durum").textContent = {
      hazir: "Hazırlanıyor…",
      sirada: `${boyutYaz(this.boyut)}, sırada`,
      gidiyor: this.aksak ? `Bağlantı bekleniyor (%${yuzde})` : `${boyutYaz(this.gonderilen)} / ${boyutYaz(this.boyut)}${this.kalan()}`,
      bitiyor: "Son parçalar birleşiyor…",
      bekler: `%${yuzde} gitmişti. Aynı videoyu yeniden seç, oradan sürsün.`,
      bitti: `${boyutYaz(this.boyut)}, ulaştı`,
      sorun: this.mesaj,
    }[hal];
    this.dugme.hidden = hal === "bitti" || hal === "bitiyor";
    const tekrar = String(hal === "sorun" && !this.kesin);
    if (this.dugme.dataset.tekrar === tekrar) return;
    this.dugme.dataset.tekrar = tekrar;
    this.dugme.classList.toggle("metin", tekrar === "true");
    if (tekrar === "true") this.dugme.textContent = this.okunmadi ? "Yeniden seç" : "Tekrar dene";
    else this.dugme.innerHTML = CARPI;
    this.dugme.setAttribute("aria-label", `${this.ad}: ${tekrar === "true" ? "tekrar dene" : "vazgeç"}`);
  }

  kalan() {
    const t = performance.now(), o = this.olcum;
    o.push([t, this.gonderilen]);
    while (o.length > 2 && t - o[0][0] > 12000) o.shift();
    const gecen = t - o[0][0], giden = this.gonderilen - o[0][1];
    return gecen > 4000 && giden > 0 ? ", " + sureYaz((this.boyut - this.gonderilen) / (giden / gecen) / 1000) : "";
  }

  yeniden() {
    if (this.okunmadi) return dosyalardanSec();
    this.hal = "sirada";
    isle();
  }

  vazgec() {
    if (!["sorun", "sirada", "hazir"].includes(this.hal) && !confirm(`${this.ad} gönderilmesin mi?`)) return;
    this.kes?.abort();
    const k = depo.al(this.fp);
    if (k) iste("POST", "/api/iptal", { baslik: { "x-bilet": k.bilet } }).catch(() => {});
    depo.sil(this.fp);
    this.kaldir();
  }

  kaldir() {
    const i = kulvarlar.indexOf(this);
    if (i >= 0) kulvarlar.splice(i, 1);
    this.li.remove();
    this.akis?.birak();
    tazele();
  }

  async yukle() {
    this.kes = new AbortController();
    const sinyal = this.kes.signal;
    const aksadi = () => { this.aksak = true; this.ciz(); };
    const duzeldi = () => { if (this.aksak) { this.aksak = false; this.olcum = []; } };
    this.hal = "gidiyor";
    this.aksak = false;
    this.li.scrollIntoView({ block: "nearest", behavior: azHareket.matches ? "auto" : "smooth" });
    this.olcum = [];
    try {
      for (let bastan = 0; ; bastan++) {
        try {
          let k = depo.al(this.fp);
          if (!k || Date.now() - k.t > KAYIT_OMRU) {
            const bilgi = await Promise.race([videoBilgisi(this.dosya), bekle(8000).then(() => "")]);
            const y = await israrla(() => iste("POST", "/api/basla", {
              baslik: { "x-davet": DAVET, "content-type": "application/json" },
              govde: JSON.stringify({ ad: this.ad, boyut: this.boyut, tur: this.dosya.type, bilgi }),
              sinyal,
            }), sinyal, aksadi);
            k = { ad: this.ad, boyut: this.boyut, bilet: y.bilet, parca: y.parca, etag: {}, t: Date.now() };
            depo.yaz(this.fp, k);
          }
          duzeldi();
          await this.parcalar(k, sinyal, aksadi, duzeldi);
          this.hal = "bitiyor";
          this.ciz();
          const etagler = Array.from({ length: Math.ceil(this.boyut / k.parca) }, (_, i) => k.etag[i]);
          await israrla(() => iste("POST", "/api/bitir", {
            baslik: { "x-bilet": k.bilet, "content-type": "application/json" },
            govde: JSON.stringify({ etagler }),
            sinyal,
          }), sinyal);
          break;
        } catch (e) {
          if (e instanceof Okunmaz && !ANDROID && !this.akis && this.boyut <= AKIS_SINIRI) {
            // Dilimler okunmuyor: kalan parçalar sırayla tek akıştan gitsin.
            kayit("akışa geçildi", { boyut: this.boyut, giden: this.tamam, hata: e.message });
            this.akis = new Akis(this.dosya);
            this.ucan.clear();
            continue;
          }
          if (!(e instanceof Bayat) || bastan >= 2) throw e;
          depo.sil(this.fp);
          this.tamam = 0;
          this.ucan.clear();
          this.hal = "gidiyor";
        }
      }
      depo.sil(this.fp);
      this.hal = "bitti";
      this.dosya = null;
      this.akis = null;
      duyur(`${this.ad} ulaştı.`);
      kayit("bitti", { boyut: this.boyut });
      navigator.vibrate?.(30);
      const r = this.simit.getBoundingClientRect();
      su.dalga(r.x + 36, r.y + 36, 1.3);
    } catch (e) {
      if (e instanceof Durdu) return;
      this.ucan.clear();
      this.hal = "sorun";
      this.kesin = e instanceof Kesin;
      this.okunmadi = e instanceof Okunmaz;
      this.mesaj = this.kesin ? e.message : this.okunmadi ? OKUNMADI : "Olmadı. Bir daha deneyelim.";
      kayit("yükleme durdu", { hata: `${e?.name} ${e?.message}`.slice(0, 200), boyut: this.boyut, giden: this.tamam });
      if (this.kesin) depo.sil(this.fp);
      duyur(`${this.ad}: ${this.mesaj}`);
    }
    this.ciz();
  }

  async parcalar(k, sinyal, aksadi, duzeldi) {
    const sira = [];
    for (let i = 0; i < Math.ceil(this.boyut / k.parca); i++) if (!k.etag[i]) sira.push(i);
    this.tamam = this.kayitliBayt(k);
    const ic = new AbortController(); // bir işçi düşerse diğerleri de dursun
    const dur = () => ic.abort();
    sinyal.addEventListener("abort", dur);

    const isci = async () => {
      while (sira.length) {
        const i = sira.shift();
        const boy = this.parcaBoyu(i, k.parca);
        const bas = i * k.parca;
        // Parça önce belleğe alınır: okuma hatası ağ hatasıyla karışmaz, tekrar denerken dosyaya dönülmez.
        let dilim = null, yol = "akış";
        try { if (this.akis) dilim = await sureli(this.akis.al(bas, bas + boy), 30000); } catch (e) {
          if (e.message !== "akış geçmişte kaldı") kayit("akış koptu", { hata: `${e?.name} ${e?.message}`.slice(0, 120), i, boyut: this.boyut });
        }
        if (!dilim) { yol = "dilim"; dilim = await oku(this.dosya, bas, bas + boy); }
        if (ic.signal.aborted) throw new Durdu();
        const { etag } = await israrla(() => {
          this.ucan.set(i, 0);
          return iste("PUT", `/api/parca?n=${i + 1}`, {
            baslik: { "x-bilet": k.bilet, "content-type": "application/octet-stream" },
            govde: dilim,
            sinyal: ic.signal,
            ilerle: (b) => { if (b) duzeldi(); this.ucan.set(i, Math.min(b, boy)); },
          });
        }, ic.signal, (e, d) => {
          if (d === 2 && navigator.onLine) kayit("parça gitmiyor", { i, hata: e?.message, boyut: this.boyut });
          this.ucan.set(i, 0);
          aksadi();
        });
        if (sinyal.aborted) throw new Durdu();
        if (i === 0) kayit("ilk parça gitti", { yol, boyut: this.boyut });
        this.ucan.delete(i);
        this.tamam += boy;
        k.etag[i] = etag;
        depo.yaz(this.fp, k);
        duzeldi();
      }
    };

    try {
      // İlk parça tek başına gider: sunucu dosyanın video olup olmadığına orada bakar.
      if (sira[0] === 0) {
        const kalan = sira.splice(1);
        await isci();
        sira.push(...kalan);
      }
      await Promise.all(Array.from({ length: AYNI_ANDA }, isci));
    } finally {
      ic.abort();
      sinyal.removeEventListener("abort", dur);
    }
  }
}

/* ---------- sıra ve sayfa hali ---------- */
let calisiyor = false;
async function isle() {
  tazele();
  if (calisiyor) return;
  calisiyor = true;
  ekraniAcikTut();
  for (let k; (k = kulvarlar.find((x) => x.hal === "sirada")); ) {
    iz.yaz(`${k.boyut} bayt`);
    await k.yukle();
    tazele();
  }
  calisiyor = false;
  iz.yaz(null);
  kilit?.release().catch(() => {});
  kilit = null;
  tazele();
}

let kilit = null;
async function ekraniAcikTut() {
  if (kilit || !calisiyor || document.visibilityState !== "visible" || !navigator.wakeLock) return;
  try {
    const k = await navigator.wakeLock.request("screen");
    if (!calisiyor) return void k.release();
    kilit = k;
    k.addEventListener("release", () => { if (kilit === k) kilit = null; });
  } catch { /* pil tasarrufu açıkken reddedilebilir */ }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") { ekraniAcikTut(); uyandir(); }
});
addEventListener("beforeunload", (e) => { if (calisiyor) e.preventDefault(); });

const ILK_NOT = $("not").textContent;
function tazele() {
  for (const k of kulvarlar) if (k.hal !== "bitti") k.ciz();
  const canli = kulvarlar.filter((k) => ["hazir", "sirada", "gidiyor", "bitiyor", "bitti"].includes(k.hal));
  const toplam = canli.reduce((t, k) => t + k.boyut, 0);
  const giden = canli.reduce((t, k) => t + k.oran * k.boyut, 0);
  const hepsi = canli.length > 0 && canli.every((k) => k.hal === "bitti");
  document.body.toggleAttribute("data-dolu", kulvarlar.length > 0);
  su.sakin(kulvarlar.length ? 0.6 : 0.9);
  su.hiz(calisiyor ? 30 : 60); // yüklerken pili koru

  let not = ILK_NOT, baslik = "Videoyu havuza at";
  if (hepsi) {
    su.yaz([{ t: "GELDİ!" }]);
    baslik = "Geldi!";
    not = canli.length > 1 ? `${canli.length} videon da elime ulaştı. Sayfayı kapatabilirsin, sağ ol!` : "Videon elime ulaştı. Sayfayı kapatabilirsin, sağ ol!";
  } else if (canli.length) {
    const y = Math.min(99, Math.floor((giden / toplam) * 100));
    su.yaz([{ t: "%" + y, s: 2 }]);
    baslik = `%${y} gidiyor`;
    not = kilit
      ? "Sayfa açık kalsın, ekranın kapanmasını ben önlüyorum. Bağlantı koparsa kaldığı yerden sürer."
      : "Sayfa ve ekran açık kalsın. Bağlantı koparsa kaldığı yerden sürer.";
  } else {
    su.yaz([{ t: "AT", s: 2 }, { t: "GELSİN" }]);
  }
  if (document.title !== baslik) document.title = baslik;
  if ($("not").textContent !== not) $("not").textContent = not;
  $("tahta-yazi").textContent = canli.length ? "Bir tane daha" : "Video seç";
}
setInterval(() => { if (calisiyor) tazele(); }, 500);

const iz = {
  yaz(v) { try { if (v) sessionStorage.setItem("iz", v); else sessionStorage.removeItem("iz"); } catch { /* depo kapalı olabilir */ } },
  al() { try { return sessionStorage.getItem("iz"); } catch { return null; } },
};
addEventListener("error", (e) => kayit("js hatası", { hata: `${e.message} ${e.filename?.split("/").pop()}:${e.lineno}` }));
addEventListener("unhandledrejection", (e) => kayit("js hatası", { hata: String(e.reason?.stack || e.reason).slice(0, 300) }));
kayit("sayfa açıldı", { surum: 5 });
if (iz.al()) kayit("sayfa yükleme ortasında yeniden açıldı", { iz: iz.al() });
iz.yaz(null);

function dusur(k) {
  k.li.scrollIntoView({ block: "nearest" });
  k.li.classList.add("yeni");
  setTimeout(() => {
    k.li.classList.remove("yeni");
    const r = k.simit.getBoundingClientRect();
    if (!r.width) return;
    su.dalga(r.x + 36, r.y + 36, 1.6);
    sicrat(r.x + 36, r.y + 36);
    navigator.vibrate?.(12);
  }, azHareket.matches ? 0 : 600);
}

async function ekle(dosyalar) {
  // Her şeyden önce: akışlar seçim anında, bekletmeden açılmalı.
  const akislar = dosyalar.map((f) => { try { return ANDROID && f.size ? new Akis(f) : null; } catch { return null; } });
  kayit("seçildi", { accept: $("dosya").accept, dosyalar: dosyalar.slice(0, 5).map((f) => ({ boyut: f.size, tur: f.type, yas: Date.now() - f.lastModified, ad: f.name.replace(/\p{L}/gu, "a").replace(/\d/g, "0").slice(-24) })) });
  // Satırlar hemen görünür; dosyayı tanıma işi arkada sürer.
  const yeniler = dosyalar.map((f, i) => {
    const k = new Kulvar({ ad: f.name || "video.mp4", boyut: f.size, fp: crypto.randomUUID(), dosya: f });
    k.akis = akislar[i];
    return k;
  });
  tazele();
  yeniler.forEach((k, i) => setTimeout(() => dusur(k), i * 260));
  for (const k of yeniler) {
    const f = k.dosya;
    const sorun = !f.size ? "Bu dosya boş görünüyor." : f.size > 10 * GB ? "Bu video 10 GB sınırını aşıyor." : null;
    if (sorun) {
      Object.assign(k, { hal: "sorun", kesin: true, mesaj: sorun });
      tazele();
      continue;
    }
    let fp;
    try { fp = await parmakIzi(f, k.akis).catch(() => parmakIzi(f)); } catch (e) {
      kayit("örnek okunamadı", { hata: e?.message, boyut: f.size });
      Object.assign(k, { hal: "sorun", okunmadi: true, mesaj: OKUNMADI });
      tazele();
      continue;
    }
    if (!kulvarlar.includes(k)) continue; // bu arada vazgeçildi
    const es = kulvarlar.find((x) => x !== k && x.fp === fp);
    if (es && !["bekler", "sorun"].includes(es.hal)) { k.kaldir(); continue; } // zaten listede
    es?.kaldir();
    // Okunamayıp yeniden seçilen dosyanın eski satırı da gitsin
    kulvarlar.find((x) => x !== k && x.okunmadi && x.hal === "sorun" && x.boyut === k.boyut)?.kaldir();
    k.tanin(fp);
    k.hal = "sirada";
    isle();
    kareAl(f).then((c) => { if (c) k.li.querySelector(".halka").replaceChildren(c); }).catch(() => {});
  }
}

/* ---------- girişler ---------- */
let havluGoruldu = false;
const sec = () => {
  $("dosya").value = ""; // aynı dosya yeniden seçilebilsin
  $("dosya").click();
};
if (ANDROID) $("dosya").accept = "video/*,application/x-havuz"; // neden: yukarıdaki Android notu
// Son çare: hiç süzgeçsiz pencere. Dosyanın video olup olmadığına sunucu zaten bakıyor.
const dosyalardanSec = () => { if (ANDROID) $("dosya").removeAttribute("accept"); sec(); };
$("tahta").onclick = () => (IPHONE && !havluGoruldu && $("havlu").showModal ? $("havlu").showModal() : sec());
$("havlu-tamam").onclick = () => { havluGoruldu = true; $("havlu").close(); sec(); };
$("havlu").onclick = (e) => {
  if (e.target === $("havlu") && e.clientY < $("havlu").getBoundingClientRect().top) $("havlu").close();
};
$("dosya").onchange = (e) => ekle([...e.target.files]);

addEventListener("touchstart", () => {}, { passive: true }); // Safari :active'i ancak böyle çalıştırıyor
addEventListener("pointerdown", (e) => { if (!e.target.closest?.("button, dialog, #guverte")) su.dalga(e.clientX, e.clientY); });
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("uzerinde"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("uzerinde"); });
addEventListener("drop", (e) => { e.preventDefault(); document.body.classList.remove("uzerinde"); ekle([...e.dataTransfer.files]); });

for (const k of depo.hepsi()) {
  if (!k.bilet || Date.now() - k.t > KAYIT_OMRU) depo.sil(k.fp);
  else if (!Object.keys(k.etag).length) {
    iste("POST", "/api/iptal", { baslik: { "x-bilet": k.bilet } }).catch(() => {});
    depo.sil(k.fp);
  }
  else new Kulvar(k);
}
tazele();
