import { havuz } from "./su.js";

const $ = (id) => document.getElementById(id);
const su = havuz($("su"), $("zemin"), { kolon: 64 });
const GB = 1024 ** 3;
const sayi = (n, k) => n.toLocaleString("tr", { minimumFractionDigits: k, maximumFractionDigits: k });
const boyutYaz = (b) => (b >= GB ? sayi(b / GB, 2) + " GB" : sayi(b / 1048576, 1) + " MB");
const adres = (k) => "/kasa/dosya/" + encodeURIComponent(k);

function satir(v) {
  const li = document.createElement("li");
  li.className = "video";
  li.innerHTML = `<div class="yazilar"><span class="ad"></span><span class="durum"></span></div>
    <div class="islem"><a class="indir">İndir</a><button type="button" class="izle">İzle</button><button type="button" class="sil">Sil</button></div>`;
  li.querySelector(".ad").textContent = v.ad;
  const tarih = new Date(v.t).toLocaleString("tr", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  li.querySelector(".durum").textContent = [boyutYaz(v.boyut), v.bilgi.replace("x", "×"), tarih].filter(Boolean).join(", ");
  const indir = li.querySelector(".indir");
  indir.href = adres(v.k);
  indir.setAttribute("download", v.ad);

  li.querySelector(".izle").onclick = (e) => {
    const acik = li.querySelector("video");
    e.target.textContent = acik ? "İzle" : "Kapat";
    if (acik) return acik.remove();
    const o = document.createElement("video");
    Object.assign(o, { controls: true, playsInline: true, autoplay: true, src: adres(v.k) + "?izle" });
    o.onerror = () => { $("uyari").textContent = "Tarayıcı bu videoyu oynatamadı, ama indirince sorunsuz açılır."; };
    li.append(o);
  };

  const sil = li.querySelector(".sil");
  let z;
  sil.onclick = async () => {
    if (!sil.classList.contains("emin")) {
      sil.classList.add("emin");
      sil.textContent = "Sil, emin misin?";
      z = setTimeout(() => { sil.classList.remove("emin"); sil.textContent = "Sil"; }, 4000);
      return;
    }
    clearTimeout(z);
    sil.disabled = true;
    const r = await fetch(adres(v.k), { method: "DELETE" }).catch(() => null);
    $("uyari").textContent = r?.ok ? "" : "Silinemedi, sayfayı yenileyip bir daha dene.";
    doldur();
  };
  return li;
}

async function doldur() {
  const r = await fetch("/kasa/liste").catch(() => null);
  if (!r?.ok) { $("uyari").textContent = "Liste alınamadı. Sayfayı yenile."; return; }
  const { videolar, sinir } = await r.json();
  const dolu = videolar.reduce((t, v) => t + v.boyut, 0);
  su.yaz([{ t: `${videolar.length} VİDEO` }]);
  $("doluluk").textContent = `${boyutYaz(dolu)} DOLU, SINIR ${Math.round(sinir / GB)} GB`;
  $("bos").hidden = videolar.length > 0;
  $("liste").replaceChildren(...videolar.map(satir));
}

$("su").onpointerdown = (e) => su.dalga(e.clientX, e.clientY);
doldur();
