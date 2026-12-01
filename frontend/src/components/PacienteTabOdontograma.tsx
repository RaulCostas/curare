import React, { useState, useEffect, useMemo } from 'react';
import {
    Save, Printer, Eraser, RotateCcw, Trash2, Layers, Square,
    CheckCircle2, Info, Sparkles, Baby, Clock
} from 'lucide-react';
import api from '../services/api';
import Swal from 'sweetalert2';
import ManualModal, { type ManualSection } from './ManualModal';
import { formatPaternoMaternoNombre } from '../utils/formatters';
import { formatDate } from '../utils/dateUtils';
import { printHtml } from '../utils/printUtils';

interface PacienteTabOdontogramaProps {
    pacienteId: number;
    paciente?: any;
}

export interface PadronItem {
    id: string;
    label: string;
    color: string;
    col: 1 | 2 | 3 | 4;
    fullToothRecommended?: boolean;
}

// Padrón Odontograma exacto según especificación (4 columnas, 32 ítems)
export const PADRON_ODONTOGRAMA: PadronItem[] = [
    // Columna 1
    { id: 'caries', label: 'Caries', color: '#E61919', col: 1 },
    { id: 'obt_resina', label: 'Obt. de Resina', color: '#1414E8', col: 1 },
    { id: 'obt_amalgama', label: 'Obt. de Amalgama', color: '#00D400', col: 1 },
    { id: 'corona_provisional', label: 'Corona provisional', color: '#1A1B08', col: 1, fullToothRecommended: true },
    { id: 'corona_porcelana', label: 'Corona porcelana', color: '#94948B', col: 1, fullToothRecommended: true },
    { id: 'corona_ceromero', label: 'Corona ceromero', color: '#8E148E', col: 1, fullToothRecommended: true },
    { id: 'des_adaptacion', label: 'Des adaptación', color: '#E6E600', col: 1 },
    { id: 'endodoncia', label: 'Endodoncia', color: '#F514F5', col: 1 },
    { id: 'carilla_indirecta', label: 'Carilla indirecta', color: '#00E0E0', col: 1 },

    // Columna 2
    { id: 'pza_extraida', label: 'Pza. Extraida', color: '#F07D00', col: 2, fullToothRecommended: true },
    { id: 'pza_a_extraer', label: 'Pza. a Extraer', color: '#0E9400', col: 2, fullToothRecommended: true },
    { id: 'pza_en_erupcion', label: 'Pza. en Erupción', color: '#12128C', col: 2, fullToothRecommended: true },
    { id: 'pza_retenida', label: 'Pza. Retenida', color: '#969600', col: 2, fullToothRecommended: true },
    { id: 'implante', label: 'Implante', color: '#0E9187', col: 2, fullToothRecommended: true },
    { id: 'microcirugia', label: 'Microcirugia', color: '#D9D9D4', col: 2 },
    { id: 'perno', label: 'Perno', color: '#B3B3E6', col: 2 },
    { id: 'munon_resina', label: 'Munón de resina', color: '#B04B6B', col: 2 },
    { id: 'corona_mp', label: 'Corona (mp)', color: '#E69487', col: 2, fullToothRecommended: true },

    // Columna 3
    { id: 'lesiones_no_cariosas', label: 'Lesiones no cariosas', color: '#8CE600', col: 3 },
    { id: 'sellador', label: 'Sellador', color: '#C9E6E0', col: 3 },
    { id: 'fosa_profunda', label: 'Fosa profunda', color: '#E8B885', col: 3 },
    { id: 'caries_remineralizada', label: 'Caries remineralizada', color: '#A6EBE6', col: 3 },
    { id: 'lesion_radicular', label: 'Lesión radicular', color: '#991A00', col: 3 },
    { id: 'gingivitis', label: 'Gingivitis', color: '#E8E899', col: 3 },
    { id: 'periodontitis', label: 'Periodontitis', color: '#D666E6', col: 3 },
    { id: 'placa_bacteriana', label: 'Placa bacteriana', color: '#6699C9', col: 3 },
    { id: 'recubrimiento_pulpar', label: 'Recubrimiento pulpar', color: '#A3CF99', col: 3 },

    // Columna 4
    { id: 'carillas_porcelana', label: 'Carillas porcelana', color: '#F06400', col: 4 },
    { id: 'carillas_ceromero', label: 'Carillas ceromero', color: '#E68099', col: 4 },
    { id: 'carillas_directas', label: 'Carillas directas', color: '#E8DCE6', col: 4 },
    { id: 'incrustacion', label: 'Incrustación', color: '#660F8C', col: 4 },
    { id: 'protesis_removible', label: 'Prótesis removible', color: '#948AE6', col: 4, fullToothRecommended: true },
];

const PADRON_MAP: Record<string, PadronItem> = PADRON_ODONTOGRAMA.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
}, {} as Record<string, PadronItem>);

type FaceKey = 'vestibular' | 'palatino_lingual' | 'mesial' | 'distal' | 'oclusal' | 'cervical';
type OdontogramaData = Record<string, Record<string, string>>;

const ALL_CORONAL_FACES: FaceKey[] = ['vestibular', 'palatino_lingual', 'mesial', 'distal', 'oclusal'];

// FDI Quadrants
const Q1_PERM = ['18', '17', '16', '15', '14', '13', '12', '11'];
const Q2_PERM = ['21', '22', '23', '24', '25', '26', '27', '28'];
const Q4_PERM = ['48', '47', '46', '45', '44', '43', '42', '41'];
const Q3_PERM = ['31', '32', '33', '34', '35', '36', '37', '38'];

const Q5_TEMP = ['55', '54', '53', '52', '51'];
const Q6_TEMP = ['61', '62', '63', '64', '65'];
const Q8_TEMP = ['85', '84', '83', '82', '81'];
const Q7_TEMP = ['71', '72', '73', '74', '75'];

const TEMP_TEETH_SET = new Set([...Q5_TEMP, ...Q6_TEMP, ...Q7_TEMP, ...Q8_TEMP]);

