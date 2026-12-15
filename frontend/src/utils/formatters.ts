export const formatDateSpanish = (dateString: string): string => {
    if (!dateString) return '-';
    const [year, month, day] = dateString.split('T')[0].split('-').map(Number);

    const months = [
        'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
        'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
    ];

    const days = [
        'domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'
    ];

    const localDate = new Date(year, month - 1, day);
    const dayOfWeek = days[localDate.getDay()];

    return `La Paz ${dayOfWeek}, ${day} de ${months[month - 1]} de ${year}`;
};

export const formatDateUTC = (dateString: string): string => {
    if (!dateString) return '-';
    const [year, month, day] = dateString.split('T')[0].split('-');
    return `${day}/${month}/${year}`;
};

export const numberToWords = (amount: number): string => {
    const units = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE'];
    const tens = ['', 'DIEZ', 'VEINTE', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
    const teens = ['DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISEIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE'];
    const hundreds = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

    const convertGroup = (n: number): string => {
        let output = '';

        if (n === 100) return 'CIEN';

        if (n >= 100) {
            output += hundreds[Math.floor(n / 100)] + ' ';
            n %= 100;
        }

        if (n >= 20) {
            output += tens[Math.floor(n / 10)];
            if (n % 10 > 0) output += ' Y ' + units[n % 10];
        } else if (n >= 10) {
            output += teens[n - 10];
        } else if (n > 0) {
            output += units[n];
        }

        return output.trim();
    };

    const integerPart = Math.floor(amount);

    if (integerPart === 0) return 'CERO';

    let words = '';

    if (integerPart >= 1000000) {
        const millions = Math.floor(integerPart / 1000000);
        words += (millions === 1 ? 'UN MILLON' : convertGroup(millions) + ' MILLONES') + ' ';
        const remainder = integerPart % 1000000;
        if (remainder > 0) {
            if (remainder >= 1000) {
                const thousands = Math.floor(remainder / 1000);
                words += (thousands === 1 ? 'MIL' : convertGroup(thousands) + ' MIL') + ' ';
                words += convertGroup(remainder % 1000);
            } else {
                words += convertGroup(remainder);
            }
        }
    } else if (integerPart >= 1000) {
        const thousands = Math.floor(integerPart / 1000);
        words += (thousands === 1 ? 'MIL' : convertGroup(thousands) + ' MIL') + ' ';
        words += convertGroup(integerPart % 1000);
    } else {
        words += convertGroup(integerPart);
    }

    return words.trim();
};

/**
 * Formatea montos numéricos utilizando '.' como separadores de miles y ',' como separadores de decimales.
 * Ejemplo: 1250.5 -> "1.250,50"
 */
export const formatCurrency = (val: number | string | null | undefined): string => {
    if (val === null || val === undefined || val === '') return '0,00';
    const num = typeof val === 'number' ? val : parseFloat(val.toString());
    if (isNaN(num)) return '0,00';

    return num.toLocaleString('de-DE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
};

export const formatMonto = formatCurrency;
export const formatNumberBs = formatCurrency;
export const formatNumberUsd = formatCurrency;

export const formatFullName = (person?: { nombre?: string; paterno?: string; materno?: string } | null): string => {
    if (!person) return '';
    const parts = [person.nombre, person.paterno, person.materno].filter(Boolean);
    return parts.join(' ');
};

export const formatPaternoMaternoNombre = (person?: { nombre?: string; paterno?: string; materno?: string } | null): string => {
    if (!person) return '';
    const parts = [person.paterno, person.materno, person.nombre].filter(Boolean);
    return parts.join(' ');
};

export const isDollarCurrency = (currency?: string | null): boolean => {
    if (!currency) return false;
    const normalized = currency.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    return normalized.includes('DOLAR') || normalized.includes('USD') || normalized.includes('$US');
};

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
        
        const tratKey = (h.tratamiento || '').toString().trim().toLowerCase();
        const key = `${h.proformaDetalleId || tratKey}_${h.pieza || 'sin_pieza'}_${h.cantidad || 1}_${tratKey}`;
        
        if (!seen.has(key)) {
            seen.add(key);
            unique.push(h);
        }
    }
    
    return unique;
};

/**
 * Busca el detalle de proforma correspondiente para una evolución de historia clínica.
 * Prioriza concordancia de tratamiento si el ID enlazado no coincide en arancel.
 */
