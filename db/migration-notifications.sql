-- Journal des messages WhatsApp (évite les doublons et permet de voir les échecs). Simple ajout.
CREATE TABLE IF NOT EXISTS notifications (
  id bigserial PRIMARY KEY,
  rsvp_id bigint NOT NULL REFERENCES rsvps(id) ON DELETE CASCADE,
  kind text NOT NULL,
  key text NOT NULL,
  ok boolean,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rsvp_id, kind, key)
);
CREATE INDEX IF NOT EXISTS notifications_rsvp_idx ON notifications (rsvp_id, id DESC);
