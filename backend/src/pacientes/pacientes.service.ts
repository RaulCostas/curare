import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike } from 'typeorm';
import { Paciente } from './entities/paciente.entity';
import { CreatePacienteDto } from './dto/create-paciente.dto';
import { UpdatePacienteDto } from './dto/update-paciente.dto';
import { PacienteMusica } from './entities/paciente-musica.entity';
import { PacienteTelevision } from './entities/paciente-television.entity';

@Injectable()
export class PacientesService {
    constructor(
        @InjectRepository(Paciente)
        private pacientesRepository: Repository<Paciente>,
        @InjectRepository(PacienteMusica)
        private pacienteMusicaRepository: Repository<PacienteMusica>,
        @InjectRepository(PacienteTelevision)
        private pacienteTelevisionRepository: Repository<PacienteTelevision>,
    ) { }

    private async findDuplicatePaciente(
        nombre: string,
        paterno: string,
        materno: string,
        fechaNacimiento: string,
        excludeId?: number,
    ): Promise<Paciente | null> {
        const qb = this.pacientesRepository.createQueryBuilder('paciente')
            .where("LOWER(TRIM(COALESCE(paciente.nombre, ''))) = LOWER(TRIM(:nombre))", { nombre: nombre ?? '' })
            .andWhere("LOWER(TRIM(COALESCE(paciente.paterno, ''))) = LOWER(TRIM(:paterno))", { paterno: paterno ?? '' })
            .andWhere("LOWER(TRIM(COALESCE(paciente.materno, ''))) = LOWER(TRIM(:materno))", { materno: materno ?? '' })
            .andWhere('paciente.fecha_nacimiento = :fechaNacimiento', { fechaNacimiento });

        if (excludeId !== undefined) {
            qb.andWhere('paciente.id != :excludeId', { excludeId });
        }

        return qb.getOne();
    }

    async create(createPacienteDto: CreatePacienteDto): Promise<Paciente> {
        console.log('Creating Paciente with DTO:', createPacienteDto);

        const materno = createPacienteDto.materno ?? '';

        // Verificar duplicados por Nombre + Paterno + Materno + Fecha Nacimiento
        const existingPaciente = await this.findDuplicatePaciente(
            createPacienteDto.nombre,
            createPacienteDto.paterno,
            materno,
            createPacienteDto.fecha_nacimiento,
        );

        if (existingPaciente) {
            throw new ConflictException('Ya existe un paciente con el mismo nombre y fecha de nacimiento registrado en el sistema.');
        }

        const paciente = this.pacientesRepository.create({
            ...createPacienteDto,
            materno,
        });
        return await this.pacientesRepository.save(paciente);
    }