export const findMatchingProformaDetalle = (curr: any, detalles?: any[]): any => {
    if (!detalles || !Array.isArray(detalles) || detalles.length === 0) return null;
    const currDetId = curr.proformaDetalleId || (curr as any).proformaDetalle?.id;
    let matchDetalle = currDetId ? detalles.find((d: any) => Number(d.id) === Number(currDetId)) : null;

    if (matchDetalle && curr.tratamiento && matchDetalle.arancel?.detalle) {
        const dName = matchDetalle.arancel.detalle.toLowerCase().trim();
        const tName = curr.tratamiento.toLowerCase().trim();
        if (dName !== tName && !dName.includes(tName) && !tName.includes(dName)) {
            const betterMatch = detalles.find((d: any) =>
                d.arancel && curr.tratamiento && (
                    d.arancel.detalle.toLowerCase().trim() === tName ||
                    d.arancel.detalle.toLowerCase().trim().includes(tName) ||
                    tName.includes(d.arancel.detalle.toLowerCase().trim())
                )
            );
            if (betterMatch) {
                matchDetalle = betterMatch;
            }
        }
    } else if (!matchDetalle) {
        matchDetalle = detalles.find((d: any) =>
            (d.arancel && d.arancel.detalle === curr.tratamiento) ||
            (d.arancel && curr.tratamiento && (
                d.arancel.detalle.toLowerCase().trim() === curr.tratamiento.toLowerCase().trim()
            ))
        );
    }

    return matchDetalle || null;
};

/**
 * Limpia y normaliza el HTML de consentimientos informados:
 * - Une guiones o viñetas que quedaron en párrafos aislados (<p>-</p>) al inicio del párrafo de texto siguiente.
 * - Une líneas de introducción partidas ("Yo ...") con la continuación del párrafo ("con CI...").
 */
export const cleanConsentimientoHtml = (rawHtml: string): string => {
    if (!rawHtml) return '';
    try {
        // 1. Reemplazar espacios de no-separación (&nbsp; / \u00a0) por espacios normales para evitar que Chromium corte palabras por la mitad
        let sanitized = rawHtml
            .replace(/&nbsp;/g, ' ')
            .replace(/\u00a0/g, ' ');

        const parser = new DOMParser();
        const doc = parser.parseFromString(sanitized, 'text/html');
        const elements = Array.from(doc.body.children) as HTMLElement[];

        for (let i = 0; i < elements.length; i++) {
            const el = elements[i];
            if (!el) continue;
            const text = (el.textContent || '').trim();

            // 2. Detectar si el elemento solo contiene un guión, viñeta o punto aislado
            if (/^[-–—•\*\.]+$/.test(text)) {
                let nextIdx = i + 1;
                while (nextIdx < elements.length && !(elements[nextIdx]?.textContent || '').trim()) {
                    elements[nextIdx]?.remove();
                    nextIdx++;
                }
                const nextEl = elements[nextIdx];
                if (nextEl) {
                    const nextClean = nextEl.innerHTML.trim().replace(/^[-–—•\*]\s*/, '');
                    nextEl.innerHTML = `- ${nextClean}`;
                    el.remove();
                } else {
                    el.remove();
                }
                continue;
            }

            // 3. Normalizar párrafos que empiezan pegados al guión ej: "-Declaro" -> "- Declaro"
            if (/^[-–—•\*][^\s<]/.test(text)) {
                el.innerHTML = el.innerHTML.replace(/^([-–—•\*])\s*/, '$1 ');
            }

            // 4. Detectar si el elemento empieza con "Yo" y se cortó antes de "con CI..." o del apellido
            if (/^Yo\b/i.test(text) && !/[.:;]$/.test(text)) {
                const nextEl = elements[i + 1];
                if (nextEl) {
                    const nextText = (nextEl.textContent || '').trim();
                    if (/^(?:con\s+CI|[a-záéíóúñ]|,|por\s+medio|[A-ZÁÉÍÓÚÑ\s]+\s+con\s+CI)/i.test(nextText)) {
                        el.innerHTML = `${el.innerHTML.trim()} ${nextEl.innerHTML.trim()}`;
                        nextEl.remove();
                        i--;
                    }
                }
            }
        }

        // Convertir espacios dobles no deseados pero conservar etiquetas HTML
        return doc.body.innerHTML
            .replace(/&nbsp;/g, ' ')
            .replace(/\u00a0/g, ' ');
    } catch (e) {
        console.error('cleanConsentimientoHtml error:', e);
        return rawHtml.replace(/&nbsp;/g, ' ').replace(/\u00a0/g, ' ');
    }
};

