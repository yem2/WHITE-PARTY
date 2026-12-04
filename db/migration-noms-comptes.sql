-- Nom du titulaire affiché à côté de chaque numéro de paiement. Simple ajout.
ALTER TABLE event_settings
  ADD COLUMN IF NOT EXISTS pay_orange_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pay_mtn_name text NOT NULL DEFAULT '';
