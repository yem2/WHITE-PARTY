import { neon } from "@neondatabase/serverless";
import crypto from "node:crypto";

const sql = neon(process.env.DATABASE_URL);
const reply = (res, code, data) => { res.status(code); res.setHeader("Cache-Control", "no-store"); res.json(data); };
const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const same = (a, b) => {
  const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

export default async function handler(req, res) {
  try {
    // Liste privée pour les organisateurs : /api/rsvp?k=CLÉ
    if (req.method === "GET") {
      if (!process.env.ADMIN_KEY || !same(req.query.k || "", process.env.ADMIN_KEY)) return reply(res, 401, { error: "Accès refusé" });
      const rows = await sql`SELECT id, name, phone, status, ticket, guests, note, created_at, updated_at FROM rsvps ORDER BY updated_at DESC LIMIT 2000`;
      return reply(res, 200, { rows });
    }
    if (req.method !== "POST") return reply(res, 405, { error: "Méthode refusée" });

    const origin = req.headers.origin;
    if (origin) {
      let ok = false;
      try { ok = new URL(origin).host === req.headers.host; } catch { ok = false; }
      if (!ok) return reply(res, 403, { error: "Origine refusée" });
    }
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    if (b.website) return reply(res, 200, { ok: true }); // champ piège anti-robots

    // --- Suite reconstruite (voir LISEZMOI.txt) : validation puis enregistrement ---
    const name = clean(b.name, 80);
    const phone = String(b.phone ?? "").replace(/\D/g, "").slice(0, 20);
    const status = b.status === "yes" ? "yes" : b.status === "no" ? "no" : "";
    const ticket = status === "yes" && (b.ticket === "fille" || b.ticket === "garcon") ? b.ticket : "";
    const guests = status === "yes" ? Math.min(10, Math.max(1, parseInt(b.guests, 10) || 1)) : 1;
    const note = clean(b.note, 300);

    if (name.length < 2) return reply(res, 400, { error: "Indiquez votre nom." });
    if (phone.length < 8) return reply(res, 400, { error: "Indiquez un numéro de téléphone valide." });
    if (!status) return reply(res, 400, { error: "Choisissez si vous venez ou non." });
    if (status === "yes" && !ticket) return reply(res, 400, { error: "Choisissez votre type de ticket." });

    // Un même numéro ne compte qu'une fois : une nouvelle réponse met à jour la précédente.
    await sql`
      INSERT INTO rsvps (name, phone, status, ticket, guests, note)
      VALUES (${name}, ${phone}, ${status}, ${ticket}, ${guests}, ${note})
      ON CONFLICT (phone) DO UPDATE
        SET name = EXCLUDED.name, status = EXCLUDED.status, ticket = EXCLUDED.ticket,
            guests = EXCLUDED.guests, note = EXCLUDED.note, updated_at = now()`;
    return reply(res, 200, { ok: true });
  } catch (e) {
    console.error("rsvp error", e);
    return reply(res, 500, { error: "Une erreur est survenue, réessayez." });
  }
}
