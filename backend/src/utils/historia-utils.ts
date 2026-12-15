/**
 * Determina si un registro de historia clínica terminado debe contabilizarse como tratamiento ejecutado/cobrable.
 * - Registros nuevos creados en CURARE (access_id nulo/vacío): siempre aplican si están 'terminado'.
 * - Registros históricos migrados de Access (access_id presente): solo aplican si tenían vínculo en Plan_Pagos (access_plan_pagos_id no vacío),
 *   ya que en Access los registros sin IdPlan_Pagos no se cargaban a la cuenta del paciente.
 */
export const isBillableHistoria = (h: any): boolean => {
    if (!h || h.estadoTratamiento !== 'terminado') return false;
    const accessId = (h.access_id ?? '').toString().trim();
    if (!accessId) return true;
    const planPagosId = (h.access_plan_pagos_id ?? '').toString().trim();
    return planPagosId.length > 0;
};

/**
 * Deduplica registros de historia clínica marcados como terminados.
 * Agrupa por proformaDetalleId (o tratamiento), pieza y cantidad.
 */
export const deduplicateHistoria = <T extends any>(historia: T[]): T[] => {
    if (!historia || !Array.isArray(historia)) return [];
    
    const unique: T[] = [];
    const seen = new Set<string>();
    
    for (const h of historia as any[]) {
        if (h.estadoTratamiento !== 'terminado') {
            unique.push(h);
            continue;
        }
        
        const key = `${h.proformaDetalleId || h.tratamiento}_${h.pieza || 'sin_pieza'}_${h.cantidad || 1}`;
        
        if (!seen.has(key)) {
            seen.add(key);
            unique.push(h);
        }
    }
    
    return unique;
};
