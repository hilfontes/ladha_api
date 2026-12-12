-- UC-A01 — isenção temporária do 2FA por administrador (concedida por um Super Admin).
-- Aditiva: três colunas opcionais; nenhum administrador fica isento.
ALTER TABLE "admin_users"
  ADD COLUMN "two_factor_exempt_until" TIMESTAMPTZ(3),
  ADD COLUMN "two_factor_exempt_reason" VARCHAR(300),
  ADD COLUMN "two_factor_exempt_by_name" VARCHAR(150);
