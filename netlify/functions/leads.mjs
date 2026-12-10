// Salida de SOLO LECTURA de los leads de Donna, para que Claude pueda revisar seguimientos.
// - Solo acepta GET. No escribe ni borra nada.
// - Requiere el token de la variable de entorno DONNA_READ_TOKEN (distinto del PIN).
//   Se envía como header "Authorization: Bearer <token>" o como ?token=<token>.
// - Si la variable no está cargada, responde 404 (cerrado por defecto).
import { getStore } from "@netlify/blobs";
import { timingSafeEqual } from "node:crypto";

const TZ = "America/Argentina/Cordoba";

const safeEq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

// Fechas como "YYYY-MM-DD", igual que en la app
const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const addDays = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isWE = (s) => { const g = new Date(s + "T12:00:00Z").getUTCDay(); return g === 0 || g === 6; };
const addBiz = (s, n) => { let d = s; while (n > 0) { d = addDays(d, 1); if (!isWE(d)) n--; } return d; };
const bizSince = (s, hoy) => { let n = 0, d = s; while (d < hoy) { d = addDays(d, 1); if (!isWE(d)) n++; } return n; };
const validDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

export default async (req) => {
  const token = process.env.DONNA_READ_TOKEN;
  if (!token) return json({ error: "not found" }, 404);
  if (req.method !== "GET") return json({ error: "solo lectura" }, 405);

  const url = new URL(req.url);
  const auth = req.headers.get("authorization") || "";
  const given = auth.startsWith("Bearer ") ? auth.slice(7) : url.searchParams.get("token") || "";
  if (!safeEq(given, token)) return json({ error: "token" }, 401);

  const store = getStore({ name: "certis-data", consistency: "strong" });
  const data = (await store.get("items", { type: "json" })) || {};
  const hoy = todayISO();

  const leads = Object.values(data)
    .filter((i) => i && !i.borrado)
    .map((i) => {
      const out = {
        id: i.id,
        cliente: i.cliente || "",
        presupuesto: i.numero || "",
        equipo: i.equipo || "",
        fecha: i.fecha || "",
        estado: i.status || "pendiente",
        notas: i.notas || "",
        proximo_seguimiento: i.seguir || null,
        creado: i.creado || null,
        actualizado: i.upd ? new Date(i.upd).toISOString() : null,
      };
      if (out.estado === "pendiente" && validDate(out.fecha)) {
        // misma regla que la agenda de Donna: 3 días hábiles desde la fecha, o la fecha de recordatorio
        out.seguimiento_desde = validDate(i.seguir) ? i.seguir : addBiz(out.fecha, 3);
        out.dias_habiles = bizSince(out.fecha, hoy);
        out.seguimiento_vencido = out.fecha < hoy && out.seguimiento_desde <= hoy;
      }
      return out;
    })
    .sort((a, b) => (a.fecha || "").localeCompare(b.fecha || ""));

  const pend = leads.filter((l) => l.estado === "pendiente");
  return json({
    generado: new Date().toISOString(),
    hoy,
    resumen: {
      total: leads.length,
      pendientes: pend.length,
      hechos: leads.filter((l) => l.estado === "hecho").length,
      cancelados: leads.filter((l) => l.estado === "cancelado").length,
      seguimientos_vencidos: pend.filter((l) => l.seguimiento_vencido).length,
      para_hoy: pend.filter((l) => l.fecha === hoy).length,
    },
    leads,
  });
};

export const config = { path: "/api/leads" };
