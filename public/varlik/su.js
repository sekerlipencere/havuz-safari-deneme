// Kuşbakışı havuz: karo taban, suyun kırdığı mozaik yazı, dokununca halka.
// 6 x 9 karoluk harfler, çizgiler iki karo kalınlığında
const HARF = Object.fromEntries(Object.entries({
  "A": ".####. ###### ##..## ##..## ###### ###### ##..## ##..## ##..##",
  "D": "#####. ###### ##..## ##..## ##..## ##..## ##..## ###### #####.",
  "E": "###### ###### ##.... #####. #####. ##.... ##.... ###### ######",
  "G": ".##### ###### ##.... ##.... ##.### ##.### ##..## ###### .####.",
  "I": "## ## ## ## ## ## ## ## ##",
  "İ": "## ## .. ## ## ## ## ## ## ## ## ##",
  "K": "##..## ##..## ##.##. ####.. ###... ####.. ##.##. ##..## ##..##",
  "L": "##.... ##.... ##.... ##.... ##.... ##.... ##.... ###### ######",
  "N": "##..## ###.## ###.## ###### ###### ##.### ##.### ##..## ##..##",
  "O": ".####. ###### ##..## ##..## ##..## ##..## ##..## ###### .####.",
  "P": "#####. ###### ##..## ##..## ###### #####. ##.... ##.... ##....",
  "S": ".##### ###### ##.... #####. .##### ....## ....## ###### #####.",
  "T": "###### ###### ..##.. ..##.. ..##.. ..##.. ..##.. ..##.. ..##..",
  "V": "##..## ##..## ##..## ##..## ##..## ##..## .####. .####. ..##..",
  "!": "## ## ## ## ## ## .. ## ##",
  "%": "##..## ##..## ....## ...##. ..##.. .##... ##.... ##..## ##..##",
  " ": "... ... ... ... ... ... ... ... ...",
  "0": ".####. ###### ##..## ##..## ##..## ##..## ##..## ###### .####.",
  "1": "..##.. .###.. ####.. ..##.. ..##.. ..##.. ..##.. ###### ######",
  "2": ".####. ###### ##..## ....## ...##. ..##.. .##... ###### ######",
  "3": "#####. ###### ....## ..###. ..###. ....## ....## ###### #####.",
  "4": "##..## ##..## ##..## ##..## ###### ###### ....## ....## ....##",
  "5": "###### ###### ##.... #####. ###### ....## ....## ###### #####.",
  "6": ".####. #####. ##.... #####. ###### ##..## ##..## ###### .####.",
  "7": "###### ###### ....## ....## ...### ...##. ..###. ..##.. ..##..",
  "8": ".####. ###### ##..## .####. .####. ##..## ##..## ###### .####.",
  "9": ".####. ###### ##..## ##..## ###### .##### ....## .##### .####.",
}).map(([k, v]) => [k, v.split(" ")]));

const N = 64; // yazı dokusu: N x N karo

function dizgi(satirlar) {
  const g = new Uint8Array(N * N);
  const olc = satirlar.map(({ t, s = 1 }) => {
    const h = [...t].map((c) => HARF[c]);
    return { h, s, en: (h.reduce((a, x) => a + x[0].length + 2, 0) - 2) * s, boy: Math.max(...h.map((x) => x.length)) * s };
  });
  const toplam = olc.reduce((a, x) => a + x.boy, 0) + 3 * (olc.length - 1);
  let y = Math.round((N - toplam) / 2);
  for (const { h, s, en, boy } of olc) {
    let x = Math.round((N - en) / 2);
    for (const harf of h) {
      const ust = y + boy - harf.length * s;
      harf.forEach((sat, r) => [...sat].forEach((c, k) => {
        if (c !== "#") return;
        for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) g[(ust + r * s + i) * N + x + k * s + j] = 255;
      }));
      x += (harf[0].length + 2) * s;
    }
    y += boy + 3;
  }
  return { g, satir: toplam };
}

const VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

