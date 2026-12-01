-- Tabla para almacenar el Odontograma general por paciente
CREATE TABLE IF NOT EXISTS odontograma (
    id SERIAL PRIMARY KEY,
    paciente_id INTEGER NOT NULL UNIQUE REFERENCES pacientes(id) ON DELETE CASCADE,
    datos JSONB NOT NULL DEFAULT '{}'::jsonb,
    observaciones TEXT,
    mostrar_temporal BOOLEAN NOT NULL DEFAULT FALSE,
    "idUsuario" INTEGER REFERENCES "user"(id) ON DELETE SET NULL,
    "createdAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_odontograma_paciente_id ON odontograma(paciente_id);
CREATE INDEX IF NOT EXISTS idx_odontograma_id_usuario ON odontograma("idUsuario");
