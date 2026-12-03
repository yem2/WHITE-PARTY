-- Nom du titulaire de chaque compte Orange Money / MTN MoMo (affiché après le numéro).
ALTER TABLE event_settings
  ADD COLUMN IF NOT EXISTS pay_orange_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pay_mtn_name text NOT NULL DEFAULT '';
