const GB = 1024 ** 3;
const PARCA = 8 * 1024 * 1024;
const BILET_OMRU = 7 * 864e5; // yarım yüklemeyi temizleyen R2 kuralı da 7 gün

const TURLER = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", qt: "video/quicktime",
  "3gp": "video/3gpp", "3g2": "video/3gpp2", webm: "video/webm", mkv: "video/x-matroska",
  avi: "video/x-msvideo", mts: "video/mp2t", m2ts: "video/mp2t",
};

const metin = new TextEncoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64coz = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function esit(a, b) {
  if (!a || !b) return false;
  const [x, y] = await Promise.all([a, b].map((v) => crypto.subtle.digest("SHA-256", metin.encode(v))));
  return crypto.subtle.timingSafeEqual(x, y);
}

async function imza(env, veri) {
  const k = await crypto.subtle.importKey("raw", metin.encode(env.IMZA_ANAHTARI), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(new Uint8Array(await crypto.subtle.sign("HMAC", k, metin.encode(veri))));
}

async function biletYap(env, icerik) {
  const govde = b64(metin.encode(JSON.stringify(icerik)));
  return govde + "." + (await imza(env, "bilet:" + govde));
}

async function biletOku(env, request) {
  const [govde, im] = (request.headers.get("x-bilet") || "").split(".");
  if (!govde || !im || !(await esit(im, await imza(env, "bilet:" + govde)))) return null;
  const b = JSON.parse(new TextDecoder().decode(b64coz(govde)));
  return b.s > Date.now() ? b : null;
}

const kasaCerezi = (env) => imza(env, "kasa:" + env.KASA_KODU);

async function kasaAcik(env, request) {
  const c = (request.headers.get("cookie") || "").match(/(?:^|;\s*)__Host-kasa=([^;]+)/);
  return !!c && esit(c[1], await kasaCerezi(env));
}

const json = (veri, status = 200) => Response.json(veri, { status });
const hata = (status, mesaj) => json({ hata: mesaj }, status);

// Dosyanın ilk baytlarına bakar: uzantısı video olan her şey video değildir.
function videoMu(u8) {
  const yazi = (a, b) => String.fromCharCode(...u8.subarray(a, b));
  if (["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot"].includes(yazi(4, 8))) return true;
  if (u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3) return true; // webm, mkv
  if (yazi(0, 4) === "RIFF" && yazi(8, 12) === "AVI ") return true;
  return (u8[0] === 0x47 && u8[188] === 0x47) || (u8[4] === 0x47 && u8[196] === 0x47); // ts, mts
}

async function kovaListesi(env) {
  const hepsi = [];
  let cursor;
  do {
    const s = await env.KOVA.list({ cursor, include: ["customMetadata"] });
    hepsi.push(...s.objects);
    cursor = s.truncated ? s.cursor : undefined;
  } while (cursor);
  return hepsi;
}

async function basla(env, request) {
  if (!(await esit(request.headers.get("x-davet"), env.DAVET_KODU))) return hata(403, "Davet kodu geçersiz.");
  const { ad, boyut, tur, bilgi } = await request.json().catch(() => ({}));
  if (typeof ad !== "string" || !ad || !Number.isSafeInteger(boyut) || boyut < 1) return hata(400, "Dosya bilgisi eksik.");
  const uzanti = (ad.match(/\.([a-z0-9]{2,4})$/i)?.[1] || "").toLowerCase();
  if (!TURLER[uzanti] || (tur && !/^video\/|^application\/octet-stream$/.test(tur))) return hata(415, "Buraya yalnızca video atılabiliyor.");
  if (boyut > env.DOSYA_SINIRI_GB * GB) return hata(413, `Bu video ${env.DOSYA_SINIRI_GB} GB sınırını aşıyor.`);
  const dolu = (await kovaListesi(env)).reduce((t, o) => t + o.size, 0);
  if (dolu + boyut > env.TOPLAM_SINIR_GB * GB) return hata(507, "Havuz doldu. Bana haber ver, yer açayım.");

  const anahtar = `${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}_${b64(crypto.getRandomValues(new Uint8Array(6)))}.${uzanti}`;
  const y = await env.KOVA.createMultipartUpload(anahtar, {
    httpMetadata: { contentType: TURLER[uzanti] },
    customMetadata: {
      ad: encodeURIComponent(ad.replace(/[\u0000-\u001f\\/:*?"<>|]/g, "_").slice(-120)),
      bilgi: typeof bilgi === "string" ? bilgi.replace(/[^\w .,×-]/g, "").replace(/×/g, "x").slice(0, 60) : "",
    },
  });
  const bilet = await biletYap(env, { k: anahtar, u: y.uploadId, b: boyut, s: Date.now() + BILET_OMRU });
  return json({ bilet, parca: PARCA });
}

const yuklemeYok = (e) => /10024|does not exist|NoSuchUpload/i.test(e?.message || "");

async function parca(env, request, url) {
  const b = await biletOku(env, request);
  if (!b) return hata(410, "Yükleme bileti geçersiz.");
  const n = Number(url.searchParams.get("n"));
  const adet = Math.ceil(b.b / PARCA);
  if (!Number.isInteger(n) || n < 1 || n > adet) return hata(400, "Parça numarası hatalı.");
  const beklenen = n < adet ? PARCA : b.b - (adet - 1) * PARCA;
  if (Number(request.headers.get("content-length")) !== beklenen || !request.body) return hata(400, "Parça boyutu hatalı.");

  let govde = request.body;
  if (n === 1) {
    govde = await request.arrayBuffer();
    if (govde.byteLength !== beklenen) return hata(400, "Parça eksik geldi.");
    if (!videoMu(new Uint8Array(govde, 0, Math.min(400, govde.byteLength)))) {
      await env.KOVA.resumeMultipartUpload(b.k, b.u).abort().catch(() => {});
      return hata(415, "Bu dosya video gibi görünmüyor.");
    }
  }
  try {
    const p = await env.KOVA.resumeMultipartUpload(b.k, b.u).uploadPart(n, govde);
    return json({ etag: p.etag });
  } catch (e) {
    if (yuklemeYok(e)) return hata(410, "Bu yüklemenin süresi dolmuş.");
    console.error("parca", n, e.message);
    return hata(503, "Parça yazılamadı.");
  }
}

async function bitir(env, request) {
  const b = await biletOku(env, request);
  if (!b) return hata(410, "Yükleme bileti geçersiz.");
  const { etagler } = await request.json().catch(() => ({}));
  const adet = Math.ceil(b.b / PARCA);
  if (!Array.isArray(etagler) || etagler.length !== adet || !etagler.every((e) => typeof e === "string" && e)) return hata(400, "Parçalar eksik.");
  try {
    await env.KOVA.resumeMultipartUpload(b.k, b.u).complete(etagler.map((etag, i) => ({ partNumber: i + 1, etag })));
  } catch (e) {
    // Cevap yolda kaybolduysa yükleme zaten tamamlanmıştır; aşağıda dosyaya bakılır.
    console.error("bitir", e.message);
  }
  const o = await env.KOVA.head(b.k);
  if (!o) return hata(410, "Yükleme tamamlanamadı.");
  if (o.size !== b.b) {
    await env.KOVA.delete(b.k);
    return hata(410, "Dosya eksik geldi.");
  }
  return json({ tamam: true });
}

async function iptal(env, request) {
  const b = await biletOku(env, request);
  if (b) await env.KOVA.resumeMultipartUpload(b.k, b.u).abort().catch(() => {});
  return json({ tamam: true });
}

async function dosya(env, request, url) {
  const anahtar = decodeURIComponent(url.pathname.slice("/kasa/dosya/".length));
  if (request.method === "DELETE") {
    if (request.headers.get("origin") !== url.origin) return hata(403, "Olmaz.");
    await env.KOVA.delete(anahtar);
    return json({ tamam: true });
  }
  const aralikli = request.headers.has("range");
  const o = request.method === "HEAD"
    ? await env.KOVA.head(anahtar)
    : await env.KOVA.get(anahtar, { range: aralikli ? request.headers : undefined, onlyIf: ifRange(request) });
  if (!o) return hata(404, "Bu video yok.");
  const h = new Headers({
    "content-type": o.httpMetadata?.contentType || "application/octet-stream",
    "accept-ranges": "bytes", etag: o.httpEtag, "last-modified": o.uploaded.toUTCString(),
  });
  const ad = o.customMetadata?.ad || encodeURIComponent(anahtar);
  h.set("content-disposition", `${url.searchParams.has("izle") ? "inline" : "attachment"}; filename*=UTF-8''${ad.replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`);
  if (request.method === "HEAD") {
    h.set("content-length", o.size);
    return new Response(null, { headers: h });
  }
  if (!o.body) return new Response(null, { status: 412, headers: h });
  let bas = 0, boy = o.size;
  if (aralikli && o.range) {
    bas = o.range.offset ?? o.size - o.range.suffix;
    boy = o.range.length ?? o.range.suffix ?? o.size - bas;
  }
  const kismi = boy < o.size;
  if (kismi) h.set("content-range", `bytes ${bas}-${bas + boy - 1}/${o.size}`);
  h.set("content-length", boy);
  return new Response(o.body, { status: kismi ? 206 : 200, headers: h });
}

function ifRange(request) {
  const e = request.headers.get("if-range");
  return e?.startsWith('"') ? { etagMatches: e.replaceAll('"', "") } : undefined;
}

const sayfa = async (env, url, ad, status = 200) => {
  const r = await env.ASSETS.fetch(new URL("/" + ad, url.origin));
  return new Response(r.body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
};

async function yonlendir(request, env) {
  const url = new URL(request.url);
  const yol = url.pathname;
  const m = request.method;

  if (yol.startsWith("/varlik/")) return env.ASSETS.fetch(request);
  if (yol === "/favicon.ico") return env.ASSETS.fetch(new URL("/varlik/ikon.svg", url.origin));

  if (yol === "/api/basla" && m === "POST") return basla(env, request);
  if (yol === "/api/parca" && m === "PUT") return parca(env, request, url);
  if (yol === "/api/bitir" && m === "POST") return bitir(env, request);
  if (yol === "/api/iptal" && m === "POST") return iptal(env, request);
  if (yol === "/api/kayit" && m === "POST") {
    if (!(await esit(request.headers.get("x-davet"), env.DAVET_KODU))) return hata(403, "Olmaz.");
    console.log("TANI", (await request.text()).slice(0, 1500));
    return json({ tamam: true });
  }

  if (yol === "/kasa" || yol.startsWith("/kasa/")) {
    const kod = yol.slice(6);
    if (kod && !kod.includes("/") && kod !== "liste" && (await esit(kod, env.KASA_KODU))) {
      return new Response(null, {
        status: 302,
        headers: { location: "/kasa", "set-cookie": `__Host-kasa=${await kasaCerezi(env)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=15552000` },
      });
    }
    if (!(await kasaAcik(env, request))) return sayfa(env, url, "kapali.html", 404);
    if (yol === "/kasa") return sayfa(env, url, "kasa.html");
    if (yol === "/kasa/liste") {
      const l = await kovaListesi(env);
      return json({
        sinir: env.TOPLAM_SINIR_GB * GB,
        videolar: l.map((o) => ({ k: o.key, ad: decodeURIComponent(o.customMetadata?.ad || o.key), bilgi: o.customMetadata?.bilgi || "", boyut: o.size, t: o.uploaded }))
          .sort((a, b) => new Date(b.t) - new Date(a.t)),
      });
    }
    if (yol.startsWith("/kasa/dosya/") && ["GET", "HEAD", "DELETE"].includes(m)) return dosya(env, request, url);
    return hata(404, "Yok.");
  }

  if ((m === "GET" || m === "HEAD") && yol.length > 1 && (await esit(yol.slice(1), env.DAVET_KODU))) return sayfa(env, url, "yukle.html");
  return yol.startsWith("/api/") ? hata(404, "Yok.") : sayfa(env, url, "kapali.html", yol === "/" ? 200 : 404);
}

const BASLIKLAR = {
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "strict-transport-security": "max-age=15552000",
  "permissions-policy": "screen-wake-lock=(self), camera=(), microphone=(), geolocation=()",
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

export default {
  async fetch(request, env) {
    let r;
    try {
      if (!env.DAVET_KODU || !env.KASA_KODU || !env.IMZA_ANAHTARI) throw new Error("secret eksik");
      r = await yonlendir(request, env);
    } catch (e) {
      console.error(e.stack || e);
      r = hata(500, "Beklenmedik bir sorun oldu.");
    }
    const h = new Headers(r.headers);
    for (const [a, d] of Object.entries(BASLIKLAR)) h.set(a, d);
    if (!h.has("cache-control")) h.set("cache-control", "private, no-store");
    return new Response(r.body, { status: r.status, headers: h });
  },
};
