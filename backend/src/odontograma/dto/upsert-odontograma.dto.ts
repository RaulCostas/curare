export class UpsertOdontogramaDto {
    datos?: Record<string, Record<string, string>>;
    observaciones?: string;
    mostrarTemporal?: boolean;
    idUsuario?: number | null;
}