const FS = `#version 300 es
precision highp float;
uniform vec2 uBoy, uOrg; uniform float uOran, uT, uKaro, uGecis, uCizgi;
uniform vec4 uHalka[8];
uniform sampler2D uYazi;
out vec4 renk;

float rast(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

void main(){
  vec2 p = vec2(gl_FragCoord.x, uBoy.y * uOran - gl_FragCoord.y) / uOran;

  // Yüzey: üç uzun dalga, üstüne dokunuşların halkaları
  vec2 d = vec2(0.);
  d += vec2(.8, .6)   * cos(dot(p, vec2(.8, .6))   * .041 + uT * 1.10);
  d += vec2(-.5, .87) * cos(dot(p, vec2(-.5, .87)) * .057 - uT * .90) * .8;
  d += vec2(.97, -.2) * cos(dot(p, vec2(.97, -.2)) * .098 + uT * 1.60) * .42;
  d *= 2.1;
  float kopuk = 0.;
  for (int i = 0; i < 8; i++) {
    vec4 h = uHalka[i];
    if (h.w <= 0.) continue;
    vec2 v = p - h.xy; float m = length(v) + .001;
    float x = m - 150. * h.z;
    float guc = h.w * exp(-h.z * 1.7);
    d += v / m * sin(x * .13) * exp(-x * x / 1500.) * guc * 15.;
    float kal = 3.2 * guc + sin(atan(v.y, v.x) * 7. + h.x) * 1.3 * guc;
    kopuk = max(kopuk, (1. - smoothstep(kal, kal + 1.4, abs(x))) * step(.12, guc));
  }

  // Taban: karolar
  vec2 q = p + d;
  vec2 k = (q - uOrg) / uKaro, id = floor(k), ic = fract(k);
  float r = rast(id);
  float derin = clamp(p.y / uBoy.y, 0., 1.);
  vec3 su = mix(vec3(.075, .640, .745), vec3(.360, .815, .830), smoothstep(0., 1., derin));
  vec3 taban = su * (1. + (r - .5) * .075);

  vec2 yz = vec2(0.);
  if (all(greaterThanEqual(id, vec2(0.))) && all(lessThan(id, vec2(${N}.)))) yz = texelFetch(uYazi, ivec2(id), 0).rg;
  float harf = mix(yz.r, yz.g, step(r * .85, uGecis));
  vec3 lacivert = mix(vec3(.035, .205, .440), vec3(.060, .290, .540), r);
  taban = mix(taban, lacivert, harf);

  vec2 kn = min(ic, 1. - ic) * uKaro;
  float derz = 1. - smoothstep(.35, 1.15, min(kn.x, kn.y));
  taban = mix(taban, su * 1.13, derz * mix(.42, .62, harf));

  // Işık çizgileri: fırçayla çekilmiş gibi, kalınlığı değişen kapalı halkalar
  vec2 c = (p + d * 2.2) / 47.;
  c += .62 * vec2(sin(c.y * 1.25 + uT * .31), cos(c.x * 1.05 - uT * .27));
  float f = sin(c.x * 1.1 + uT * .12) + sin(c.y * 1.3 - uT * .16) + .8 * sin(c.x * .8 + c.y * .9 + uT * .2);
  float e = abs(f - .35) / max(fwidth(f), .002);
  float kalin = (1.5 + 1.1 * sin(c.x * 1.9 - c.y * 1.4 + uT * .4)) * uOran;
  float cizgi = 1. - smoothstep(kalin, kalin + 1.2, e);
  taban = mix(taban, vec3(.93, .995, .975), cizgi * uCizgi * mix(1., .34, harf));
  taban = mix(taban, vec3(1.), kopuk * .9);
  renk = vec4(taban, 1.);
}`;

