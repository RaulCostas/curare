-- Agrega campos de detalle para Alergia a Anestésicos y Alergia a Medicamentos / Drogas en ficha_medica
ALTER TABLE ficha_medica
    ADD COLUMN IF NOT EXISTS alergia_anestesicos_detalle TEXT NULL,
    ADD COLUMN IF NOT EXISTS alergias_drogas_detalle TEXT NULL;
