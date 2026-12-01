import { neon } from "@neondatabase/serverless";
import crypto from "node:crypto";

const sql = neon(process.env.DATABASE_URL);
const reply = (res, code, data) => { res.status(code); res.setHeader("Cache-Control", "no-store"); res.json(data); };
const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const same = (a, b) => {
  const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
const isAdmin = (req) => !!process.env.ADMIN_KEY && same(req.query?.k || "", process.env.ADMIN_KEY);

// Stock par type de ticket. total = null : quantité illimitée. Un ticket consommé = une personne (champ guests).
async function readStock() {
  const rows = await sql`
    SELECT s.ticket, s.price, s.total,
           COALESCE((SELECT SUM(r.guests) FROM rsvps r WHERE r.status = 'yes' AND r.ticket = s.ticket), 0)::int AS sold
    FROM ticket_stock s ORDER BY s.price`;
  return rows.map((s) => {
    const limited = s.total !== null && s.total !== undefined;
    const available = limited ? Math.max(0, s.total - s.sold) : null;
    return { ticket: s.ticket, price: s.price, total: limited ? s.total : null, sold: s.sold, available, soldOut: limited && available === 0 };
  });
}

export default async function handler(req, res) {
  try {
    if (req.method === "GET") {
      // Public : disponibilité des tickets (aucune donnée personnelle) : /api/rsvp?stock=1
      if (req.query?.stock) {
        const tickets = (await readStock()).map(({ ticket, price, available, soldOut }) => ({ ticket, price, available, soldOut }));
        return reply(res, 200, { tickets });
      }
      // Liste privée pour les organisateurs : /api/rsvp?k=CLÉ
      if (!isAdmin(req)) return reply(res, 401, { error: "Accès refusé" });
      const rows = await sql`SELECT id, name, phone, status, ticket, guests, note, created_at, updated_at FROM rsvps ORDER BY updated_at DESC LIMIT 2000`;
      return reply(res, 200, { rows, stock: await readStock() });
    }

    const origin = req.headers.origin;
    const checkOrigin = () => {
      if (!origin) return true;
      try { return new URL(origin).host === req.headers.host; } catch { return false; }
    };
    const body = () => typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});

    // Organisateurs : fixer le nombre total de tickets d'un type (vide = illimité) : PATCH /api/rsvp?k=CLÉ
    if (req.method === "PATCH") {
      if (!isAdmin(req)) return reply(res, 401, { error: "Accès refusé" });
      if (!checkOrigin()) return reply(res, 403, { error: "Origine refusée" });
      const b = body();
      if (b.ticket !== "fille" && b.ticket !== "garcon") return reply(res, 400, { error: "Type de ticket inconnu." });
      let total = null;
      if (b.total !== null && b.total !== undefined && String(b.total).trim() !== "") {
        total = Number(b.total);
        if (!Number.isInteger(total) || total < 0 || total > 100000) return reply(res, 400, { error: "Indiquez un nombre entier positif (ou laissez vide pour illimité)." });
      }
      await sql`UPDATE ticket_stock SET total = ${total}, updated_at = now() WHERE ticket = ${b.ticket}`;
      return reply(res, 200, { ok: true, stock: await readStock() });
    }

    if (req.method !== "POST") return reply(res, 405, { error: "Méthode refusée" });
    if (!checkOrigin()) return reply(res, 403, { error: "Origine refusée" });
    const b = body();
    if (b.website) return reply(res, 200, { ok: true }); // champ piège anti-robots

    // --- Validation ---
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

    // --- Enregistrement en une seule requête, avec contrôle du stock (pas de survente) ---
    // Un même numéro ne compte qu'une fois : une nouvelle réponse remplace la précédente (ses tickets sont libérés).
    const saved = await sql`
      WITH stock AS (SELECT total FROM ticket_stock WHERE ticket = ${ticket}),
           used  AS (SELECT COALESCE(SUM(guests), 0) AS n FROM rsvps WHERE status = 'yes' AND ticket = ${ticket} AND phone <> ${phone})
      INSERT INTO rsvps (name, phone, status, ticket, guests, note)
      SELECT ${name}, ${phone}, ${status}, ${ticket}, ${guests}::int, ${note}
      WHERE ${status} = 'no'
         OR (SELECT total FROM stock) IS NULL
         OR (SELECT n FROM used) + ${guests}::int <= (SELECT total FROM stock)
      ON CONFLICT (phone) DO UPDATE
        SET name = EXCLUDED.name, status = EXCLUDED.status, ticket = EXCLUDED.ticket,
            guests = EXCLUDED.guests, note = EXCLUDED.note, updated_at = now()
      RETURNING id`;
    if (saved.length === 0) {
      const left = (await readStock()).find((s) => s.ticket === ticket);
      const n = left?.available ?? 0;
      return reply(res, 409, {
        error: n > 0 ? `Il ne reste que ${n} ticket${n > 1 ? "s" : ""} de ce type. Réduisez le nombre de personnes.` : "Ce ticket n’est plus disponible.",
        available: n,
      });
    }
    return reply(res, 200, { ok: true });
  } catch (e) {
    console.error("rsvp error", e);
    return reply(res, 500, { error: "Une erreur est survenue, réessayez." });
  }
}