    async findAll(page: number = 1, limit: number = 10, search: string = '', mesCumpleanos?: number): Promise<{ data: Paciente[], total: number, page: number, limit: number, totalPages: number }> {
        const skip = (page - 1) * limit;

        const queryBuilder = this.pacientesRepository.createQueryBuilder('paciente');

        // Include relations that were eager
        queryBuilder.leftJoinAndSelect('paciente.categoria', 'categoria');
        queryBuilder.leftJoinAndSelect('paciente.fichaMedica', 'fichaMedica');

        if (search && search.trim()) {
            const trimmed = search.trim();
            const searchPattern = `%${trimmed}%`;
            const searchExact = trimmed;
            const searchPrefix = `${trimmed}%`;
            const words = trimmed.split(/\s+/).filter(Boolean);

            const params: Record<string, any> = {
                searchPattern,
                searchExact,
                searchPrefix,
                firstWord: words[0],
                firstWordPrefix: `${words[0]}%`,
                firstWordPattern: `%${words[0]}%`,
            };

            let whereCondition = "(paciente.paterno ILIKE :searchPattern OR paciente.materno ILIKE :searchPattern OR paciente.nombre ILIKE :searchPattern OR CONCAT(COALESCE(paciente.paterno, ''), ' ', COALESCE(paciente.materno, ''), ' ', COALESCE(paciente.nombre, '')) ILIKE :searchPattern OR CONCAT(COALESCE(paciente.nombre, ''), ' ', COALESCE(paciente.paterno, ''), ' ', COALESCE(paciente.materno, '')) ILIKE :searchPattern)";

            if (words.length > 1) {
                const wordConds = words.map((w, idx) => {
                    params[`word_${idx}`] = `%${w}%`;
                    return `(paciente.paterno ILIKE :word_${idx} OR paciente.materno ILIKE :word_${idx} OR paciente.nombre ILIKE :word_${idx})`;
                }).join(' AND ');

                whereCondition = `(${whereCondition} OR (${wordConds}))`;
            }

            queryBuilder.where(whereCondition, params);

            queryBuilder.addSelect(
                `CASE 
                    WHEN LOWER(COALESCE(paciente.paterno, '')) = LOWER(:firstWord) THEN 1
                    WHEN LOWER(COALESCE(paciente.paterno, '')) LIKE LOWER(:firstWordPrefix) THEN 2
                    WHEN LOWER(COALESCE(paciente.paterno, '')) LIKE LOWER(:firstWordPattern) THEN 3
                    WHEN LOWER(COALESCE(paciente.materno, '')) = LOWER(:firstWord) THEN 4
                    WHEN LOWER(COALESCE(paciente.materno, '')) LIKE LOWER(:firstWordPrefix) THEN 5
                    WHEN LOWER(COALESCE(paciente.materno, '')) LIKE LOWER(:firstWordPattern) THEN 6
                    WHEN LOWER(COALESCE(paciente.nombre, '')) = LOWER(:firstWord) THEN 7
                    WHEN LOWER(COALESCE(paciente.nombre, '')) LIKE LOWER(:firstWordPrefix) THEN 8
                    WHEN LOWER(COALESCE(paciente.nombre, '')) LIKE LOWER(:firstWordPattern) THEN 9
                    ELSE 10
                END`,
                'search_priority'
            );

            queryBuilder
                .orderBy('search_priority', 'ASC')
                .addOrderBy('paciente.paterno', 'ASC')
                .addOrderBy('paciente.materno', 'ASC')
                .addOrderBy('paciente.nombre', 'ASC');
        } else {
            queryBuilder
                .orderBy('paciente.paterno', 'ASC')
                .addOrderBy('paciente.materno', 'ASC')
                .addOrderBy('paciente.nombre', 'ASC');
        }

        if (mesCumpleanos) {
            queryBuilder.andWhere("EXTRACT(MONTH FROM paciente.fecha_nacimiento) = :mesCumpleanos", { mesCumpleanos });
        }

        queryBuilder
            .skip(skip)
            .take(limit);

        const [data, total] = await queryBuilder.getManyAndCount();

        // Check if each patient has a signature
        for (const paciente of data) {
            const firmas = await this.pacientesRepository.manager.query(
                `SELECT id FROM firmas_digitales WHERE "tipoDocumento" = 'paciente' AND "documentoId" = $1 LIMIT 1`,
                [paciente.id]
            );
            (paciente as any).tieneFirma = firmas.length > 0;
        }

        return {
            data,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        };
    }

    async findOne(id: number): Promise<Paciente> {
        const paciente = await this.pacientesRepository.findOne({ where: { id } });
        if (!paciente) {
            throw new Error('Paciente not found');
        }
        return paciente;
    }

    async update(id: number, updatePacienteDto: UpdatePacienteDto): Promise<Paciente> {
        console.log(`Updating Paciente ${id} with DTO:`, updatePacienteDto);

        const paciente = await this.findOne(id);
        if (!paciente) {
            throw new NotFoundException(`Paciente #${id} not found`);
        }

        // Si estamos actualizando datos personales, verificamos que no colisione con otro paciente
        if (
            updatePacienteDto.nombre !== undefined ||
            updatePacienteDto.paterno !== undefined ||
            updatePacienteDto.materno !== undefined ||
            updatePacienteDto.fecha_nacimiento !== undefined
        ) {
            const nextNombre = updatePacienteDto.nombre ?? paciente.nombre;
            const nextPaterno = updatePacienteDto.paterno ?? paciente.paterno;
            const nextMaterno = updatePacienteDto.materno !== undefined
                ? (updatePacienteDto.materno ?? '')
                : (paciente.materno ?? '');
            const nextFechaNacimiento = updatePacienteDto.fecha_nacimiento ?? paciente.fecha_nacimiento;

            const existingPaciente = await this.findDuplicatePaciente(
                nextNombre,
                nextPaterno,
                nextMaterno,
                nextFechaNacimiento,
                id,
            );

            // Si existe otro paciente (diferente ID) con los mismos datos
            if (existingPaciente) {
                throw new ConflictException('Ya existe otro paciente con el mismo nombre y fecha de nacimiento registrado en el sistema.');
            }
        }

        const normalizedUpdateDto: UpdatePacienteDto = {
            ...updatePacienteDto,
            ...(updatePacienteDto.materno !== undefined ? { materno: updatePacienteDto.materno ?? '' } : {}),
        };

        // Merge main patient data
        this.pacientesRepository.merge(paciente, normalizedUpdateDto);

        // Handle nested FichaMedica manually if needed
        if (updatePacienteDto.fichaMedica) {
            if (!paciente.fichaMedica) {
                paciente.fichaMedica = updatePacienteDto.fichaMedica as any;
            } else {
                Object.assign(paciente.fichaMedica, updatePacienteDto.fichaMedica);
            }
        }

        return await this.pacientesRepository.save(paciente);
    }

