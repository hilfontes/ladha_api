-- UC-01 — classificação clínica do doente (dado de saúde, RN-09).
-- Aditiva: tipo novo e coluna opcional; os associados existentes ficam "não indicada".
CREATE TYPE "ClinicalSeverity" AS ENUM ('SEVERE', 'MODERATE', 'MILD');

ALTER TABLE "members" ADD COLUMN "clinical_severity" "ClinicalSeverity";