const getFaceDisplayName = (tooth: string, face: FaceKey): string => {
    const q = Number(tooth[0]);
    const pos = Number(tooth[1]);
    const isUpper = q === 1 || q === 2 || q === 5 || q === 6;
    const isAnterior = pos <= 3;

    switch (face) {
        case 'vestibular': return 'Vestibular';
        case 'palatino_lingual': return isUpper ? 'Palatino' : 'Lingual';
        case 'mesial': return 'Mesial';
        case 'distal': return 'Distal';
        case 'oclusal': return isAnterior ? 'Incisal' : 'Oclusal';
        case 'cervical': return 'Cervical / Raíz (6ta cara)';
    }
};

const getShortFaceCode = (tooth: string, face: FaceKey): string => {
    const q = Number(tooth[0]);
    const pos = Number(tooth[1]);
    const isUpper = q === 1 || q === 2 || q === 5 || q === 6;
    const isAnterior = pos <= 3;

    switch (face) {
        case 'vestibular': return 'V';
        case 'palatino_lingual': return isUpper ? 'P' : 'L';
        case 'mesial': return 'M';
        case 'distal': return 'D';
        case 'oclusal': return isAnterior ? 'I' : 'O';
        case 'cervical': return 'C/R';
    }
};

interface ToothSvgProps {
    tooth: string;
    isUpper: boolean;
    isRightSide: boolean; // Patient's right side (left side of screen: Q1, Q4, Q5, Q8)
    faces: Record<string, string>;
    onFaceClick: (tooth: string, face: FaceKey) => void;
    onFaceRightClick: (e: React.MouseEvent, tooth: string, face: FaceKey) => void;
    onHoverInfo: (info: string | null) => void;
    isSmall?: boolean;
}

const ToothSvg: React.FC<ToothSvgProps> = ({
    tooth,
    isUpper,
    isRightSide,
    faces,
    onFaceClick,
    onFaceRightClick,
    onHoverInfo,
    isSmall = false,
}) => {
    // Map geometric positions to anatomical faces
    const topFace: FaceKey = isUpper ? 'vestibular' : 'palatino_lingual';
    const bottomFace: FaceKey = isUpper ? 'palatino_lingual' : 'vestibular';
    // Right side of patient is left side of chart -> Mesial is on the right (toward midline)
    const leftFace: FaceKey = isRightSide ? 'distal' : 'mesial';
    const rightFace: FaceKey = isRightSide ? 'mesial' : 'distal';
    const centerFace: FaceKey = 'oclusal';
    const cervicalFace: FaceKey = 'cervical';

    const getFill = (face: FaceKey) => {
        const condId = faces[face];
        if (condId && PADRON_MAP[condId]) {
            return PADRON_MAP[condId].color;
        }
        return undefined;
    };

    const handleEnter = (face: FaceKey) => {
        const condId = faces[face];
        const condLabel = condId && PADRON_MAP[condId] ? PADRON_MAP[condId].label : 'Sano / Sin registro';
        onHoverInfo(`Pieza ${tooth} — ${getFaceDisplayName(tooth, face)}: ${condLabel}`);
    };

    const hasAnyPaint = Object.keys(faces).length > 0;
    const sizeClass = isSmall ? 'w-[42px] h-[54px]' : 'w-[46px] h-[60px] sm:w-[50px] sm:h-[64px]';

    // Coordinate system: viewBox="0 0 60 76"
    // Upper tooth: cervical arc at y=2..14, crown box at y=16..74 (size 56x56 at x=2..58)
    // Lower tooth: crown box at y=2..60 (size 56x56 at x=2..58), cervical arc at y=62..74
    const cy = isUpper ? 16 : 2;
    const crownX = 2;
    const crownW = 56;
    const innerOffset = 15; // inner square size = 26x26

    const x0 = crownX;
    const x1 = crownX + innerOffset;
    const x2 = crownX + crownW - innerOffset;
    const x3 = crownX + crownW;

    const y0 = cy;
    const y1 = cy + innerOffset;
    const y2 = cy + crownW - innerOffset;
    const y3 = cy + crownW;

    // 6th face (Cervical / Raíz) trapezoid/arc
    const cervicalPath = isUpper
        ? `M ${x0 + 6} ${cy - 2} Q 30 ${cy - 15} ${x3 - 6} ${cy - 2} L ${x3 - 10} ${cy - 1} L ${x0 + 10} ${cy - 1} Z`
        : `M ${x0 + 6} ${y3 + 2} Q 30 ${y3 + 15} ${x3 - 6} ${y3 + 2} L ${x3 - 10} ${y3 + 1} L ${x0 + 10} ${y3 + 1} Z`;

    const faceProps = (face: FaceKey) => {
        const fill = getFill(face);
        return {
            fill: fill || 'currentColor',
            className: `cursor-pointer transition-opacity duration-100 hover:opacity-80 ${
                fill
                    ? ''
                    : 'text-white dark:text-slate-800 hover:text-blue-50 dark:hover:text-slate-700'
            }`,
            stroke: '#64748b',
            strokeWidth: 1.35,
            onClick: () => onFaceClick(tooth, face),
            onContextMenu: (e: React.MouseEvent) => onFaceRightClick(e, tooth, face),
            onMouseEnter: () => handleEnter(face),
            onMouseLeave: () => onHoverInfo(null),
        };
    };

    return (
        <div className="flex flex-col items-center select-none group">
            {isUpper && (
                <span
                    className={`text-[11px] font-bold mb-0.5 px-1.5 rounded transition-colors ${
                        hasAnyPaint
                            ? 'text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-900/40'
                            : 'text-gray-600 dark:text-gray-300'
                    }`}
                >
                    {tooth}
                </span>
            )}
            <svg viewBox="0 0 60 76" className={`${sizeClass} drop-shadow-xs`}>
                {/* 6ta cara: Cervical / Raíz */}
                <path d={cervicalPath} {...faceProps(cervicalFace)} />

                {/* Top trapezoid */}
                <polygon
                    points={`${x0},${y0} ${x3},${y0} ${x2},${y1} ${x1},${y1}`}
                    {...faceProps(topFace)}
                />
                {/* Bottom trapezoid */}
                <polygon
                    points={`${x1},${y2} ${x2},${y2} ${x3},${y3} ${x0},${y3}`}
                    {...faceProps(bottomFace)}
                />
                {/* Left trapezoid */}
                <polygon
                    points={`${x0},${y0} ${x1},${y1} ${x1},${y2} ${x0},${y3}`}
                    {...faceProps(leftFace)}
                />
                {/* Right trapezoid */}
                <polygon
                    points={`${x2},${y1} ${x3},${y0} ${x3},${y3} ${x2},${y2}`}
                    {...faceProps(rightFace)}
                />
                {/* Center Oclusal / Incisal */}
                <rect
                    x={x1}
                    y={y1}
                    width={x2 - x1}
                    height={y2 - y1}
                    {...faceProps(centerFace)}
                />
            </svg>
            {!isUpper && (
                <span
                    className={`text-[11px] font-bold mt-0.5 px-1.5 rounded transition-colors ${
                        hasAnyPaint
                            ? 'text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-900/40'
                            : 'text-gray-600 dark:text-gray-300'
                    }`}
                >
                    {tooth}
                </span>
            )}
        </div>
    );
};

