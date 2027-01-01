import React, { useState, useEffect } from 'react';
import api from '../services/api';
import Swal from 'sweetalert2';
import type { Paciente, Arancel } from '../types';
import ManualModal, { type ManualSection } from './ManualModal';
import { formatCurrency } from '../utils/formatters';
import SearchableSelect from './SearchableSelect';
import PresupuestoVoiceAssistant from './PresupuestoVoiceAssistant';
import type { ParsedVoicePresupuestoItem } from '../utils/speechPresupuestoParser';

export const countDentalPieces = (str?: string | null): number => {
    if (!str || !str.trim()) return 1;
    const pieces = str
        .replace(/\b(?:piezas?|dientes?|elementos?)\b/gi, ' ')
        .replace(/\b(?:y|e)\b/gi, ' ')
        .split(/[/,;\-\s]+/)
        .map(p => p.trim())
        .filter(Boolean);
    return pieces.length > 0 ? pieces.length : 1;
};

interface DetalleItem {
    id?: number;
    arancelId: number;
    codigo: string;
    tratamiento: string;
    precioUnitario: number;
    tc: number;
    piezas: string;
    cantidad: number;
    subTotal: number;
    descuento: number;
    total: number;
    posible: boolean;
    precio?: string;
}

interface PresupuestoFormProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    id: string; // pacienteId
    proformaId?: string | number;
    isReadOnly?: boolean;
}

