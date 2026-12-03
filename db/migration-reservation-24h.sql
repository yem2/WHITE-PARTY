-- Ajouts simples (aucune donnée supprimée ni modifiée) pour la réservation de 24 h et les infos de paiement.
ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS hold_until timestamptz;
ALTER TABLE event_settings
  ADD COLUMN IF NOT EXISTS pay_orange text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pay_mtn text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS wa_number text NOT NULL DEFAULT '';
