-- Stock de tickets (deja applique sur la base Neon "white-party-rsvp" le 01/12/2026).
-- total NULL = quantite illimitee. Un ticket consomme = une personne (colonne guests de rsvps).
CREATE TABLE IF NOT EXISTS ticket_stock (
  ticket text PRIMARY KEY CHECK (ticket IN ('fille','garcon')),
  price integer NOT NULL,
  total integer CHECK (total IS NULL OR total >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ticket_stock (ticket, price, total) VALUES ('fille', 5000, NULL), ('garcon', 10000, NULL) ON CONFLICT (ticket) DO NOTHING;