export function havuz(tuval, zemin, { kolon = 47, enBuyuk = 17 } = {}) {
  const gl = tuval.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  const metinYaz = (satirlar) => { zemin.textContent = satirlar.map((x) => x.t).join(" "); };
  // WebGL yoksa ya da bağlam düşerse yazı düz HTML olarak görünür.
  const susuz = () => {
    document.documentElement.classList.add("susuz");
    return { yaz: metinYaz, dalga() {}, sakin() {}, hiz() {} };
  };
  if (!gl) return susuz();
  tuval.addEventListener("webglcontextlost", susuz);

  const prog = gl.createProgram();
  for (const [tur, kaynak] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const s = gl.createShader(tur);
    gl.shaderSource(s, kaynak);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return susuz(); }
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); return susuz(); }
  gl.useProgram(prog);
  const u = (ad) => gl.getUniformLocation(prog, ad);
  const U = { boy: u("uBoy"), org: u("uOrg"), oran: u("uOran"), t: u("uT"), karo: u("uKaro"), gecis: u("uGecis"), cizgi: u("uCizgi"), halka: u("uHalka") };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(prog, "a"), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);

  const durgun = matchMedia("(prefers-reduced-motion: reduce)");
  let eski = new Uint8Array(N * N), yeni = eski, satir = 20, imza = "", gecisBas = -1e9;
  let cizgi = 0.9, cizgiHedef = 0.9, aralik = 1000 / 60, son = 0, en = 0, boy = 0, oran = 1;
  const halkalar = [];
  let saat = 0;

  const doku = () => {
    const v = new Uint8Array(N * N * 4);
    for (let i = 0; i < N * N; i++) { v[i * 4] = eski[i]; v[i * 4 + 1] = yeni[i]; v[i * 4 + 3] = 255; }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, v);
  };
  doku();

  const ciz = (simdi) => {
    const r = tuval.getBoundingClientRect(), z = zemin.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const o = Math.min(devicePixelRatio || 1, 2);
    if (r.width !== en || r.height !== boy || o !== oran) {
      [en, boy, oran] = [r.width, r.height, o];
      tuval.width = Math.round(en * o);
      tuval.height = Math.round(boy * o);
      gl.viewport(0, 0, tuval.width, tuval.height);
    }
    const karo = Math.max(3, Math.min(z.width / kolon, z.height / (satir + 3), enBuyuk));
    const harfler = new Float32Array(32);
    while (halkalar.length && simdi - halkalar[0].t > 3500) halkalar.shift();
    halkalar.slice(-8).forEach((h, i) => harfler.set([h.x - r.left, h.y - r.top, (simdi - h.t) / 1000, h.g], i * 4));
    cizgi += (cizgiHedef - cizgi) * 0.06;
    gl.uniform2f(U.boy, en, boy);
    gl.uniform2f(U.org, z.left - r.left + z.width / 2 - (karo * N) / 2, z.top - r.top + z.height / 2 - (karo * N) / 2);
    gl.uniform1f(U.oran, oran);
    gl.uniform1f(U.t, saat / 1000);
    gl.uniform1f(U.karo, karo);
    gl.uniform1f(U.gecis, durgun.matches ? 1 : Math.min(1, (simdi - gecisBas) / 700));
    gl.uniform1f(U.cizgi, cizgi);
    gl.uniform4fv(U.halka, harfler);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const dongu = (simdi) => {
    requestAnimationFrame(dongu);
    const gecen = simdi - son;
    if (gecen < (durgun.matches ? 250 : aralik) - 2) return;
    son = simdi;
    if (!durgun.matches) saat += Math.min(gecen, 100);
    ciz(simdi);
  };
  saat = 4000;
  requestAnimationFrame(dongu);

  return {
    yaz(satirlar) {
      const i = JSON.stringify(satirlar);
      if (i === imza) return;
      imza = i;
      metinYaz(satirlar);
      eski = yeni;
      ({ g: yeni, satir } = dizgi(satirlar));
      gecisBas = performance.now();
      doku();
    },
    dalga(x, y, g = 1) {
      if (!durgun.matches) halkalar.push({ x, y, g, t: performance.now() });
    },
    sakin(d) { cizgiHedef = d; },
    hiz(kare) { aralik = 1000 / kare; },
  };
}

// Suya düşen şeyin sıçraması: düz beyaz fırça darbeleri, bir saniyeden kısa.
export function sicrat(x, y, boy = 230) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const t = document.createElement("canvas");
  const o = Math.min(devicePixelRatio || 1, 2);
  t.className = "sicrama";
  t.width = t.height = boy * o;
  t.style.width = t.style.height = boy + "px";
  t.style.left = x - boy / 2 + "px";
  t.style.top = y - boy / 2 + "px";
  document.body.append(t);
  const g = t.getContext("2d");
  const R = (a, b) => a + Math.random() * (b - a);
  const kol = Array.from({ length: 24 }, (_, i) => ({ a: (i / 24) * 6.283 + R(-0.13, 0.13), u: R(0.45, 1), w: R(2.5, 8.5), b: R(-0.3, 0.3), g: R(0, 0.12), n: R(2, 5) }));
  const bas = performance.now();
  (function kare(s) {
    const p = (s - bas) / 780;
    if (p >= 1) return t.remove();
    g.setTransform(o, 0, 0, o, 0, 0);
    g.clearRect(0, 0, boy, boy);
    g.translate(boy / 2, boy / 2);
    g.strokeStyle = g.fillStyle = "#fff";
    g.lineCap = "round";
    for (const k of kol) {
      const q = Math.max(0, Math.min(1, (p - k.g) / (1 - k.g)));
      const uc = 1 - (1 - q) ** 3, kuyruk = q ** 1.6;
      const d1 = 24 + uc * k.u * (boy / 2 - 32), d0 = 20 + kuyruk * k.u * (boy / 2 - 32);
      g.lineWidth = Math.max(0.2, k.w * (1 - q * 0.85));
      g.beginPath();
      g.moveTo(Math.cos(k.a) * d0, Math.sin(k.a) * d0);
      g.quadraticCurveTo(Math.cos(k.a + k.b) * (d0 + d1) / 2, Math.sin(k.a + k.b) * (d0 + d1) / 2, Math.cos(k.a) * d1, Math.sin(k.a) * d1);
      g.stroke();
      g.beginPath();
      g.arc(Math.cos(k.a) * (d1 + 11), Math.sin(k.a) * (d1 + 11), k.n * (1 - q), 0, 6.3);
      g.fill();
    }
    requestAnimationFrame(kare);
  })(bas);
}
