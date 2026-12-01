import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Odontograma } from './entities/odontograma.entity';
import { UpsertOdontogramaDto } from './dto/upsert-odontograma.dto';

@Injectable()
export class OdontogramaService implements OnModuleInit {
    constructor(
        @InjectRepository(Odontograma)
        private readonly repo: Repository<Odontograma>,
        private readonly dataSource: DataSource,
    ) {}

    async onModuleInit() {
        try {
            await this.dataSource.query(`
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
            `);

            // Migración automática segura si la tabla existía con nombres previos
            await this.dataSource.query(`
                DO $$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'odontograma' AND column_name = 'created_at'
                    ) THEN
                        ALTER TABLE odontograma RENAME COLUMN created_at TO "createdAt";
                    END IF;

                    IF EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'odontograma' AND column_name = 'updated_at'
                    ) THEN
                        ALTER TABLE odontograma RENAME COLUMN updated_at TO "updatedAt";
                    END IF;

                    IF EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'odontograma' AND column_name = 'updatedAt' AND data_type = 'timestamp without time zone'
                    ) THEN
                        ALTER TABLE odontograma
                            ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ USING "createdAt" AT TIME ZONE 'UTC',
                            ALTER COLUMN "updatedAt" TYPE TIMESTAMPTZ USING "updatedAt" AT TIME ZONE 'UTC';
                    END IF;

                    IF NOT EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'odontograma' AND column_name = 'idUsuario'
                    ) THEN
                        ALTER TABLE odontograma ADD COLUMN "idUsuario" INTEGER REFERENCES "user"(id) ON DELETE SET NULL;
                    END IF;

                    IF EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'odontograma' AND column_name = 'updated_by'
                    ) THEN
                        ALTER TABLE odontograma DROP COLUMN updated_by;
                    END IF;
                END $$;
            `);
        } catch (err) {
            console.error('[OdontogramaService] Error asegurando tabla odontograma:', err);
        }
    }

    async findByPaciente(pacienteId: number) {
        const record = await this.repo.findOne({
            where: { pacienteId },
            relations: ['usuario'],
        });

        if (!record) {
            return {
                id: null,
                pacienteId,
                datos: {},
                observaciones: '',
                mostrarTemporal: false,
                idUsuario: null,
                usuario: null,
                createdAt: null,
                updatedAt: null,
            };
        }

        return {
            ...record,
            usuario: record.usuario
                ? { id: record.usuario.id, name: record.usuario.name, email: record.usuario.email }
                : null,
        };
    }

    async upsert(pacienteId: number, dto: UpsertOdontogramaDto) {
        let record = await this.repo.findOne({
            where: { pacienteId },
        });

        if (!record) {
            record = this.repo.create({
                pacienteId,
                datos: dto.datos || {},
                observaciones: dto.observaciones ?? '',
                mostrarTemporal: Boolean(dto.mostrarTemporal),
                idUsuario: dto.idUsuario ? Number(dto.idUsuario) : null,
            });
        } else {
            if (dto.datos !== undefined) record.datos = dto.datos;
            if (dto.observaciones !== undefined) record.observaciones = dto.observaciones;
            if (dto.mostrarTemporal !== undefined) record.mostrarTemporal = Boolean(dto.mostrarTemporal);
            if (dto.idUsuario !== undefined) record.idUsuario = dto.idUsuario ? Number(dto.idUsuario) : null;
        }

        await this.repo.save(record);
        return this.findByPaciente(pacienteId);
    }
}