const PacienteTabOdontograma: React.FC<PacienteTabOdontogramaProps> = ({ pacienteId, paciente: initialPaciente }) => {
    const [paciente, setPaciente] = useState<any>(initialPaciente || null);
    const [datos, setDatos] = useState<OdontogramaData>({});
    const [observaciones, setObservaciones] = useState('');
    const [mostrarTemporal, setMostrarTemporal] = useState(false);
    const [updatedAt, setUpdatedAt] = useState<string | null>(null);
    const [updatedBy, setUpdatedBy] = useState<string | null>(null);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

    // Editor tools
    const [selectedCondId, setSelectedCondId] = useState<string>('caries');
    const [paintMode, setPaintMode] = useState<'face' | 'tooth'>('face');
    const [isEraser, setIsEraser] = useState(false);
    const [hoverInfo, setHoverInfo] = useState<string | null>(null);
    const [historyStack, setHistoryStack] = useState<OdontogramaData[]>([]);
    const [showManual, setShowManual] = useState(false);

    const manualSections: ManualSection[] = [
        {
            title: 'Cómo pintar el Odontograma',
            content: '1. Seleccione una condición o tratamiento del "Padrón Odontograma" (por ejemplo: Caries, Obt. de Resina, Corona porcelana, etc.).\n2. Haga clic sobre cualquiera de las 5 caras de la corona del diente (Vestibular, Palatino/Lingual, Mesial, Distal, Oclusal/Incisal) o sobre la 6ta cara (Cervical/Raíz en el borde superior/inferior).\n3. Si vuelve a hacer clic en una cara con el mismo color, esta se desmarcará. También puede hacer clic derecho sobre cualquier cara para borrarla rápidamente.'
        },
        {
            title: 'Modo Por Cara vs. Pieza Completa',
            content: 'Use "Por Cara" para marcar hallazgos específicos en cada superficie. Use "Pieza Completa" cuando desee pintar las 5 caras coronales de un diente en un solo clic (muy útil para Pza. Extraida, Pza. a Extraer, Coronas, Implante o Prótesis removible).'
        },
        {
            title: 'Dentición Temporal (Niños)',
            content: 'Active el botón "Dentición Temporal" si desea visualizar y registrar las piezas deciduas (55-51, 61-65, 85-81, 71-75) además de la dentición permanente.'
        },
        {
            title: 'Guardado e Impresión',
            content: 'Este odontograma se guarda de forma general por paciente. Recuerde presionar el botón verde "Guardar Odontograma" para conservar los cambios y utilice "Imprimir" para generar un reporte limpio en papel o PDF.'
        }
    ];

    useEffect(() => {
        if (initialPaciente) setPaciente(initialPaciente);
    }, [initialPaciente]);

    useEffect(() => {
        if (pacienteId) {
            loadOdontograma();
        }
    }, [pacienteId]);

    const loadOdontograma = async () => {
        setLoading(true);
        try {
            const [odoRes, pacRes] = await Promise.allSettled([
                api.get(`/odontograma/paciente/${pacienteId}`),
                !initialPaciente ? api.get(`/pacientes/${pacienteId}`) : Promise.resolve(null),
            ]);

            if (pacRes.status === 'fulfilled' && pacRes.value?.data) {
                setPaciente(pacRes.value.data);
            }

            if (odoRes.status === 'fulfilled' && odoRes.value?.data) {
                const d = odoRes.value.data;
                const loadedDatos: OdontogramaData = d.datos && typeof d.datos === 'object' ? d.datos : {};
                setDatos(loadedDatos);
                setObservaciones(d.observaciones || '');
                const hasTempData = Object.keys(loadedDatos).some(t => TEMP_TEETH_SET.has(t));
                setMostrarTemporal(Boolean(d.mostrarTemporal) || hasTempData);
                setUpdatedAt(d.updatedAt || null);
                setUpdatedBy(d.usuario?.name || null);
                setHasUnsavedChanges(false);
                setHistoryStack([]);
            }
        } catch (err) {
            console.error('Error cargando odontograma:', err);
        } finally {
            setLoading(false);
        }
    };

    const pushHistory = (current: OdontogramaData) => {
        setHistoryStack(prev => {
            const next = [...prev, JSON.parse(JSON.stringify(current))];
            return next.length > 30 ? next.slice(next.length - 30) : next;
        });
    };

    const handleUndo = () => {
        if (historyStack.length === 0) return;
        const previous = historyStack[historyStack.length - 1];
        setHistoryStack(prev => prev.slice(0, -1));
        setDatos(previous);
        setHasUnsavedChanges(true);
    };

    const handleFaceClick = (tooth: string, face: FaceKey) => {
        pushHistory(datos);
        setDatos(prev => {
            const next: OdontogramaData = { ...prev };
            const toothFaces = { ...(next[tooth] || {}) };

            if (isEraser) {
                if (paintMode === 'tooth') {
                    delete next[tooth];
                } else {
                    delete toothFaces[face];
                    if (Object.keys(toothFaces).length === 0) {
                        delete next[tooth];
                    } else {
                        next[tooth] = toothFaces;
                    }
                }
            } else if (paintMode === 'tooth') {
                // Toggle whole coronal tooth if all 5 coronal faces already have selectedCondId
                const allSame = ALL_CORONAL_FACES.every(f => toothFaces[f] === selectedCondId);
                if (allSame) {
                    ALL_CORONAL_FACES.forEach(f => delete toothFaces[f]);
                    if (Object.keys(toothFaces).length === 0) {
                        delete next[tooth];
                    } else {
                        next[tooth] = toothFaces;
                    }
                } else {
                    ALL_CORONAL_FACES.forEach(f => {
                        toothFaces[f] = selectedCondId;
                    });
                    next[tooth] = toothFaces;
                }
            } else {
                // Single face mode: toggle off if clicking same condition
                if (toothFaces[face] === selectedCondId) {
                    delete toothFaces[face];
                    if (Object.keys(toothFaces).length === 0) {
                        delete next[tooth];
                    } else {
                        next[tooth] = toothFaces;
                    }
                } else {
                    toothFaces[face] = selectedCondId;
                    next[tooth] = toothFaces;
                }
            }

            return next;
        });
        setHasUnsavedChanges(true);
    };

    const handleFaceRightClick = (e: React.MouseEvent, tooth: string, face: FaceKey) => {
        e.preventDefault();
        if (!datos[tooth] || !datos[tooth][face]) return;
        pushHistory(datos);
        setDatos(prev => {
            const next: OdontogramaData = { ...prev };
            const toothFaces = { ...(next[tooth] || {}) };
            delete toothFaces[face];
            if (Object.keys(toothFaces).length === 0) {
                delete next[tooth];
            } else {
                next[tooth] = toothFaces;
            }
            return next;
        });
        setHasUnsavedChanges(true);
    };

    const handleClearTooth = (tooth: string) => {
        pushHistory(datos);
        setDatos(prev => {
            const next = { ...prev };
            delete next[tooth];
            return next;
        });
        setHasUnsavedChanges(true);
    };

    const handleClearAll = async () => {
        if (Object.keys(datos).length === 0 && !observaciones.trim()) return;
        const result = await Swal.fire({
            title: '¿Limpiar todo el odontograma?',
            text: 'Se borrarán todas las marcas actuales del gráfico (deberá guardar para confirmar los cambios).',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#d33',
            cancelButtonColor: '#6b7280',
            confirmButtonText: 'Sí, limpiar',
            cancelButtonText: 'Cancelar',
        });
        if (result.isConfirmed) {
            pushHistory(datos);
            setDatos({});
            setHasUnsavedChanges(true);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const userStr = localStorage.getItem('user');
            const userObj = userStr ? JSON.parse(userStr) : null;
            const userId = userObj?.id ? Number(userObj.id) : null;
            const userName = userObj?.name || userObj?.nombre || userObj?.usuario || '';

            const res = await api.put(`/odontograma/paciente/${pacienteId}`, {
                datos,
                observaciones,
                mostrarTemporal,
                idUsuario: userId,
            });

            if (res.data) {
                setUpdatedAt(res.data.updatedAt || new Date().toISOString());
                setUpdatedBy(res.data.usuario?.name || userName || null);
            }
            setHasUnsavedChanges(false);

            Swal.fire({
                icon: 'success',
                title: 'Odontograma guardado',
                text: 'Los datos del odontograma se guardaron correctamente.',
                timer: 1800,
                showConfirmButton: false,
            });
        } catch (err) {
            console.error('Error guardando odontograma:', err);
            Swal.fire('Error', 'No se pudo guardar el odontograma. Intente nuevamente.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleSelectPadron = (item: PadronItem) => {
        setSelectedCondId(item.id);
        setIsEraser(false);
    };

    const markedTeethList = useMemo(() => {
        return Object.entries(datos)
            .filter(([, faces]) => faces && Object.keys(faces).length > 0)
            .sort(([a], [b]) => Number(a) - Number(b));
    }, [datos]);

    const usedConditionIds = useMemo(() => {
        const set = new Set<string>();
        Object.values(datos).forEach(faces => {
            Object.values(faces).forEach(condId => set.add(condId));
        });
        return Array.from(set);
    }, [datos]);

    const formatLocalDateTime = (dateStr: string) => {
        try {
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return formatDate(dateStr);
            return d.toLocaleString('es-BO', {
                timeZone: 'America/La_Paz',
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
            });
        } catch {
            return formatDate(dateStr);
        }
    };

    const handlePrint = () => {
        const nombrePaciente = paciente ? formatPaternoMaternoNombre(paciente) : `Paciente #${pacienteId}`;
        const fechaHoy = new Date().toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const logoUrl = `${window.location.origin}/logo-curare.png`;

        const buildToothSvgString = (tooth: string, isUpper: boolean, isRightSide: boolean) => {
            const faces = datos[tooth] || {};
            const topFace: FaceKey = isUpper ? 'vestibular' : 'palatino_lingual';
            const bottomFace: FaceKey = isUpper ? 'palatino_lingual' : 'vestibular';
            const leftFace: FaceKey = isRightSide ? 'distal' : 'mesial';
            const rightFace: FaceKey = isRightSide ? 'mesial' : 'distal';
            const centerFace: FaceKey = 'oclusal';
            const cervicalFace: FaceKey = 'cervical';

            const colorOf = (f: FaceKey) => (faces[f] && PADRON_MAP[faces[f]] ? PADRON_MAP[faces[f]].color : '#ffffff');
            const cy = isUpper ? 16 : 2;
            const x0 = 2, x1 = 17, x2 = 43, x3 = 58;
            const y0 = cy, y1 = cy + 15, y2 = cy + 41, y3 = cy + 56;
            const cervicalPath = isUpper
                ? `M ${x0 + 6} ${cy - 2} Q 30 ${cy - 15} ${x3 - 6} ${cy - 2} L ${x3 - 10} ${cy - 1} L ${x0 + 10} ${cy - 1} Z`
                : `M ${x0 + 6} ${y3 + 2} Q 30 ${y3 + 15} ${x3 - 6} ${y3 + 2} L ${x3 - 10} ${y3 + 1} L ${x0 + 10} ${y3 + 1} Z`;

            return `
                <div style="display:flex;flex-direction:column;align-items:center;">
                    ${isUpper ? `<div style="font-size:10px;font-weight:700;margin-bottom:2px;color:#1e293b;">${tooth}</div>` : ''}
                    <svg viewBox="0 0 60 76" width="38" height="48">
                        <path d="${cervicalPath}" fill="${colorOf(cervicalFace)}" stroke="#475569" stroke-width="1.4" />
                        <polygon points="${x0},${y0} ${x3},${y0} ${x2},${y1} ${x1},${y1}" fill="${colorOf(topFace)}" stroke="#475569" stroke-width="1.4" />
                        <polygon points="${x1},${y2} ${x2},${y2} ${x3},${y3} ${x0},${y3}" fill="${colorOf(bottomFace)}" stroke="#475569" stroke-width="1.4" />
                        <polygon points="${x0},${y0} ${x1},${y1} ${x1},${y2} ${x0},${y3}" fill="${colorOf(leftFace)}" stroke="#475569" stroke-width="1.4" />
                        <polygon points="${x2},${y1} ${x3},${y0} ${x3},${y3} ${x2},${y2}" fill="${colorOf(rightFace)}" stroke="#475569" stroke-width="1.4" />
                        <rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="${colorOf(centerFace)}" stroke="#475569" stroke-width="1.4" />
                    </svg>
                    ${!isUpper ? `<div style="font-size:10px;font-weight:700;margin-top:2px;color:#1e293b;">${tooth}</div>` : ''}
                </div>
            `;
        };

        const renderArchRow = (leftArr: string[], rightArr: string[], isUpper: boolean) => `
            <div style="display:flex;justify-content:center;align-items:center;gap:6px;margin:6px 0;">
                <div style="display:flex;gap:3px;">${leftArr.map(t => buildToothSvgString(t, isUpper, true)).join('')}</div>
                <div style="width:2px;height:52px;background:#94a3b8;margin:0 4px;"></div>
                <div style="display:flex;gap:3px;">${rightArr.map(t => buildToothSvgString(t, isUpper, false)).join('')}</div>
            </div>
        `;

        const legendItems = (usedConditionIds.length > 0
            ? usedConditionIds.map(id => PADRON_MAP[id]).filter(Boolean)
            : PADRON_ODONTOGRAMA
        );

        const summaryRows = markedTeethList.map(([tooth, faces]) => {
            const badges = Object.entries(faces).map(([f, condId]) => {
                const item = PADRON_MAP[condId];
                if (!item) return '';
                return `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:8px;font-size:11px;">
                    <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${item.color};border:1px solid #64748b;"></span>
                    <strong>${getShortFaceCode(tooth, f as FaceKey)}:</strong> ${item.label}
                </span>`;
            }).join('');
            return `<tr><td style="padding:4px 8px;border:1px solid #cbd5e1;font-weight:700;text-align:center;">Pieza ${tooth}</td><td style="padding:4px 8px;border:1px solid #cbd5e1;">${badges}</td></tr>`;
        }).join('');

        const html = `
            <!DOCTYPE html>
            <html lang="es">
            <head>
                <meta charset="UTF-8" />
                <title>Odontograma - ${nombrePaciente}</title>
                <style>
                    @page { size: letter landscape; margin: 12mm; }
                    body { font-family: Arial, Helvetica, sans-serif; color: #1e293b; margin: 0; padding: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #2563eb; padding-bottom: 10px; margin-bottom: 12px; gap: 16px; }
                    .header-left { display: flex; align-items: center; gap: 12px; }
                    .logo-img { max-height: 48px; max-width: 140px; object-fit: contain; }
                    .title { font-size: 18px; font-weight: 800; color: #1e3a8a; margin: 0; }
                    .meta { font-size: 12px; color: #475569; margin-top: 3px; }
                    .chart-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; background: #f8fafc; margin-bottom: 12px; }
                    .section-title { font-size: 12px; font-weight: 700; color: #1e3a8a; text-transform: uppercase; margin: 10px 0 6px; }
                    .legend-grid { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 11px; margin-bottom: 10px; }
                    .legend-item { display: inline-flex; align-items: center; gap: 5px; }
                    .swatch { width: 12px; height: 12px; border: 1px solid #64748b; border-radius: 2px; display: inline-block; }
                    table { width: 100%; border-collapse: collapse; font-size: 11px; }
                    th { background: #e2e8f0; padding: 5px 8px; border: 1px solid #cbd5e1; text-align: left; }
                    .obs-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; font-size: 12px; min-height: 36px; white-space: pre-wrap; }
                </style>
            </head>
            <body>
                <div class="header">
                    <div class="header-left">
                        <img src="${logoUrl}" alt="Curare Logo" class="logo-img" />
                        <div>
                            <h1 class="title">ODONTOGRAMA — CURARE CENTRO DENTAL</h1>
                            <div class="meta"><strong>Paciente:</strong> ${nombrePaciente}</div>
                        </div>
                    </div>
                    <div style="text-align:right;font-size:11px;color:#475569;">
                        <div><strong>Fecha de impresión:</strong> ${fechaHoy}</div>
                        ${updatedAt ? `<div><strong>Última actualización:</strong> ${formatLocalDateTime(updatedAt)}${updatedBy ? ` (${updatedBy})` : ''}</div>` : ''}
                    </div>
                </div>

                <div class="chart-box">
                    ${renderArchRow(Q1_PERM, Q2_PERM, true)}
                    ${mostrarTemporal ? renderArchRow(Q5_TEMP, Q6_TEMP, true) : ''}
                    <div style="height:1px;background:#cbd5e1;margin:8px 0;"></div>
                    ${mostrarTemporal ? renderArchRow(Q8_TEMP, Q7_TEMP, false) : ''}
                    ${renderArchRow(Q4_PERM, Q3_PERM, false)}
                </div>

                <div class="section-title">Referencias ${usedConditionIds.length > 0 ? '(Condiciones registradas)' : '(Padrón)'}</div>
                <div class="legend-grid">
                    ${legendItems.map(item => `
                        <div class="legend-item">
                            <span class="swatch" style="background:${item.color};"></span>
                            <span>${item.label}</span>
                        </div>
                    `).join('')}
                </div>

                ${markedTeethList.length > 0 ? `
                    <div class="section-title">Detalle por Pieza Dental</div>
                    <table>
                        <thead>
                            <tr><th style="width:90px;text-align:center;">Pieza</th><th>Hallazgos / Tratamientos por Cara</th></tr>
                        </thead>
                        <tbody>${summaryRows}</tbody>
                    </table>
                ` : ''}

                ${observaciones.trim() ? `
                    <div class="section-title">Observaciones Generales</div>
                    <div class="obs-box">${observaciones.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
                ` : ''}
            </body>
            </html>
        `;

        printHtml(html);
    };

    const activePadronItem = PADRON_MAP[selectedCondId];

    const col1 = PADRON_ODONTOGRAMA.filter(i => i.col === 1);
    const col2 = PADRON_ODONTOGRAMA.filter(i => i.col === 2);
    const col3 = PADRON_ODONTOGRAMA.filter(i => i.col === 3);
    const col4 = PADRON_ODONTOGRAMA.filter(i => i.col === 4);

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center py-16 text-gray-500 dark:text-gray-400">
                <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-3"></div>
                <p className="text-sm font-medium">Cargando odontograma del paciente...</p>
            </div>
        );
    }

    return (
        <div className="space-y-5">
            {/* ── Header del Tab ──────────────────────────────────────────────── */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pb-4 border-b border-gray-200 dark:border-gray-700 gap-4">
                <div>
                    <h3 className="text-xl font-bold text-gray-800 dark:text-white flex items-center gap-2">
                        <Sparkles className="text-blue-500" size={24} />
                        <span>Odontograma</span>
                        {hasUnsavedChanges && (
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                                Cambios sin guardar
                            </span>
                        )}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 font-medium">
                        Registro gráfico dental general del paciente
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        onClick={() => setShowManual(true)}
                        className="bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 p-1.5 rounded-full flex items-center justify-center w-[34px] h-[34px] text-sm font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors shadow-sm cursor-pointer"
                        title="Ayuda / Manual"
                    >
                        ?
                    </button>
                    <button
                        onClick={handlePrint}
                        className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-4 rounded-xl shadow-sm hover:shadow transition-all flex items-center gap-2 text-sm cursor-pointer"
                        title="Imprimir Odontograma"
                    >
                        <Printer size={16} />
                        <span>Imprimir</span>
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={saving}
                        className="bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white font-bold py-2 px-5 rounded-xl shadow-md hover:shadow-lg transition-all transform hover:-translate-y-0.5 active:scale-95 flex items-center gap-2 text-sm cursor-pointer"
                    >
                        <Save size={16} />
                        <span>{saving ? 'Guardando...' : 'Guardar Odontograma'}</span>
                    </button>
                </div>
            </div>

            {/* ── Barra de Herramientas ───────────────────────────────────────── */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-gray-50 dark:bg-gray-700/40 p-3 rounded-2xl border border-gray-200 dark:border-gray-700">
                {/* Herramienta activa */}
                <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 bg-white dark:bg-gray-800 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-600 shadow-xs">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                            Herramienta:
                        </span>
                        {isEraser ? (
                            <span className="flex items-center gap-1.5 text-sm font-bold text-rose-600 dark:text-rose-400">
                                <Eraser size={15} /> Borrador
                            </span>
                        ) : activePadronItem ? (
                            <span className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-white">
                                <span
                                    className="w-4 h-4 rounded border border-gray-400 dark:border-gray-500 inline-block shadow-xs"
                                    style={{ backgroundColor: activePadronItem.color }}
                                />
                                {activePadronItem.label}
                            </span>
                        ) : null}
                    </div>

                    {/* Modo Por Cara / Pieza Completa */}
                    <div className="inline-flex rounded-xl bg-gray-200/80 dark:bg-gray-800 p-0.5 border border-gray-300/70 dark:border-gray-600">
                        <button
                            type="button"
                            onClick={() => setPaintMode('face')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                paintMode === 'face'
                                    ? 'bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-xs'
                                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
                            }`}
                            title="Pintar cara individual (5 caras coronales + 6ta cara cervical/raíz)"
                        >
                            <Layers size={14} />
                            <span>Por Cara</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setPaintMode('tooth')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                paintMode === 'tooth'
                                    ? 'bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-xs'
                                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
                            }`}
                            title="Pintar las 5 caras coronales de la pieza en un solo clic"
                        >
                            <Square size={14} />
                            <span>Pieza Completa</span>
                        </button>
                    </div>
                </div>

                {/* Acciones rápidas */}
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setIsEraser(prev => !prev)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            isEraser
                                ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-rose-50 dark:hover:bg-rose-900/20'
                        }`}
                        title="Activar borrador (o haga clic derecho sobre cualquier cara)"
                    >
                        <Eraser size={14} />
                        <span>Borrador</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            setMostrarTemporal(prev => !prev);
                            setHasUnsavedChanges(true);
                        }}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            mostrarTemporal
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20'
                        }`}
                        title="Mostrar u ocultar dentición temporal (niños)"
                    >
                        <Baby size={14} />
                        <span>Dentición Temporal</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleUndo}
                        disabled={historyStack.length === 0}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-40 transition-all cursor-pointer"
                        title="Deshacer último cambio"
                    >
                        <RotateCcw size={14} />
                        <span>Deshacer</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleClearAll}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-gray-800 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all cursor-pointer"
                        title="Limpiar todas las piezas"
                    >
                        <Trash2 size={14} />
                        <span>Limpiar</span>
                    </button>
                </div>
            </div>

            {/* ── Gráfico del Odontograma ─────────────────────────────────────── */}
            <div className="bg-gradient-to-b from-slate-50 to-white dark:from-gray-900/60 dark:to-gray-800/80 p-4 sm:p-5 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-inner">
                {/* Etiquetas de orientación y tooltip en vivo */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs">
                    <span className="font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                        ← Derecha del Paciente
                    </span>
                    <div className="min-h-[24px] flex items-center justify-center">
                        {hoverInfo ? (
                            <span className="px-3 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200 font-semibold text-xs border border-blue-200 dark:border-blue-800">
                                {hoverInfo}
                            </span>
                        ) : (
                            <span className="text-[11px] text-gray-400 dark:text-gray-500 flex items-center gap-1">
                                <Info size={12} /> Clic izquierdo para pintar • Clic derecho para borrar cara
                            </span>
                        )}
                    </div>
                    <span className="font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                        Izquierda del Paciente →
                    </span>
                </div>

                <div className="overflow-x-auto pb-2">
                    <div className="min-w-[820px] flex flex-col items-center gap-3">
                        {/* Arcada Superior Permanente */}
                        <div className="flex items-center justify-center gap-1.5">
                            <div className="flex items-center gap-1">
                                {Q1_PERM.map(tooth => (
                                    <ToothSvg
                                        key={tooth}
                                        tooth={tooth}
                                        isUpper={true}
                                        isRightSide={true}
                                        faces={datos[tooth] || {}}
                                        onFaceClick={handleFaceClick}
                                        onFaceRightClick={handleFaceRightClick}
                                        onHoverInfo={setHoverInfo}
                                    />
                                ))}
                            </div>
                            <div className="w-[2px] h-16 bg-blue-300 dark:bg-blue-700/70 mx-2 rounded-full" />
                            <div className="flex items-center gap-1">
                                {Q2_PERM.map(tooth => (
                                    <ToothSvg
                                        key={tooth}
                                        tooth={tooth}
                                        isUpper={true}
                                        isRightSide={false}
                                        faces={datos[tooth] || {}}
                                        onFaceClick={handleFaceClick}
                                        onFaceRightClick={handleFaceRightClick}
                                        onHoverInfo={setHoverInfo}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* Arcada Superior Temporal (Opcional) */}
                        {mostrarTemporal && (
                            <div className="flex items-center justify-center gap-1.5 pt-1">
                                <div className="flex items-center gap-1">
                                    {Q5_TEMP.map(tooth => (
                                        <ToothSvg
                                            key={tooth}
                                            tooth={tooth}
                                            isUpper={true}
                                            isRightSide={true}
                                            faces={datos[tooth] || {}}
                                            onFaceClick={handleFaceClick}
                                            onFaceRightClick={handleFaceRightClick}
                                            onHoverInfo={setHoverInfo}
                                            isSmall={true}
                                        />
                                    ))}
                                </div>
                                <div className="w-[2px] h-14 bg-indigo-300 dark:bg-indigo-700/70 mx-2 rounded-full" />
                                <div className="flex items-center gap-1">
                                    {Q6_TEMP.map(tooth => (
                                        <ToothSvg
                                            key={tooth}
                                            tooth={tooth}
                                            isUpper={true}
                                            isRightSide={false}
                                            faces={datos[tooth] || {}}
                                            onFaceClick={handleFaceClick}
                                            onFaceRightClick={handleFaceRightClick}
                                            onHoverInfo={setHoverInfo}
                                            isSmall={true}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Línea horizontal divisoria Superior / Inferior */}
                        <div className="w-full max-w-[860px] flex items-center gap-3 my-1">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-gray-500">Sup / Inf</span>
                            <div className="flex-1 h-[1.5px] bg-gradient-to-r from-transparent via-blue-300 dark:via-blue-700 to-transparent" />
                            <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-gray-500">Oclusal</span>
                        </div>

                        {/* Arcada Inferior Temporal (Opcional) */}
                        {mostrarTemporal && (
                            <div className="flex items-center justify-center gap-1.5 pb-1">
                                <div className="flex items-center gap-1">
                                    {Q8_TEMP.map(tooth => (
                                        <ToothSvg
                                            key={tooth}
                                            tooth={tooth}
                                            isUpper={false}
                                            isRightSide={true}
                                            faces={datos[tooth] || {}}
                                            onFaceClick={handleFaceClick}
                                            onFaceRightClick={handleFaceRightClick}
                                            onHoverInfo={setHoverInfo}
                                            isSmall={true}
                                        />
                                    ))}
                                </div>
                                <div className="w-[2px] h-14 bg-indigo-300 dark:bg-indigo-700/70 mx-2 rounded-full" />
                                <div className="flex items-center gap-1">
                                    {Q7_TEMP.map(tooth => (
                                        <ToothSvg
                                            key={tooth}
                                            tooth={tooth}
                                            isUpper={false}
                                            isRightSide={false}
                                            faces={datos[tooth] || {}}
                                            onFaceClick={handleFaceClick}
                                            onFaceRightClick={handleFaceRightClick}
                                            onHoverInfo={setHoverInfo}
                                            isSmall={true}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Arcada Inferior Permanente */}
                        <div className="flex items-center justify-center gap-1.5">
                            <div className="flex items-center gap-1">
                                {Q4_PERM.map(tooth => (
                                    <ToothSvg
                                        key={tooth}
                                        tooth={tooth}
                                        isUpper={false}
                                        isRightSide={true}
                                        faces={datos[tooth] || {}}
                                        onFaceClick={handleFaceClick}
                                        onFaceRightClick={handleFaceRightClick}
                                        onHoverInfo={setHoverInfo}
                                    />
                                ))}
                            </div>
                            <div className="w-[2px] h-16 bg-blue-300 dark:bg-blue-700/70 mx-2 rounded-full" />
                            <div className="flex items-center gap-1">
                                {Q3_PERM.map(tooth => (
                                    <ToothSvg
                                        key={tooth}
                                        tooth={tooth}
                                        isUpper={false}
                                        isRightSide={false}
                                        faces={datos[tooth] || {}}
                                        onFaceClick={handleFaceClick}
                                        onFaceRightClick={handleFaceRightClick}
                                        onHoverInfo={setHoverInfo}
                                    />
                                ))}
                            </div>
                        </div>
                    </div>
                </div>

                {updatedAt && (
                    <div className="mt-3 pt-2.5 border-t border-gray-200/80 dark:border-gray-700/80 flex items-center justify-end gap-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                        <Clock size={13} className="text-blue-500 flex-shrink-0" />
                        <span>
                            Última actualización:{' '}
                            <strong className="text-gray-700 dark:text-gray-200">{formatLocalDateTime(updatedAt)}</strong>
                            {updatedBy ? ` por ${updatedBy}` : ''}
                        </span>
                    </div>
                )}
            </div>

            {/* ── Padrón Odontograma (4 columnas exactas) ─────────────────────── */}
            <div className="bg-white dark:bg-gray-800 p-4 sm:p-5 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-gray-100 dark:border-gray-700">
                    <h4 className="font-bold text-blue-700 dark:text-blue-400 text-sm uppercase tracking-wider flex items-center gap-2">
                        <span>Padrón Odontograma</span>
                    </h4>
                    <span className="text-[11px] text-gray-500 dark:text-gray-400">
                        Seleccione un color para pintar las caras del diente
                    </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-1.5">
                    {[col1, col2, col3, col4].map((column, colIdx) => (
                        <div key={colIdx} className="flex flex-col gap-1.5">
                            {column.map(item => {
                                const isSelected = !isEraser && selectedCondId === item.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handleSelectPadron(item)}
                                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-all cursor-pointer border ${
                                            isSelected
                                                ? 'bg-blue-50 dark:bg-blue-900/40 border-blue-500 ring-2 ring-blue-400/50 shadow-xs'
                                                : 'bg-gray-50/70 dark:bg-gray-700/30 border-gray-200/80 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700/70'
                                        }`}
                                    >
                                        <span
                                            className={`text-xs leading-tight truncate ${
                                                isSelected
                                                    ? 'font-bold text-blue-800 dark:text-blue-200'
                                                    : 'font-medium text-gray-700 dark:text-gray-200'
                                            }`}
                                        >
                                            {item.label}
                                        </span>
                                        <span
                                            className="w-7 h-5 rounded-md border border-gray-400 dark:border-gray-500 flex-shrink-0 shadow-xs"
                                            style={{ backgroundColor: item.color }}
                                        />
                                    </button>
                                );
                            })}
                        </div>
                    ))}
                </div>
            </div>

            {/* ── Resumen de Piezas Marcadas + Observaciones ──────────────────── */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Resumen de piezas */}
                <div className="bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm flex flex-col">
                    <div className="flex items-center justify-between mb-3">
                        <h4 className="font-bold text-gray-800 dark:text-white text-sm flex items-center gap-2">
                            <CheckCircle2 size={16} className="text-blue-500" />
                            <span>Resumen de Piezas Registradas ({markedTeethList.length})</span>
                        </h4>
                    </div>

                    {markedTeethList.length === 0 ? (
                        <div className="flex-1 flex items-center justify-center py-6 text-xs text-gray-400 italic bg-gray-50 dark:bg-gray-700/30 rounded-xl">
                            No hay piezas marcadas en el odontograma todavía.
                        </div>
                    ) : (
                        <div className="max-h-[220px] overflow-y-auto space-y-2 pr-1">
                            {markedTeethList.map(([tooth, faces]) => (
                                <div
                                    key={tooth}
                                    className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-gray-50 dark:bg-gray-700/40 border border-gray-200/80 dark:border-gray-600/60"
                                >
                                    <div className="flex items-start gap-2.5 flex-wrap">
                                        <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white font-bold text-xs flex-shrink-0">
                                            Pza. {tooth}
                                        </span>
                                        <div className="flex flex-wrap gap-1.5">
                                            {Object.entries(faces).map(([face, condId]) => {
                                                const item = PADRON_MAP[condId];
                                                if (!item) return null;
                                                return (
                                                    <span
                                                        key={face}
                                                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-[11px] font-medium text-gray-700 dark:text-gray-200"
                                                    >
                                                        <span
                                                            className="w-2.5 h-2.5 rounded-xs border border-gray-400"
                                                            style={{ backgroundColor: item.color }}
                                                        />
                                                        <strong className="text-gray-900 dark:text-white">
                                                            {getShortFaceCode(tooth, face as FaceKey)}:
                                                        </strong>
                                                        <span>{item.label}</span>
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleClearTooth(tooth)}
                                        className="text-gray-400 hover:text-red-500 transition-colors p-1 cursor-pointer flex-shrink-0"
                                        title={`Limpiar pieza ${tooth}`}
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Observaciones generales */}
                <div className="bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm flex flex-col">
                    <label className="font-bold text-gray-800 dark:text-white text-sm mb-2 block">
                        Observaciones Generales del Odontograma
                    </label>
                    <textarea
                        value={observaciones}
                        onChange={(e) => {
                            setObservaciones(e.target.value);
                            setHasUnsavedChanges(true);
                        }}
                        rows={6}
                        placeholder="Escriba aquí notas clínicas adicionales, diagnóstico general o detalles relevantes del odontograma..."
                        className="w-full flex-1 rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/50 text-gray-800 dark:text-gray-100 p-3 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none"
                    />
                </div>
            </div>

            <ManualModal
                isOpen={showManual}
                onClose={() => setShowManual(false)}
                title="Manual del Odontograma"
                sections={manualSections}
            />
        </div>
    );
};

export default PacienteTabOdontograma;
