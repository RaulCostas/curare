import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    CreateDateColumn,
    UpdateDateColumn,
} from 'typeorm';
import { Paciente } from '../../pacientes/entities/paciente.entity';
import { User } from '../../users/entities/user.entity';

@Entity('odontograma')
export class Odontograma {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ name: 'paciente_id', unique: true })
    pacienteId: number;

    @ManyToOne(() => Paciente, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'paciente_id' })
    paciente: Paciente;

    @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
    datos: Record<string, Record<string, string>>;

    @Column({ type: 'text', nullable: true })
    observaciones: string;

    @Column({ name: 'mostrar_temporal', type: 'boolean', default: false })
    mostrarTemporal: boolean;

    @Column({ name: 'idUsuario', nullable: true })
    idUsuario: number | null;

    @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'idUsuario' })
    usuario: User | null;

    @CreateDateColumn({ name: 'createdAt', type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updatedAt', type: 'timestamptz' })
    updatedAt: Date;
}