    async remove(id: number): Promise<void> {
        await this.pacientesRepository.delete(id);
    }

    async updateFechaFelicitacion(id: number, date: Date = new Date()): Promise<void> {
        await this.pacientesRepository.update(id, {
            fecha_felicitacion_cumpleanos: date
        });
    }

    async getDashboardStats(): Promise<{ totalPacientes: number, birthdayPacientes: any[] }> {
        const totalPacientes = await this.pacientesRepository.count();

        // Get today's date parts
        const today = new Date();
        const month = today.getMonth() + 1; // JS months are 0-indexed
        const day = today.getDate();
        const currentYear = today.getFullYear();

        // Query for patients with birthday today
        const birthdayPacientes = await this.pacientesRepository
            .createQueryBuilder('paciente')
            .where('EXTRACT(MONTH FROM paciente.fecha_nacimiento) = :month', { month })
            .andWhere('EXTRACT(DAY FROM paciente.fecha_nacimiento) = :day', { day })
            .andWhere("paciente.estado = 'activo'")
            .getMany();

        const formattedBirthdayPacientes = birthdayPacientes.map(p => {
            let felicitacionEnviada = false;
            if (p.fecha_felicitacion_cumpleanos) {
                const envioYear = new Date(p.fecha_felicitacion_cumpleanos).getFullYear();
                if (envioYear === currentYear) {
                    felicitacionEnviada = true;
                }
            }
            return {
                ...p,
                felicitacion_enviada: felicitacionEnviada
            };
        });

        return {
            totalPacientes,
            birthdayPacientes: formattedBirthdayPacientes
        };
    }

    async findByCelular(celular: string): Promise<Paciente | null> {
        // 1. Try strict match first
        let paciente = await this.pacientesRepository.findOne({ where: { celular } });
        if (paciente) return paciente;

        // 2. Try fuzzy match (Digits only equality on celular or telefono)
        const cleanCelular = celular.replace(/[^0-9]/g, '');
        if (!cleanCelular) return null; // Avoid searching empty string

        try {
            paciente = await this.pacientesRepository.createQueryBuilder('p')
                .where("REGEXP_REPLACE(COALESCE(p.celular, ''), '[^0-9]', '', 'g') = :cleanCelular", { cleanCelular })
                .orWhere("REGEXP_REPLACE(COALESCE(p.telefono, ''), '[^0-9]', '', 'g') = :cleanCelular", { cleanCelular })
                .getOne();

            if (!paciente && cleanCelular.length >= 8) {
                const last8 = cleanCelular.slice(-8);
                paciente = await this.pacientesRepository.createQueryBuilder('p')
                    .where("RIGHT(REGEXP_REPLACE(COALESCE(p.celular, ''), '[^0-9]', '', 'g'), 8) = :last8", { last8 })
                    .orWhere("RIGHT(REGEXP_REPLACE(COALESCE(p.telefono, ''), '[^0-9]', '', 'g'), 8) = :last8", { last8 })
                    .getOne();
            }
        } catch (e) {
            console.error('Error in fuzzy search:', e);
        }

        return paciente || null;
    }

    async findAllByCelular(celular: string): Promise<Paciente[]> {
        const cleanCelular = (celular || '').replace(/[^0-9]/g, '');
        if (!cleanCelular || cleanCelular.length < 7) return [];

        try {
            const qb = this.pacientesRepository.createQueryBuilder('p')
                .where("REGEXP_REPLACE(COALESCE(p.celular, ''), '[^0-9]', '', 'g') = :cleanCelular", { cleanCelular })
                .orWhere("REGEXP_REPLACE(COALESCE(p.telefono, ''), '[^0-9]', '', 'g') = :cleanCelular", { cleanCelular });

            if (cleanCelular.length >= 8) {
                const last8 = cleanCelular.slice(-8);
                qb.orWhere("(LENGTH(REGEXP_REPLACE(COALESCE(p.celular, ''), '[^0-9]', '', 'g')) >= 8 AND RIGHT(REGEXP_REPLACE(COALESCE(p.celular, ''), '[^0-9]', '', 'g'), 8) = :last8)", { last8 })
                  .orWhere("(LENGTH(REGEXP_REPLACE(COALESCE(p.telefono, ''), '[^0-9]', '', 'g')) >= 8 AND RIGHT(REGEXP_REPLACE(COALESCE(p.telefono, ''), '[^0-9]', '', 'g'), 8) = :last8)", { last8 });
            }

            return await qb.orderBy('p.id', 'ASC').getMany();
        } catch (e) {
            console.error('Error in findAllByCelular:', e);
            return [];
        }
    }

