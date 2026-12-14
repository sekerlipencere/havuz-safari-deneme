import { havuz } from "./su.js";

const su = havuz(document.getElementById("su"), document.getElementById("zemin"));
su.yaz([{ t: "KAPALI" }]);
addEventListener("pointerdown", (e) => su.dalga(e.clientX, e.clientY));
