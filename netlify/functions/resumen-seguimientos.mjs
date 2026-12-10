// Resumen diario de seguimientos de Donna por mail.
// - Función programada de Netlify: corre de lunes a viernes a las 7:30 (hora Argentina).
//   No tiene dirección web: nadie puede llamarla desde afuera.
// - Solo LEE los leads del store "certis-data". Nunca escribe ni borra nada.
// - Envía el mail con Resend (https://resend.com) usando fetch, sin dependencias nuevas.
// Variables de entorno (se cargan en Netlify, nunca en el código):
//   RESEND_API_KEY   clave de Resend
//   RESUMEN_PARA     dirección que recibe el resumen
//   RESUMEN_DE       (opcional) remitente; por defecto "Donna <onboarding@resend.dev>"
// Si falta alguna variable obligatoria, la función no hace nada.
import { getStore } from "@netlify/blobs";

const TZ = "America/Argentina/Cordoba";

// Fechas como "YYYY-MM-DD", igual que en la app
const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const addDays = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isWE = (s) => { const g = new Date(s + "T12:00:00Z").getUTCDay(); return g === 0 || g === 6; };
const addBiz = (s, n) => { let d = s; while (n > 0) { d = addDays(d, 1); if (!isWE(d)) n--; } return d; };
const bizSince = (s, hoy) => { let n = 0, d = s; while (d < hoy) { d = addDays(d, 1); if (!isWE(d)) n++; } return n; };
const validDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const fmt = (s) => { const [y, m, d] = s.split("-"); return `${d}/${m}/${y}`; };
const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function armarResumen(data, hoy) {
  const pend = Object.values(data || {}).filter((i) => i && !i.borrado && (i.status || "pendiente") === "pendiente" && validDate(i.fecha));
  // misma regla que la agenda de Donna: 3 días hábiles desde la fecha, o la fecha de recordatorio si se pospuso
  const due = (i) => (validDate(i.seguir) ? i.seguir : addBiz(i.fecha, 3));
  const vencidos = pend.filter((i) => i.fecha < hoy && due(i) <= hoy).sort((a, b) => due(a).localeCompare(due(b)) || a.fecha.localeCompare(b.fecha));
  const paraHoy = pend.filter((i) => i.fecha === hoy);

  const linea = (i, extra) => ({
    texto: `• ${i.numero || "s/n"} — ${i.cliente || ""}${i.equipo ? " · " + i.equipo : ""} · ${fmt(i.fecha)}${extra ? " · " + extra : ""}${i.notas ? "\n    Notas: " + i.notas : ""}`,
    html: `<li><b>${esc(i.numero || "s/n")} — ${esc(i.cliente)}</b>${i.equipo ? " · " + esc(i.equipo) : ""} · ${fmt(i.fecha)}${extra ? " · <i>" + esc(extra) + "</i>" : ""}${i.notas ? `<br><span style="color:#555">Notas: ${esc(i.notas)}</span>` : ""}</li>`,
  });
  const extraV = (i) => (validDate(i.seguir) ? `recordatorio del ${fmt(i.seguir)}` : `hace ${bizSince(i.fecha, hoy)} días hábiles`);

  const secV = vencidos.map((i) => linea(i, extraV(i)));
  const secH = paraHoy.map((i) => linea(i));
  const asunto = `Donna · Seguimientos del ${fmt(hoy)} · ${vencidos.length} vencidos, ${paraHoy.length} para hoy`;

  const texto = [
    `Seguimientos vencidos (${vencidos.length})`,
    ...(secV.length ? secV.map((l) => l.texto) : ["Ninguno."]),
    "",
    `Para hoy (${paraHoy.length})`,
    ...(secH.length ? secH.map((l) => l.texto) : ["Nada agendado para hoy."]),
    "",
    `Pendientes en total: ${pend.length}`,
  ].join("\n");

  const html = `<div style="font-family:Arial,sans-serif;font-size:14px">
<h3>📞 Seguimientos vencidos (${vencidos.length})</h3>${secV.length ? `<ul>${secV.map((l) => l.html).join("")}</ul>` : "<p>Ninguno.</p>"}
<h3>📌 Para hoy (${paraHoy.length})</h3>${secH.length ? `<ul>${secH.map((l) => l.html).join("")}</ul>` : "<p>Nada agendado para hoy.</p>"}
<p style="color:#777">Pendientes en total: ${pend.length}</p></div>`;

  return { asunto, texto, html, vencidos: vencidos.length, paraHoy: paraHoy.length };
}

export default async () => {
  const key = process.env.RESEND_API_KEY;
  const para = process.env.RESUMEN_PARA;
  const de = process.env.RESUMEN_DE || "Donna <onboarding@resend.dev>";
  if (!key || !para) { console.log("Resumen de seguimientos: faltan RESEND_API_KEY o RESUMEN_PARA, no se envía."); return; }

  const hoy = todayISO();
  if (isWE(hoy)) return;

  const store = getStore({ name: "certis-data", consistency: "strong" });
  const data = (await store.get("items", { type: "json" })) || {};
  const r = armarResumen(data, hoy);

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: de, to: [para], subject: r.asunto, text: r.texto, html: r.html }),
  });
  console.log(`Resumen de seguimientos ${hoy}: ${r.vencidos} vencidos, ${r.paraHoy} para hoy. Envío: ${res.status}`);
};

// Lunes a viernes 10:30 UTC = 7:30 en Argentina
export const config = { schedule: "30 10 * * 1-5" };
