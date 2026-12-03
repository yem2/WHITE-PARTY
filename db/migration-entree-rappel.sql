-- Entrée (scan des tickets) + rappel avant expiration. Aucune donnée modifiée.
ALTER TABLE rsvps
  ADD COLUMN IF NOT EXISTS checked_in int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS checked_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