    async findPendientes(tab: 'agendados' | 'no_agendados', doctorId?: number, especialidadId?: number) {
        const today = new Date().toISOString().split('T')[0];

        // Extra filters for doctor/especialidad applied on the pending presupuesto
        const doctorFilter = doctorId ? `AND lhc."doctorId" = ${doctorId}` : '';
        const especialidadFilter = especialidadId ? `AND lhc."especialidadId" = ${especialidadId}` : '';

        // Tab condition: future appointment existence
        const tabCondition = tab === 'agendados'
            ? `EXISTS (SELECT 1 FROM agenda a WHERE a."pacienteId" = p.id AND a.fecha >= '${today}')`
            : `NOT EXISTS (SELECT 1 FROM agenda a WHERE a."pacienteId" = p.id AND a.fecha >= '${today}')`;

        console.log(`FindPendientes: Tab=${tab}, Date=${today}, Doctor=${doctorId}, Spec=${especialidadId}`);

        // KEY LOGIC:
        // A presupuesto is "pending" only if its LAST HC record has estadoPresupuesto='no terminado'.
        // Intermediate records with 'no terminado' do NOT count if the final record closed them.
        // We use DISTINCT ON (pacienteId, proformaId) ordered by fecha DESC to get the last record per proforma.
        const query = `
            WITH last_hc_per_presupuesto AS (
                -- For each patient+proforma, get only its most recent HC record
                SELECT DISTINCT ON (hc."pacienteId", hc."proformaId")
                    hc."pacienteId",
                    hc."proformaId",
                    hc.id         AS hc_id,
                    hc."estadoPresupuesto",
                    hc."estadoTratamiento",
                    hc."doctorId",
                    COALESCE(a_dir."idEspecialidad", a_pd."idEspecialidad", hc."especialidadId") AS "especialidadId",
                    hc.tratamiento,
                    hc.fecha
                FROM historia_clinica hc
                LEFT JOIN arancel a_dir ON a_dir.id = hc."arancelId"
                LEFT JOIN proforma_detalle pd ON pd.id = hc."proformaDetalleId"
                LEFT JOIN arancel a_pd ON a_pd.id = pd."arancelId"
                WHERE hc."proformaId" IS NOT NULL
                ORDER BY hc."pacienteId", hc."proformaId", hc.fecha DESC, hc.id DESC
            ),
            patient_latest_pending AS (
                -- Among those last records, keep only presupuestos still 'no terminado'
                -- and rank them per patient by most recent date
                SELECT
                    lhc."pacienteId",
                    lhc."proformaId",
                    lhc."doctorId",
                    lhc."especialidadId",
                    lhc.tratamiento,
                    lhc.fecha       AS hc_fecha,
                    pr.numero       AS numero_presupuesto,
                    ROW_NUMBER() OVER (
                        PARTITION BY lhc."pacienteId"
                        ORDER BY lhc.fecha DESC
                    ) AS rn
                FROM last_hc_per_presupuesto lhc
                LEFT JOIN proformas pr ON pr.id = lhc."proformaId"
                WHERE lhc."estadoPresupuesto" = 'no terminado'
                  ${doctorFilter}
                  ${especialidadFilter}
            )
            SELECT
                p.id, p.nombre, p.paterno, p.materno, p.celular,
                -- ultima_cita: max between last agenda and last HC date
                GREATEST(
                    (SELECT a.fecha FROM agenda a
                     WHERE a."pacienteId" = p.id ORDER BY a.fecha DESC LIMIT 1),
                    (SELECT hc.fecha FROM historia_clinica hc
                     WHERE hc."pacienteId" = p.id ORDER BY hc.fecha DESC LIMIT 1)
                ) AS ultima_cita,
                plp.numero_presupuesto,
                (SELECT CONCAT(d.nombre, ' ', d.paterno)
                 FROM doctor d WHERE d.id = plp."doctorId") AS ultimo_doctor,
                plp.tratamiento                              AS ultimo_tratamiento,
                (SELECT e.especialidad
                 FROM especialidad e WHERE e.id = plp."especialidadId") AS ultima_especialidad
            FROM pacientes p
            JOIN patient_latest_pending plp
                ON plp."pacienteId" = p.id AND plp.rn = 1
            WHERE p.estado = 'activo'
              AND ${tabCondition}
        `;

        const results = await this.pacientesRepository.query(query);
        console.log(`FindPendientes: Found ${results.length} results`);
        return results;
    }