const PresupuestoForm: React.FC<PresupuestoFormProps> = ({
    isOpen,
    onClose,
    onSuccess,
    id,
    proformaId,
    isReadOnly = false
}) => {

    const [paciente, setPaciente] = useState<Paciente | null>(null);
    const [aranceles, setAranceles] = useState<Arancel[]>([]);
    const [detalles, setDetalles] = useState<DetalleItem[]>([]);
    const [nota, setNota] = useState('');
    const [fecha, setFecha] = useState(() => {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    });
    const [aprobado, setAprobado] = useState(false);
    const [numero, setNumero] = useState<number | null>(null);
    const [historiaClinica, setHistoriaClinica] = useState<any[]>([]);

    // Form state for new item
    const [selectedArancelId, setSelectedArancelId] = useState<number>(0);
    const [precioType, setPrecioType] = useState<'precio1' | 'precio2'>('precio1');
    const [customPrecioUnitario, setCustomPrecioUnitario] = useState<number | string>('');
    const [piezas, setPiezas] = useState('');
    const [cantidad, setCantidad] = useState<number | string>(1);
    const [descuento, setDescuento] = useState(0);
    const [posible, setPosible] = useState(false);
    const [showManual, setShowManual] = useState(false);
    const [editingIndex, setEditingIndex] = useState<number | null>(null);

    const manualSections: ManualSection[] = [
        {
            title: 'Dictado por Voz Inteligente',
            content: 'Active el micrófono para dictar tratamientos sin escribir. Puede decir el nombre del procedimiento, piezas dentales, cantidad, descuento o si es posible. Ejemplos con aranceles reales:\n• "Obturación de resina compuesta en piezas 16 y 17"\n• "Limpieza dental cantidad 1"\n• "Corona de resina en pieza 24 con 10% de descuento"\n• "Extracción dentaria 3er molar superior pieza 18 posible"\n• "Carilla directa de resina estetica pieza 21 precio 2"\n• Diga "Agregar" para confirmar o active "Agregar automático".'
        },
        {
            title: 'Agregar Tratamientos Manuales',
            content: 'Agregue tratamientos del arancel al presupuesto. Puede especificar elementos dentales, cantidad, descuentos y marcar tratamientos como "posibles".'
        },
        {
            title: 'Aprobar Presupuesto',
            content: 'Una vez aprobado, el presupuesto queda bloqueado para edición y se genera un número de presupuesto oficial. Solo usuarios autorizados pueden aprobar.'
        },
        {
            title: 'Tratamientos Posibles',
            content: 'Marque tratamientos como "posibles" si aún no están confirmados. Estos aparecerán diferenciados en el presupuesto final.'
        }
    ];

    useEffect(() => {
        if (isOpen) {
            setDetalles([]);
            setNota('');
            const today = new Date();
            setFecha(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
            setAprobado(false);
            setNumero(null);
            setSelectedArancelId(0);
            setCustomPrecioUnitario('');
            setPiezas('');
            setCantidad(1);
            setDescuento(0);
            setPosible(false);
            setEditingIndex(null);
            
            fetchAranceles();

            if (id) {
                fetchPaciente(Number(id));
                fetchHistoriaClinica(Number(id));
            }
            if (proformaId) {
                fetchProforma(Number(proformaId));
            }
        }
    }, [isOpen, id, proformaId]);

    const fetchHistoriaClinica = async (pacienteId: number) => {
        try {
            const response = await api.get(`/historia-clinica/paciente/${pacienteId}`);
            setHistoriaClinica(response.data || []);
        } catch (error) {
            console.error('Error fetching historia clinica:', error);
        }
    };

    const fetchProforma = async (proformaId: number) => {
        try {
            const response = await api.get(`/proformas/${proformaId}`);
            const data = response.data;
            setNota(data.nota);
            setFecha(data.fecha.split('T')[0]);
            setAprobado(data.aprobado);
            setNumero(data.numero);
            if (data.detalles) {
                const mappedDetalles = data.detalles.map((d: any) => ({
                    id: d.id,
                    arancelId: d.arancel?.id || null,
                    codigo: d.arancel?.codigo || d.arancel?.id?.toString() || '',
                    tratamiento: d.arancel?.detalle || d.precio || 'Tratamiento sin arancel',
                    precioUnitario: Number(d.precioUnitario || 0),
                    tc: Number(d.tc || 1),
                    piezas: d.piezas || '',
                    cantidad: Number(d.cantidad || 1),
                    subTotal: Number(d.subTotal || 0),
                    descuento: Number(d.descuento || 0),
                    total: Number(d.total || 0),
                    posible: Boolean(d.posible),
                    precio: d.precio
                }));
                setDetalles(mappedDetalles);
            }
        } catch (error) {
            console.error('Error fetching proforma:', error);
            Swal.fire('Error', 'Error al cargar el presupuesto para editar', 'error');
        }
    };

    const fetchPaciente = async (pacienteId: number) => {
        try {
            const response = await api.get(`/pacientes/${pacienteId}`);
            setPaciente(response.data);
        } catch (error) {
            console.error('Error fetching paciente:', error);
        }
    };

    const fetchAranceles = async () => {
        try {
            const response = await api.get<any>('/arancel?limit=2000');
            const list = Array.isArray(response.data) 
                ? response.data 
                : (response.data?.data || []);
            setAranceles(list);
        } catch (error) {
            console.error('Error fetching aranceles:', error);
        }
    };

    const handleSelectArancel = (id: number) => {
        setSelectedArancelId(id);
        const arancel = aranceles.find(a => a.id === id);
        if (arancel) {
            setPrecioType('precio1');
            setCustomPrecioUnitario(Number(arancel.precio1 || 0));
        } else {
            setCustomPrecioUnitario('');
        }
    };

    const handlePrecioTypeChange = (type: 'precio1' | 'precio2') => {
        setPrecioType(type);
        const arancel = aranceles.find(a => a.id === Number(selectedArancelId));
        if (arancel) {
            const p = type === 'precio1' ? Number(arancel.precio1) : Number(arancel.precio2);
            setCustomPrecioUnitario(p);
        }
    };

    const handleAddItem = () => {
        if (!selectedArancelId) return;

        const arancel = aranceles.find(a => a.id === Number(selectedArancelId));
        if (!arancel) return;

        const parsedCustom = parseFloat(String(customPrecioUnitario).replace(',', '.'));
        const parsedDesc = parseFloat(String(descuento).replace(',', '.'));

        const precio = customPrecioUnitario !== '' && !isNaN(parsedCustom)
            ? parsedCustom
            : (precioType === 'precio1' ? Number(arancel.precio1) : Number(arancel.precio2));

        const descNum = isNaN(parsedDesc) ? 0 : parsedDesc;
        const cantNum = Math.max(1, Number(cantidad) || 1);

        const subTotal = precio * cantNum;
        const descuentoAmount = (subTotal * descNum) / 100;
        const total = subTotal - descuentoAmount;

        const newItem: DetalleItem = {
            id: editingIndex !== null ? detalles[editingIndex].id : undefined,
            arancelId: arancel.id,
            codigo: arancel.id.toString(),
            tratamiento: arancel.detalle,
            precioUnitario: precio,
            tc: Number(arancel.tc),
            piezas,
            cantidad: cantNum,
            subTotal,
            descuento: descNum,
            total,
            posible,
            precio: precioType === 'precio1' ? '1' : '2'
        };

        if (editingIndex !== null) {
            const updatedDetalles = [...detalles];
            updatedDetalles[editingIndex] = newItem;
            setDetalles(updatedDetalles);
            setEditingIndex(null);
        } else {
            setDetalles([...detalles, newItem]);
            setAprobado(false);
        }

        setSelectedArancelId(0);
        setCustomPrecioUnitario('');
        setPiezas('');
        setCantidad(1);
        setDescuento(0);
        setPosible(false);
    };

    const handleRemoveItem = (index: number) => {
        const newDetalles = [...detalles];
        newDetalles.splice(index, 1);
        setDetalles(newDetalles);
        setAprobado(false);

        if (editingIndex === index) {
            cancelEdit();
        } else if (editingIndex !== null && index < editingIndex) {
            setEditingIndex(editingIndex - 1);
        }
    };

    const handleEditItem = (index: number) => {
        const item = detalles[index];
        setEditingIndex(index);

        setSelectedArancelId(item.arancelId);
        setCustomPrecioUnitario(item.precioUnitario);
        setPiezas(item.piezas);
        setCantidad(item.cantidad);
        setDescuento(item.descuento);
        setPosible(item.posible);

        const arancel = aranceles.find(a => a.id === item.arancelId);
        if (item.precio === '2' || item.precio === 'precio2') {
            setPrecioType('precio2');
        } else if (item.precio === '1' || item.precio === 'precio1') {
            setPrecioType('precio1');
        } else if (arancel) {
            if (Number(item.precioUnitario) === Number(arancel.precio2)) {
                setPrecioType('precio2');
            } else {
                setPrecioType('precio1');
            }
        }
    };

    const cancelEdit = () => {
        setEditingIndex(null);
        setSelectedArancelId(0);
        setCustomPrecioUnitario('');
        setPiezas('');
        setCantidad(1);
        setDescuento(0);
        setPosible(false);
    };

    const handleVoiceAddItem = (item: ParsedVoicePresupuestoItem) => {
        const newItem: DetalleItem = {
            arancelId: item.arancel.id,
            codigo: item.arancel.id.toString(),
            tratamiento: item.arancel.detalle,
            precioUnitario: item.precioUnitario,
            tc: Number(item.arancel.tc || 1),
            piezas: item.piezas,
            cantidad: item.cantidad,
            subTotal: item.subTotal,
            descuento: item.descuento,
            total: item.total,
            posible: item.posible
        };
        setDetalles(prev => [...prev, newItem]);
        setAprobado(false);
    };

    const handleVoiceRemoveLast = () => {
        setDetalles(prev => {
            if (prev.length === 0) return prev;
            return prev.slice(0, prev.length - 1);
        });
        setAprobado(false);
    };

    const isItemCompleted = (item: DetalleItem) => {
        // Check if matching history has estadoPresupuesto = 'terminado'
        const presupuestoTerminado = historiaClinica.some(h => {
            if (h.estadoPresupuesto !== 'terminado') return false;
            if (h.proformaDetalleId && item.id) {
                return h.proformaDetalleId === item.id;
            }
            if (proformaId && h.proformaId === Number(proformaId)) {
                return h.tratamiento === item.tratamiento;
            }
            return false;
        });
        if (presupuestoTerminado) return true;

        const matchingHistory = historiaClinica.filter(h => {
            if (h.estadoTratamiento !== 'terminado') return false;
            if (h.proformaDetalleId) {
                return item.id && h.proformaDetalleId === item.id;
            }
            if (proformaId && h.proformaId === Number(proformaId)) {
                return h.tratamiento === item.tratamiento;
            }
            return false;
        });
        const totalCompleted = matchingHistory.reduce((sum, h) => sum + (h.cantidad || 0), 0);
        return totalCompleted >= item.cantidad;
    };

    const calculateTotal = () => {
        return detalles.reduce((sum, item) => sum + (item.posible ? 0 : item.total), 0);
    };

    const previewSubTotal = (() => {
        const arancel = aranceles.find(a => a.id === Number(selectedArancelId));
        const parsedCustom = parseFloat(String(customPrecioUnitario).replace(',', '.'));
        const precio = customPrecioUnitario !== '' && !isNaN(parsedCustom)
            ? parsedCustom
            : arancel
                ? (precioType === 'precio1' ? Number(arancel.precio1 || 0) : Number(arancel.precio2 || 0))
                : 0;
        if (!precio) return 0;

        const cantNum = cantidad === '' ? 0 : Math.max(0, Number(cantidad) || 0);
        const parsedDesc = parseFloat(String(descuento).replace(',', '.'));
        const descNum = isNaN(parsedDesc) ? 0 : Math.max(0, Math.min(100, parsedDesc));

        const bruto = precio * cantNum;
        return Math.max(0, bruto - (bruto * descNum) / 100);
    })();

    const handleSubmit = async () => {
        if (!paciente) return;

        // Validate nota field
        if (!nota || nota.trim() === '') {
            Swal.fire({
                icon: 'warning',
                title: 'Campo Requerido',
                text: 'Por favor, ingrese una nota o comentario para el presupuesto.',
                confirmButtonText: 'OK',
                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
            });
            return;
        }

        try {
            const payload = {
                pacienteId: paciente.id,
                usuarioId: localStorage.getItem('user') ? JSON.parse(localStorage.getItem('user')!).id : 1,
                nota,
                fecha: new Date(fecha).toISOString(),
                aprobado,
                usuario_aprobado: aprobado ? (localStorage.getItem('user') ? JSON.parse(localStorage.getItem('user')!).id : undefined) : null,
                fecha_aprobado: aprobado ? new Date().toISOString() : null,
                detalles: detalles.map(d => ({
                    id: d.id,
                    arancelId: d.arancelId,
                    precioUnitario: d.precioUnitario,
                    tc: d.tc,
                    piezas: d.piezas,
                    cantidad: d.cantidad,
                    subTotal: d.subTotal,
                    descuento: d.descuento,
                    total: d.total,
                    posible: d.posible,
                    precio: d.precio
                }))
            };

            if (proformaId) {
                await api.patch(`/proformas/${proformaId}`, payload);
                Swal.fire({
                    icon: 'success',
                    title: 'Presupuesto Actualizado',
                    text: 'Presupuesto actualizado exitosamente',
                    timer: 1500,
                    showConfirmButton: false,
                    background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                    color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                });

                const { value: sendEmail } = await Swal.fire({
                    title: '¿Desea enviar un correo a recepción?',
                    icon: 'question',
                    showCancelButton: true,
                    confirmButtonText: 'SÍ',
                    cancelButtonText: 'NO',
                    background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                    color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                });

                if (sendEmail) {
                    try {
                        const receptionistsRes = await api.get('/users/recepcionistas');
                        const receptionists = receptionistsRes.data;

                        if (receptionists && receptionists.length > 0) {
                            const receptionist = receptionists[0];
                            const currentUser = JSON.parse(localStorage.getItem('user') || '{}');

                            await api.post('/correos', {
                                remitente_id: currentUser.id,
                                destinatario_id: receptionist.id,
                                copia_id: null,
                                asunto: `Cambio en presupuesto - ${paciente.paterno} ${paciente.nombre} (Presupuesto #${numero || proformaId})`,
                                mensaje: 'LLAMAR AL PACIENTE PARA NOTIFICARLE QUE HUBO CAMBIOS EN SU PREUSPUESTO.',
                            });

                            Swal.fire({
                                icon: 'success',
                                title: 'Correo Enviado',
                                text: 'Se ha notificado a recepción.',
                                timer: 1500,
                                showConfirmButton: false,
                                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                            });
                        } else {
                            Swal.fire({
                                title: 'Atención',
                                text: 'No se encontró ningún usuario recepcionista configurado.',
                                icon: 'warning',
                                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                            });
                        }
                    } catch (emailError) {
                        console.error('Error sending email:', emailError);
                        Swal.fire({
                            title: 'Error',
                            text: 'No se pudo enviar el correo a recepción.',
                            icon: 'error',
                            background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                            color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                        });
                    }
                }
            } else {
                await api.post('/proformas', payload);
                Swal.fire({
                    icon: 'success',
                    title: 'Presupuesto Guardado',
                    text: 'Presupuesto guardado exitosamente',
                    timer: 1500,
                    showConfirmButton: false,
                    background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                    color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                });
            }
            setTimeout(() => {
                onSuccess();
                onClose();
            }, 1500);
        } catch (error: any) {
            console.error('Error saving proforma:', error);
            const errorMessage = error.response?.data?.message || error.message || 'Error desconocido';
            Swal.fire({
                icon: 'error',
                title: 'Error al Guardar',
                text: errorMessage,
                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
            });
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[1100] p-3 sm:p-4 animate-fade-in">
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-7xl w-full max-h-[95vh] overflow-y-auto border border-gray-100 dark:border-gray-700 relative">
                <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center bg-white dark:bg-gray-800 sticky top-0 z-10">
                    <h3 className="text-xl font-bold text-gray-800 dark:text-white flex items-center gap-2 flex-grow">
                        <span className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-300">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                        </span>
                        {proformaId ? (isReadOnly ? `Ver Presupuesto #${numero}` : `Editar Presupuesto #${numero}`) : 'Registrar Presupuesto'}
                    </h3>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setShowManual(true)}
                            className="bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 p-1.5 rounded-full flex items-center justify-center w-[30px] h-[30px] text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                            title="Ayuda / Manual"
                        >
                            ?
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="text-gray-400 bg-transparent hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 p-2 rounded-full transition-all"
                            title="Cerrar"
                        >
                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                </div>
                <div className="p-6">

            {/* Header: Patient Info */}
            <div className="bg-gray-50 dark:bg-gray-700 p-6 rounded-xl mb-6 shadow-inner border border-gray-100 dark:border-gray-600">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="md:col-span-2">
                        <label className="block text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">Paciente</label>
                        <div className="text-xl font-medium text-gray-800 dark:text-white">
                            {paciente ? `${paciente.paterno} ${paciente.materno} ${paciente.nombre}` : 'Cargando...'}
                        </div>
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">Fecha</label>
                        <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                            </div>
                            <input
                                type="date"
                                value={fecha}
                                onChange={(e) => setFecha(e.target.value)}
                                disabled={isReadOnly}
                                className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-800 text-gray-800 dark:text-white transition-colors disabled:bg-gray-100 dark:disabled:bg-gray-900 disabled:cursor-not-allowed"
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Voice Assistant for Budgeting */}
            {!isReadOnly && (
                <PresupuestoVoiceAssistant
                    aranceles={aranceles}
                    onAddItem={handleVoiceAddItem}
                    onRemoveLastItem={handleVoiceRemoveLast}
                    disabled={isReadOnly}
                />
            )}

            {/* Item Entry Form - Hide in Read Only */}
            {!isReadOnly && (
                <div className={`border border-gray-200 dark:border-gray-700 p-6 rounded-xl mb-6 transition-colors ${editingIndex !== null ? 'bg-blue-50 dark:bg-blue-900/20' : 'bg-white dark:bg-gray-800'}`}>
                    <h4 className="text-lg font-bold mb-4 text-gray-800 dark:text-white flex items-center gap-2">
                        {editingIndex !== null ? (
                            <>
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-blue-500" viewBox="0 0 20 20" fill="currentColor"><path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" /></svg>
                                Editar Tratamiento:
                            </>
                        ) : (
                            <>
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-green-500" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clipRule="evenodd" /></svg>
                                Nuevo Tratamiento:
                            </>
                        )}
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
                        <div className="md:col-span-3">
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tratamiento</label>
                            <SearchableSelect
                                    options={aranceles.map(a => ({ id: a.id, label: a.detalle }))}
                                    value={selectedArancelId}
                                    onChange={(val) => handleSelectArancel(Number(val))}
                                    placeholder="-- Seleccione Tratamiento --"
                                    searchPlaceholder="Buscar tratamiento..."
                                    disabled={editingIndex !== null && detalles[editingIndex] && isItemCompleted(detalles[editingIndex])}
                                    icon={
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-gray-400" viewBox="0 0 20 20" fill="currentColor">
                                            <path fillRule="evenodd" d="M7 2a1 1 0 00-.707 1.707L7 4.172a4 4 0 005.656 0L13.293 3.707a1 1 0 00-1.414-1.414L11 3.172a2 2 0 01-2.828 0L7.707 2.707A1 1 0 007 2zm10 2a1 1 0 011 1v11.586l-2-2a2 2 0 00-2.828 0l-2 2V6a1 1 0 00-2 0v12.586l-2-2a2 2 0 00-2.828 0l-2 2V5a1 1 0 011-1h12z" clipRule="evenodd" />
                                        </svg>
                                    }
                                />

                            <div className="mt-4 flex items-center gap-6">
                                <span className="text-sm font-bold text-gray-700 dark:text-gray-300 uppercase">Precio:</span>
                                <label className="inline-flex items-center cursor-pointer group">
                                    <div className="relative flex items-center">
                                        <input
                                            type="radio"
                                            name="precioType"
                                            value="precio1"
                                            checked={precioType === 'precio1'}
                                            onChange={() => handlePrecioTypeChange('precio1')}
                                            className="peers sr-only"
                                        />
                                        <div className={`w-5 h-5 border-2 border-gray-400 rounded-full group-hover:border-blue-500 transition-colors ${precioType === 'precio1' ? 'border-blue-600 bg-white' : ''}`}>
                                            {precioType === 'precio1' && <div className="w-2.5 h-2.5 bg-blue-600 rounded-full absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2" />}
                                        </div>
                                    </div>
                                    <span className="ml-2 text-gray-700 dark:text-gray-300 group-hover:text-blue-600 transition-colors">
                                        Precio 1{selectedArancelId && aranceles.find(a => a.id === Number(selectedArancelId))?.precio1 ? ` (Bs. ${formatCurrency(aranceles.find(a => a.id === Number(selectedArancelId))!.precio1)})` : ''}
                                    </span>
                                </label>
                                <label className="inline-flex items-center cursor-pointer group">
                                    <div className="relative flex items-center">
                                        <input
                                            type="radio"
                                            name="precioType"
                                            value="precio2"
                                            checked={precioType === 'precio2'}
                                            onChange={() => handlePrecioTypeChange('precio2')}
                                            className="peer sr-only"
                                        />
                                        <div className={`w-5 h-5 border-2 border-gray-400 rounded-full group-hover:border-blue-500 transition-colors ${precioType === 'precio2' ? 'border-blue-600 bg-white' : ''}`}>
                                            {precioType === 'precio2' && <div className="w-2.5 h-2.5 bg-blue-600 rounded-full absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2" />}
                                        </div>
                                    </div>
                                    <span className="ml-2 text-gray-700 dark:text-gray-300 group-hover:text-blue-600 transition-colors">
                                        Precio 2{selectedArancelId && aranceles.find(a => a.id === Number(selectedArancelId))?.precio2 ? ` (Bs. ${formatCurrency(aranceles.find(a => a.id === Number(selectedArancelId))!.precio2)})` : ''}
                                    </span>
                                </label>
                            </div>
                        </div>

                        <div className="hidden">
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Costo Uni. (Bs.)</label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <span className="text-gray-400 font-bold">Bs.</span>
                                </div>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={customPrecioUnitario}
                                    onChange={(e) => setCustomPrecioUnitario(e.target.value)}
                                    placeholder="0.00"
                                    className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 transition-colors disabled:bg-gray-100 dark:disabled:bg-gray-900 disabled:cursor-not-allowed"
                                />
                            </div>
                        </div>

                        {/* Fila única: Pieza | Cantidad | Descuento | Sub Total | Posible */}
                        <div className="md:col-span-3 flex flex-wrap md:flex-nowrap items-end gap-3">
                            {/* Elemento(s) Dental(es) */}
                            <div className="flex-1 min-w-[200px]">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Elemento(s) Dental(es)</label>
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-gray-400" viewBox="0 0 20 20" fill="currentColor">
                                            <path d="M11 17a1 1 0 001.447.894l4-2A1 1 0 0017 15V9.236a1 1 0 00-1.447-.894l-4 2a1 1 0 00-.553.894V17zM15.211 6.276a1 1 0 00-1.219-1.343L8.88 4.5c-.832-.086-1.55.534-1.611 1.343l-.128 1.7a1 1 0 001.218 1.343l5.109-.432c.831-.087 1.55-.534 1.611-1.343l.132-1.7z" />
                                        </svg>
                                    </div>
                                    <input
                                        type="text"
                                        value={piezas}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setPiezas(val);
                                            setCantidad(countDentalPieces(val));
                                        }}
                                        placeholder="Ej. 11, 12, 13..."
                                        className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 transition-colors"
                                    />
                                </div>
                            </div>

                            {/* Cantidad */}
                            <div className="w-28">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Cantidad</label>
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                        <span className="text-gray-400 font-bold">#</span>
                                    </div>
                                    <input
                                        type="number"
                                        min="1"
                                        value={cantidad}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setCantidad(val === '' ? ('' as any) : Number(val));
                                        }}
                                        placeholder="1"
                                        className="w-full pl-8 pr-2 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 transition-colors"
                                    />
                                </div>
                            </div>

                            {/* Descuento */}
                            <div className="w-28">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Desc. (%)</label>
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-gray-400" viewBox="0 0 20 20" fill="currentColor">
                                            <path fillRule="evenodd" d="M5 5a3 3 0 015-2.236A3 3 0 0114.83 6H16a2 2 0 110 4h-5V9a1 1 0 10-2 0v1H4a2 2 0 110-4h1.17C5.06 5.687 5 5.35 5 5zm4 1V5a1 1 0 10-1 1h1zm3 0a1 1 0 10-1-1v1h1z" clipRule="evenodd" />
                                            <path d="M9 11H3v5a2 2 0 002 2h4v-7zM11 18h4a2 2 0 002-2v-5h-6v7z" />
                                        </svg>
                                    </div>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={descuento}
                                        onChange={(e) => setDescuento(e.target.value as any)}
                                        placeholder="0"
                                        className="w-full pl-10 pr-2 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 transition-colors"
                                    />
                                </div>
                            </div>

                            {/* Sub Total (Solo lectura) */}
                            <div className="w-40">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Sub Total</label>
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                        <span className="text-gray-500 dark:text-gray-400 font-bold text-xs">Bs.</span>
                                    </div>
                                    <input
                                        type="text"
                                        readOnly
                                        value={formatCurrency(previewSubTotal)}
                                        tabIndex={-1}
                                        className="w-full pl-9 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-gray-100 dark:bg-gray-900/70 text-gray-800 dark:text-blue-300 font-bold text-right cursor-default focus:outline-none"
                                    />
                                </div>
                            </div>

                            {/* Posible Tratamiento */}
                            <div className="flex items-center pb-1">
                                <label className="flex items-center cursor-pointer text-gray-700 dark:text-gray-300 hover:text-blue-600 transition-colors gap-3 whitespace-nowrap">
                                    <div className="relative flex-shrink-0">
                                        <input
                                            type="checkbox"
                                            checked={posible}
                                            onChange={(e) => setPosible(e.target.checked)}
                                            className="sr-only"
                                        />
                                        <div className={`w-10 h-5 bg-gray-300 rounded-full shadow-inner transition-colors ${posible ? 'bg-orange-400' : ''}`}></div>
                                        <div className={`dot absolute w-5 h-5 bg-white rounded-full shadow -left-1 -top-0 transition-transform ${posible ? 'transform translate-x-full bg-blue-500' : ''}`}></div>
                                    </div>
                                    <span className="font-semibold select-none text-sm">POSIBLE TRATAMIENTO</span>
                                </label>
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-3">
                        <button
                            onClick={handleAddItem}
                            className={`w-full md:w-auto min-w-[200px] py-2 px-4 rounded-lg font-bold text-white text-sm shadow-md transform hover:-translate-y-0.5 transition-all flex items-center justify-center gap-2 ${editingIndex !== null ? 'bg-blue-600 hover:bg-blue-700' : 'bg-orange-500 hover:bg-orange-600'}`}
                        >
                            {editingIndex !== null ? (
                                <>
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v3.257a1 1 0 11-2 0V13.099a6.992 6.992 0 01-8.526-2.146 1 1 0 01.61-1.276z" clipRule="evenodd" /></svg>
                                    Actualizar Tratamiento
                                </>
                            ) : (
                                <>
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 11-2 0v-3H6a1 1 0 110-2h3V6a1 1 0 011-1z" clipRule="evenodd" /></svg>
                                    Agregar Tratamiento
                                </>
                            )}
                        </button>
                        {editingIndex !== null && (
                            <button
                                onClick={cancelEdit}
                                className="bg-gray-500 hover:bg-gray-600 text-white font-semibold py-2 px-4 rounded transition-colors flex items-center gap-2">

                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" /></svg> Cancelar Edición
                            </button>
                        )}
                    </div>
                </div>

            )}

            {/* Items Table */}
            <div className="mb-8">
                <h4 className="text-xl font-bold mb-4 text-gray-800 dark:text-white border-b border-gray-200 dark:border-gray-700 pb-2">Tratamientos del Paciente</h4>
                <div className="overflow-x-auto rounded-lg shadow border border-gray-200 dark:border-gray-700">
                    <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                        <thead className="bg-gray-50 dark:bg-gray-700">
                            <tr>
                                <th scope="col" className="px-4 py-3 text-center text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Nº</th>
                                <th scope="col" className="px-4 py-3 text-left text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Tratamiento</th>
                                <th scope="col" className="px-4 py-3 text-left text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Elemento(s) Dental(es)</th>
                                <th scope="col" className="px-4 py-3 text-center text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Cant.</th>
                                <th scope="col" className="px-4 py-3 text-right text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Precio Unit.</th>
                                <th scope="col" className="px-4 py-3 text-right text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Total</th>
                                <th scope="col" className="px-4 py-3 text-center text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Desc %</th>
                                <th scope="col" className="px-4 py-3 text-right text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Total Neto</th>
                                {!isReadOnly && <th scope="col" className="px-4 py-3 text-center text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Acción</th>}
                            </tr>
                        </thead>
                        <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                            {detalles.map((item, index) => {
                                // Get completed pieces for this treatment
                                const matchingHistory = historiaClinica.filter(h => {
                                    if (h.estadoTratamiento !== 'terminado') return false;
                                    if (h.proformaDetalleId) {
                                        return item.id && h.proformaDetalleId === item.id;
                                    }
                                    if (proformaId && h.proformaId === Number(proformaId)) {
                                        return h.tratamiento === item.tratamiento;
                                    }
                                    return false;
                                });

                                // Check if this specific treatment has estadoPresupuesto = 'terminado'
                                const presupuestoTerminado = historiaClinica.some(h => {
                                    if (h.estadoPresupuesto !== 'terminado') return false;
                                    // Match by proformaDetalleId (most specific)
                                    if (h.proformaDetalleId && item.id) {
                                        return h.proformaDetalleId === item.id;
                                    }
                                    // Match by tratamiento name
                                    if (proformaId && h.proformaId === Number(proformaId)) {
                                        return h.tratamiento === item.tratamiento;
                                    }
                                    return false;
                                });

                                // Extract completed pieces from historia clinica
                                const completedPieces: string[] = [];
                                matchingHistory.forEach(h => {
                                    if (h.pieza) {
                                        const pieces = h.pieza.split('/').map((p: string) => p.trim());
                                        completedPieces.push(...pieces);
                                    }
                                });

                                // Parse pieces from presupuesto
                                const allPiezas = item.piezas ? item.piezas.split(/[/,\-\s]+/).map(p => p.trim()).filter(Boolean) : [];
                                const allPiecesCompleted = allPiezas.length > 0 && allPiezas.every(p => completedPieces.includes(p));

                                // For treatments without specific pieces, use quantity-based completion
                                const totalCompleted = matchingHistory.reduce((sum, h) => sum + (h.cantidad || 0), 0);
                                const isTreatmentCompleted = allPiezas.length > 0 ? allPiecesCompleted : totalCompleted >= item.cantidad;

                                // Treatment is completed if:
                                // 1. This specific treatment has estadoPresupuesto='terminado' in HC, OR
                                // 2. The treatment itself is completed (all pieces or quantity)
                                const isCompleted = presupuestoTerminado || isTreatmentCompleted;

                                // Render pieces with completion status
                                const renderPiezasWithCompletion = () => {
                                    if (!item.piezas) return <span className="text-gray-400">-</span>;

                                    if (allPiezas.length === 0) return <span className="text-gray-400">-</span>;

                                    return (
                                        <span className="inline-flex flex-wrap gap-1">
                                            {allPiezas.map((pieza, idx) => {
                                                const isPiezaCompleted = completedPieces.includes(pieza);
                                                return (
                                                    <React.Fragment key={idx}>
                                                        <span
                                                            className={`${isPiezaCompleted
                                                                ? 'text-green-600 dark:text-green-400 font-bold'
                                                                : 'text-gray-900 dark:text-gray-200'
                                                                }`}
                                                        >
                                                            {pieza}
                                                        </span>
                                                        {idx < allPiezas.length - 1 && <span className="text-gray-400">/</span>}
                                                    </React.Fragment>
                                                );
                                            })}
                                        </span>
                                    );
                                };

                                return (
                                    <tr key={index} className={`transition-colors duration-150 ${editingIndex === index ? 'bg-blue-50 dark:bg-blue-900/40 border-l-4 border-blue-500' : (item.posible ? 'bg-amber-50 dark:bg-amber-900/20' : 'hover:bg-gray-50 dark:hover:bg-gray-700/50')}`}>
                                        <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900 dark:text-gray-200 text-center font-medium">{index + 1}</td>
                                        <td className={`px-4 py-3 whitespace-nowrap text-sm font-medium ${isCompleted ? 'text-green-600 dark:text-green-400' : 'text-gray-900 dark:text-gray-200'}`}>
                                            <div>
                                                {item.tratamiento}
                                                {isCompleted && <span className="ml-2 text-xs bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300 px-2 py-0.5 rounded-full no-underline">COMPLETADO</span>}
                                            </div>
                                            {item.posible && (
                                                <div className="text-xs text-orange-500 dark:text-orange-400 mt-0.5 font-normal uppercase">
                                                    Posible tratamiento
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-sm text-gray-900 dark:text-gray-200">{renderPiezasWithCompletion()}</td>
                                        <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900 dark:text-gray-200 text-center">{item.cantidad}</td>
                                        <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900 dark:text-gray-200 text-right">{formatCurrency(item.precioUnitario)}</td>
                                        <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900 dark:text-gray-200 text-right">{formatCurrency(item.subTotal)}</td>
                                        <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900 dark:text-gray-200 text-center">{item.descuento}%</td>
                                        <td className="px-4 py-3 whitespace-nowrap text-sm font-bold text-gray-900 dark:text-gray-200 text-right">{formatCurrency(item.total)}</td>
                                        {!isReadOnly && (
                                            <td className="px-4 py-3 whitespace-nowrap text-right text-sm font-medium text-center">
                                                <div className="flex justify-center gap-2">
                                                    <button
                                                        onClick={() => handleEditItem(index)}
                                                        className="p-1.5 bg-transparent text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                                                        title="Editar"
                                                        disabled={editingIndex !== null && editingIndex !== index}
                                                    >
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                            <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                                                        </svg>
                                                    </button>
                                                    <button
                                                        onClick={() => handleRemoveItem(index)}
                                                        disabled={isCompleted}
                                                        className="p-1.5 bg-transparent text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                                                        title={isCompleted ? "No se puede eliminar un tratamiento completado" : "Eliminar"}
                                                    >
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                            <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
                                                        </svg>
                                                    </button>
                                                </div>
                                            </td>
                                        )}
                                    </tr>
                                );
                            })}
                            {detalles.length === 0 && (
                                <tr>
                                    <td colSpan={isReadOnly ? 8 : 9} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-800/50 italic">
                                        No se han agregado tratamientos a este presupuesto.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Footer: Total and Note */}
            <div className="flex flex-col lg:flex-row justify-between items-start bg-gray-50 dark:bg-gray-700/50 p-6 rounded-xl border border-gray-100 dark:border-gray-600">
                <div className="flex-1 w-full lg:w-auto lg:mr-8 mb-6 lg:mb-0">
                    <label className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 uppercase tracking-wide flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                        Nota / Observaciones
                    </label>
                    <div className="relative">
                        <textarea
                            value={nota}
                            onChange={(e) => setNota(e.target.value)}
                            disabled={isReadOnly}
                            required
                            placeholder="Ingrese notas adicionales de este presupuesto... (Ej: El paciente requiere radiografía previa)"
                            className="w-full h-32 p-4 pt-3 pl-4 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 dark:disabled:bg-gray-900 disabled:cursor-not-allowed resize-none transition-colors shadow-inner"
                        />
                    </div>
                </div>
                <div className="w-full lg:w-1/3 min-w-[300px]">
                    <div className="bg-white dark:bg-gray-800 p-6 rounded-xl shadow border border-gray-200 dark:border-gray-700">
                        <div className="text-lg font-medium text-gray-500 dark:text-gray-400 mb-1">
                            Total Tratamiento
                        </div>
                        <div className="text-4xl font-extrabold text-gray-900 dark:text-white tracking-tight">
                            Bs. {formatCurrency(calculateTotal())}
                        </div>
                        <div className="mt-8 flex justify-start gap-4 border-t border-gray-200 dark:border-gray-700 pt-6">
                            {!isReadOnly && (
                                <button
                                    onClick={handleSubmit}
                                    className="bg-green-600 hover:bg-green-700 text-white font-bold py-2 px-6 rounded-lg flex items-center justify-center gap-2 transform hover:-translate-y-0.5 transition-all shadow-md"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
                                        <polyline points="17 21 17 13 7 13 7 21"></polyline>
                                        <polyline points="7 3 7 8 15 8"></polyline>
                                    </svg>
                                    {proformaId ? 'Actualizar' : 'Guardar'}
                                </button>
                            )}
                            <button
                                onClick={onClose}
                                className="bg-gray-500 hover:bg-gray-600 text-white font-semibold py-2 px-4 rounded-lg shadow-md transition-all transform hover:-translate-y-0.5 flex items-center justify-center gap-2"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                    <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                                </svg>
                                {isReadOnly ? 'Volver' : 'Cancelar'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
            </div>
            </div>
            <ManualModal
                isOpen={showManual}
                onClose={() => setShowManual(false)}
                title="Manual - Presupuestos"
                sections={manualSections}
            />
        </div>
    );
};
export default PresupuestoForm;
