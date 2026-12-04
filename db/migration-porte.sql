-- Contrôle à l'entrée : nombre de personnes entrées + historique. Simple ajout.
ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS entered integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS last_entry_at timestamptz;
CREATE TABLE IF NOT EXISTS door_log (
  id bigserial PRIMARY KEY,
  rsvp_id bigint NOT NULL REFERENCES rsvps(id) ON DELETE CASCADE,
  delta integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