    async findNoRegistrados() {
        const today = new Date().toISOString().split('T')[0];
        const query = `
            SELECT 
                p.id as "pacienteId",
                p.nombre, p.paterno, p.materno, p.estado,
                a.fecha, a.hora, a.consultorio
            FROM agenda a
            JOIN pacientes p ON p.id = a."pacienteId"
            WHERE a.fecha <= '${today}' 
              AND LOWER(a.estado) = 'atendido'
              AND a."pacienteId" IS NOT NULL
              AND a."pacienteId" > 0
              AND (p.estado IS NULL OR LOWER(TRIM(p.estado)) != 'inactivo')
              AND TRIM(CONCAT(COALESCE(p.paterno, ''), ' ', COALESCE(p.materno, ''), ' ', COALESCE(p.nombre, ''))) != ''
              AND (a.tratamiento IS NULL OR (
                  LOWER(a.tratamiento) NOT LIKE '%bloqueo%' 
                  AND LOWER(a.tratamiento) NOT LIKE '%evento%'
              ))
              AND NOT EXISTS (
                  SELECT 1 
                  FROM historia_clinica hc 
                  WHERE hc."pacienteId" = a."pacienteId" 
                    AND hc.fecha = a.fecha
              )
            ORDER BY a.fecha DESC
        `;
        const results = await this.pacientesRepository.query(query);
        return results;
    }

    async getStatistics(year: number): Promise<any[]> {
        const query = this.pacientesRepository.createQueryBuilder('paciente')
            .select('EXTRACT(MONTH FROM paciente.fecha)', 'month')
            .addSelect('COUNT(paciente.id)', 'count')
            .where('EXTRACT(YEAR FROM paciente.fecha) = :year', { year })
            .groupBy('EXTRACT(MONTH FROM paciente.fecha)');

        const rawResults = await query.getRawMany();

        // Initialize array for 12 months with 0 counts
        const monthlyStats = Array.from({ length: 12 }, (_, i) => ({
            month: i + 1,
            count: 0
        }));

        // Fill in actual data
        rawResults.forEach(r => {
            const mIndex = parseInt(r.month) - 1;
            if (mIndex >= 0 && mIndex < 12) {
                monthlyStats[mIndex].count = parseInt(r.count);
            }
        });

        return monthlyStats;
    }

    // Métodos para Música
    async getPacienteMusica(pacienteId: number): Promise<number[]> {
        const relaciones = await this.pacienteMusicaRepository.find({
            where: { pacienteId }
        });
        return relaciones.map(r => r.musicaId);
    }

    async savePacienteMusica(pacienteId: number, musicaIds: number[]): Promise<void> {
        // Eliminar relaciones existentes
        await this.pacienteMusicaRepository.delete({ pacienteId });

        // Crear nuevas relaciones
        if (musicaIds && musicaIds.length > 0) {
            const relaciones = musicaIds.map(musicaId => ({
                pacienteId,
                musicaId
            }));
            await this.pacienteMusicaRepository.save(relaciones);
        }
    }

    // Métodos para Televisión
    async getPacienteTelevision(pacienteId: number): Promise<number[]> {
        const relaciones = await this.pacienteTelevisionRepository.find({
            where: { pacienteId }
        });
        return relaciones.map(r => r.televisionId);
    }

    async savePacienteTelevision(pacienteId: number, televisionIds: number[]): Promise<void> {
        // Eliminar relaciones existentes
        await this.pacienteTelevisionRepository.delete({ pacienteId });

        // Crear nuevas relaciones
        if (televisionIds && televisionIds.length > 0) {
            const relaciones = televisionIds.map(televisionId => ({
                pacienteId,
                televisionId
            }));
            await this.pacienteTelevisionRepository.save(relaciones);
        }
    }

    async uploadFoto(id: number, filename: string) {
        const paciente = await this.pacientesRepository.findOne({ where: { id } });
        if (!paciente) {
            throw new Error('Paciente no encontrado');
        }
        paciente.foto = filename;
        return this.pacientesRepository.save(paciente);
    }
}
