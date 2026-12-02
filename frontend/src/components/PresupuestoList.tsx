import React, { useEffect, useState, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import api, { getMediaUrl } from '../services/api';
import Swal from 'sweetalert2';
import type { Paciente } from '../types';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateSpanish, formatDateUTC, formatCurrency, numberToWords, formatFullName } from '../utils/formatters';
import ManualModal, { type ManualSection } from './ManualModal';
import PlanTratamientoModal from './PlanTratamientoModal';
import { CheckCircle, FileText, Plus, X, ArrowUp, ArrowDown } from 'lucide-react';
import PresupuestoForm from './PresupuestoForm';
import SignatureModal from './SignatureModal';

import { printPdf } from '../utils/printUtils';

interface Proforma {
    id: number;
    numero: number;
    fecha: string;
    total: number;
    nota: string;
    usuario: { name: string };
    aprobado: boolean;
    detalles: any[];
    usuarioAprobado?: { name: string };
    fecha_aprobado?: string;
    fecha_envio?: string | null;
    tieneFirma?: boolean;
}

const PresupuestoList: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [paciente, setPaciente] = useState<Paciente | null>(null);
    const [proformas, setProformas] = useState<Proforma[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [showManual, setShowManual] = useState(false);
    const [viewProforma, setViewProforma] = useState<Proforma | null>(null);
    const [isPresupuestoModalOpen, setIsPresupuestoModalOpen] = useState(false);
    const [editingProformaId, setEditingProformaId] = useState<number | undefined>();
    const [budgetsWithRelations, setBudgetsWithRelations] = useState<Set<number>>(new Set());
    const [completedBudgets, setCompletedBudgets] = useState<Set<number>>(new Set());
    const [historiaList, setHistoriaList] = useState<any[]>([]);

    // Signature Modal State
    const [showSignatureModal, setShowSignatureModal] = useState(false);
    const [selectedProformaIdForSignature, setSelectedProformaIdForSignature] = useState<number | null>(null);

    // Sorting State (# Pres. o Fecha) - Por defecto ordenado por # Pres. ascendente (1, 2, 3...)
    const [sortField, setSortField] = useState<'numero' | 'fecha'>('numero');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

    const handleSort = (field: 'numero' | 'fecha') => {
        if (sortField === field) {
            setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    const formatDateTime = (dateInput: string | Date | undefined | null): string => {
        if (!dateInput) return '';
        const d = new Date(dateInput);
        if (isNaN(d.getTime())) return '';
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        const hours = String(d.getHours()).padStart(2, '0');
        const minutes = String(d.getMinutes()).padStart(2, '0');
        return `${day}/${month}/${year} ${hours}:${minutes}`;
    };

    // User permissions for WhatsApp budget sending
    const [userPermisos, setUserPermisos] = useState<string[]>(() => {
        const userStored = localStorage.getItem('user');
        if (userStored) {
            try {
                const parsed = JSON.parse(userStored);
                return Array.isArray(parsed.permisos) ? parsed.permisos : [];
            } catch (e) {
                return [];
            }
        }
        return [];
    });

    useEffect(() => {
        const fetchUserData = async () => {
            const userStored = localStorage.getItem('user');
            if (userStored) {
                try {
                    const parsedUser = JSON.parse(userStored);
                    if (parsedUser.id) {
                        const res = await api.get(`/users/${parsedUser.id}`);
                        if (res.data) {
                            localStorage.setItem('user', JSON.stringify(res.data));
                            setUserPermisos(Array.isArray(res.data.permisos) ? res.data.permisos : []);
                        }
                    }
                } catch (e) {
                    console.error('Error fetching user permissions:', e);
                }
            }
        };
        fetchUserData();
    }, []);

    const canSendWhatsApp = !userPermisos.includes('enviar-presupuesto-whatsapp');


    const manualSections: ManualSection[] = [
        {
            title: 'Presupuestos',
            content: 'Gestión de proformas y presupuestos de tratamientos para el paciente. Los presupuestos permiten planificar tratamientos, hacer seguimiento de elementos dentales completados y controlar el estado de finalización.'
        },
        {
            title: 'Nuevo Presupuesto',
            content: 'Cree un nuevo presupuesto seleccionando tratamientos del arancel. Puede especificar los elementos dentales a tratar, agregar notas y generar PDF para entregar al paciente.'
        },
        {
            title: 'Indicadores Visuales',
            content: 'Los presupuestos terminados aparecen con las columnas "# Pres." y "Fecha" tachadas en verde. Esto indica que todos los tratamientos del plan han sido completados en Historia Clínica.'
        },
        {
            title: 'Seguimiento de Elementos Dentales',
            content: 'Al ver o editar un presupuesto, los elementos dentales completados aparecen tachados en verde. Solo cuando TODOS los elementos dentales de un tratamiento están terminados, el tratamiento completo se marca como finalizado.'
        },
        {
            title: 'Aprobación',
            content: 'Los presupuestos pueden ser aprobados ingresando un código de seguridad. Una vez aprobados, pueden ser utilizados en Historia Clínica y Agenda para registrar tratamientos realizados.'
        },
        {
            title: 'Acciones Disponibles',
            content: 'Ver/Editar presupuesto, Aprobar, Eliminar (solo si no tiene pagos o historia clínica), Enviar por WhatsApp, Imprimir PDF, y Exportar a Excel.'
        },
        {
            title: 'Estados del Presupuesto',
            content: 'Un presupuesto puede estar: Pendiente (sin aprobar), Aprobado (listo para usar), En Proceso (con tratamientos iniciados), o Terminado (todos los tratamientos completados).'
        }
    ];

    const filteredProformas = useMemo(() => {
        return proformas.filter(p =>
            (p.numero !== undefined && p.numero !== null && p.numero.toString().includes(searchTerm)) ||
            (p.nota && p.nota.toLowerCase().includes(searchTerm.toLowerCase())) ||
            (p.fecha && p.fecha.includes(searchTerm))
        );
    }, [proformas, searchTerm]);

    const sortedProformas = useMemo(() => {
        return [...filteredProformas].sort((a, b) => {
            const numA = Number(a.numero) || 0;
            const numB = Number(b.numero) || 0;
            if (sortField === 'fecha') {
                const dateA = String(a.fecha || '').split('T')[0];
                const dateB = String(b.fecha || '').split('T')[0];
                const cmp = dateA.localeCompare(dateB);
                if (cmp !== 0) return sortOrder === 'asc' ? cmp : -cmp;
            }
            return sortOrder === 'asc' ? numA - numB : numB - numA;
        });
    }, [filteredProformas, sortField, sortOrder]);

    useEffect(() => {
        if (id) {
            setSortField('numero');
            setSortOrder('asc');
            fetchPaciente(Number(id));
            fetchProformas(Number(id));
        }
    }, [id]);

    // ... (rest of functions)

    // In render:



    const fetchPaciente = async (pacienteId: number) => {
        try {
            const response = await api.get(`/pacientes/${pacienteId}`);
            setPaciente(response.data);
        } catch (error) {
            console.error('Error fetching paciente:', error);
        }
    };

    const fetchProformas = async (pacienteId: number) => {
        try {
            const response = await api.get(`/proformas/paciente/${pacienteId}`);
            setProformas(response.data);

            // Check which budgets have payments or clinical history
            await checkBudgetsWithRelations(response.data.map((p: any) => p.id));
        } catch (error) {
            console.error('Error fetching proformas:', error);
        }
    };

    const checkBudgetsWithRelations = async (proformaIds: number[]) => {
        try {
            const [pagosResponse, historiaResponse] = await Promise.all([
                api.get('/pagos'),
                api.get(`/historia-clinica/paciente/${id}`)
            ]);

            const budgetsWithData = new Set<number>();
            const budgetsCompleted = new Set<number>();

            // Check for payments
            pagosResponse.data.forEach((pago: any) => {
                if (pago.proformaId && proformaIds.includes(pago.proformaId)) {
                    budgetsWithData.add(pago.proformaId);
                }
            });

            // Check for clinical history and completed budgets
            historiaResponse.data.forEach((historia: any) => {
                if (historia.proformaId && proformaIds.includes(historia.proformaId)) {
                    budgetsWithData.add(historia.proformaId);

                    // Check if this budget is marked as terminado
                    if (historia.estadoPresupuesto === 'terminado') {
                        budgetsCompleted.add(historia.proformaId);
                    }
                }
            });

            setHistoriaList(historiaResponse.data || []);
            setBudgetsWithRelations(budgetsWithData);
            setCompletedBudgets(budgetsCompleted);
        } catch (error) {
            console.error('Error checking budget relations:', error);
        }
    };

    const handleApprove = async (proformaId: number) => {
        // 1. Verify if logged-in user has codigo_proforma registered
        const userStr = localStorage.getItem('user');
        const currentUser = userStr ? JSON.parse(userStr) : null;
        let userObj = currentUser;

        if (currentUser?.id) {
            try {
                const res = await api.get(`/users/${currentUser.id}`);
                userObj = res.data;
            } catch (e) {
                console.error('Error fetching user info:', e);
            }
        }

        if (!userObj || !userObj.codigo_proforma) {
            Swal.fire({
                title: 'Atención',
                text: 'Debe registrar primero su código de aprobación en su perfil de usuario.',
                icon: 'warning',
                confirmButtonText: 'OK',
                confirmButtonColor: '#3085d6',
                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
            });
            return;
        }

        const { value: codigo } = await Swal.fire({
            title: 'Aprobar Presupuesto',
            text: 'Ingrese su código de aprobación:',
            input: 'password',
            inputValue: '',
            inputPlaceholder: 'Código de aprobación',
            inputAttributes: {
                autocomplete: 'new-password',
                autoCapitalize: 'off',
                autoCorrect: 'off'
            },
            showCancelButton: true,
            confirmButtonText: 'Aprobar',
            cancelButtonText: 'Cancelar',
            background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
            color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
            inputValidator: (value) => {
                if (!value) {
                    return '¡Debe ingresar el código!';
                }
            }
        });

        if (codigo) {
            try {
                await api.post(`/proformas/${proformaId}/approve`, { codigo });
                Swal.fire({
                    title: '¡Aprobado!',
                    text: 'El presupuesto ha sido aprobado.',
                    icon: 'success',
                    showConfirmButton: false,
                    timer: 1500,
                    background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                    color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                });
                if (id) fetchProformas(Number(id));
            } catch (error: any) {
                console.error('Error approving proforma:', error);
                Swal.fire({
                    title: 'Error',
                    text: error.response?.data?.message || 'Código incorrecto o error del servidor',
                    icon: 'error',
                    showConfirmButton: false,
                    timer: 1500,
                    background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                    color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                });
            }
        }
    };

    const handleDelete = async (proformaId: number) => {
        const result = await Swal.fire({
            title: '¿Está seguro?',
            text: 'Esta acción eliminará el presupuesto permanentemente',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#d33',
            cancelButtonColor: '#3085d6',
            confirmButtonText: 'Sí, eliminar',
            cancelButtonText: 'Cancelar',
            background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
            color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
        });

        if (result.isConfirmed) {
            try {
                await api.delete(`/proformas/${proformaId}`);
                Swal.fire({
                    title: '¡Eliminado!',
                    text: 'El presupuesto ha sido eliminado.',
                    icon: 'success',
                    showConfirmButton: false,
                    timer: 1500,
                    background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                    color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                });
                if (id) fetchProformas(Number(id));
            } catch (error: any) {
                console.error('Error deleting proforma:', error);
                Swal.fire({
                    title: 'Error',
                    text: error.response?.data?.message || 'Error al eliminar el presupuesto',
                    icon: 'error',
                    background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                    color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
                });
            }
        }
    };

    const canDeleteBudget = (proformaId: number) => {
        return !budgetsWithRelations.has(proformaId);
    };

    const handleSendWhatsApp = async (proforma: Proforma, includePaymentInfo: boolean) => {
        const type = includePaymentInfo ? 'Con Pago' : 'Sin Pago';

        Swal.fire({
            title: 'Enviando...',
            text: `Enviando presupuesto (${type}) por WhatsApp...`,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        try {
            // Generate PDF Blob
            const pdfBlob = await generatePDF(proforma, 'blob', includePaymentInfo);

            if (!(pdfBlob instanceof Blob)) {
                throw new Error('Error al generar el PDF');
            }

            const fullPatientName = (formatFullName(paciente) || `${paciente?.nombre || ''} ${paciente?.paterno || ''} ${paciente?.materno || ''}`).trim() || 'Paciente';
            const safeDocName = `${fullPatientName} - Presupuesto #${proforma.numero}`.replace(/[/\\?%*:|"<>]/g, '');

            const formData = new FormData();
            formData.append('file', pdfBlob, `${safeDocName}.pdf`);

            await api.post(`/proformas/${proforma.id}/send-whatsapp`, formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            if (id) {
                fetchProformas(Number(id));
            }

            Swal.fire({
                icon: 'success',
                title: '¡Enviado!',
                text: 'El presupuesto se envió correctamente por WhatsApp',
                timer: 2000,
                showConfirmButton: false,
                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
            });
        } catch (error: any) {
            console.error('Error sending WhatsApp:', error);
            Swal.fire({
                icon: 'error',
                title: 'Error',
                text: error.response?.data?.message || 'Error al enviar por WhatsApp. Verifique que el chatbot esté conectado.',
                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
            });
        }
    };

    const generatePDF = async (
        proforma: Proforma,
        action: 'print' | 'download' | 'blob',
        includePaymentInfo: boolean = true,
        includeSentDate: boolean = false
    ) => {
        // Show loading alert because we are not opening a window immediately
        if (action !== 'blob') {
            Swal.fire({
                title: 'Generando PDF...',
                text: 'Por favor espere',
                allowOutsideClick: false,
                didOpen: () => {
                    Swal.showLoading();
                }
            });
        }

        const doc = new jsPDF();
        
        let patientSignatureBase64 = null;
        try {
            const firmasRes = await api.get(`/firmas/documento/presupuesto/${proforma.id}`);
            const firmas = firmasRes.data || [];
            const patientSignature = firmas.find((s: any) => s.rolFirmante === 'paciente');
            if (patientSignature && patientSignature.firmaData) {
                const url = getMediaUrl(patientSignature.firmaData);
                const response = await fetch(url);
                const blob = await response.blob();
                patientSignatureBase64 = await new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result as string);
                    reader.readAsDataURL(blob);
                });
            }
        } catch (e) {
            console.error('Error al cargar firma:', e);
        }

        const patientName = (formatFullName(paciente) || `${paciente?.nombre || ''} ${paciente?.paterno || ''} ${paciente?.materno || ''}`).trim() || 'Paciente';

        // Dynamic compacting based on number of treatment items
        const numItems = proforma.detalles.length;
        const isVeryLarge = numItems > 10;
        const isLarge = numItems > 5;

        const dateY = 18;
        const salutationY = isVeryLarge ? 44 : isLarge ? 48 : 52;
        const patientY = salutationY + 5;
        const consideracionY = patientY + 8;
        const introY = consideracionY + 5;
        const preNumY = introY + 7;
        const tableStartY = preNumY + 4;

        // 1. Sent date by WhatsApp (Above main date if requested)
        if (includeSentDate && proforma.fecha_envio) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(70, 70, 70);
            doc.text(`Enviado por WhatsApp: ${formatDateTime(proforma.fecha_envio)}`, 196, dateY - 4.5, { align: 'right' });
            doc.setTextColor(0);
        }

        // 1.1 Main Date (Right aligned)
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(0);
        const dateStr = formatDateSpanish(proforma.fecha);
        doc.text(dateStr, 196, dateY, { align: 'right' });

        // 2. Salutation (Lowered to clear the pre-printed clinic letterhead header)
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.text('Señor(a):', 14, salutationY);

        doc.setFont('helvetica', 'bold');
        doc.text(patientName.toUpperCase(), 14, patientY);

        doc.setFont('helvetica', 'normal');
        doc.text('De mi consideración:', 14, consideracionY);
        doc.text('Según los estudios realizados le presentamos el siguiente presupuesto del tratamiento odontológico que Ud. requiere:', 14, introY);

        // 3. Proforma Number
        doc.setFont('helvetica', 'bold');
        doc.text(`Pre. # ${proforma.numero.toString().padStart(2, '0')}`, 196, preNumY, { align: 'right' });

        // 4. Table
        const hasDiscount = proforma.detalles.some(item => item.descuento > 0);

        let tableColumn = ["Descripción", "Elemento Dental", "Cant.", "P.U.", "Total"];
        if (hasDiscount) {
            tableColumn.push("Descuento %", "Total con Dcto %");
        }

        const tableRows: any[] = [];

        proforma.detalles.forEach(item => {
            const detalleArancel = item.arancel?.detalle || 'Tratamiento';
            const description = item.posible ? `${detalleArancel}\n(Posible tratamiento)` : detalleArancel;
            const row = [
                description,
                item.piezas,
                item.cantidad,
                formatCurrency(item.precioUnitario),
                item.posible ? '0,00' : formatCurrency(item.subTotal)
            ];

            if (hasDiscount) {
                row.push(
                    item.posible ? '0' : item.descuento,
                    item.posible ? '0,00' : formatCurrency(item.total)
                );
            }

            tableRows.push(row);
        });

        const columnStyles: any = {
            0: { halign: 'left' }, // Descripción
            1: { halign: 'center' }, // Pieza
            2: { halign: 'center' }, // Cant
            3: { halign: 'right' }, // PU
            4: { halign: 'right' } // Total
        };

        if (hasDiscount) {
            columnStyles[5] = { halign: 'center' }; // Descuento
            columnStyles[6] = { halign: 'right' }; // Total con Dcto
        }

        let penultColX = 0;
        let penultColWidth = 0;
        let lastColX = 0;
        let lastColWidth = 0;

        const tableFontSize = isVeryLarge ? 7.5 : isLarge ? 8 : 8.5;
        const tableCellPadding = isVeryLarge ? 1.0 : isLarge ? 1.3 : 1.8;

        autoTable(doc, {
            head: [tableColumn],
            body: tableRows,
            startY: tableStartY,
            margin: { top: 38, bottom: 20 },
            theme: 'plain',
            styles: {
                fontSize: tableFontSize,
                cellPadding: tableCellPadding,
                lineColor: [0, 0, 0],
                lineWidth: 0.1,
                textColor: [0, 0, 0]
            },
            headStyles: {
                fillColor: [255, 255, 255],
                textColor: [0, 0, 0],
                fontStyle: 'bold',
                halign: 'center',
                lineWidth: 0.1,
                lineColor: [0, 0, 0]
            },
            columnStyles: columnStyles,
            didDrawCell: (data) => {
                if (data.section === 'head') {
                    const lastIndex = tableColumn.length - 1;
                    const penultIndex = tableColumn.length - 2;

                    if (data.column.index === penultIndex) {
                        penultColX = data.cell.x;
                        penultColWidth = data.cell.width;
                    }
                    if (data.column.index === lastIndex) {
                        lastColX = data.cell.x;
                        lastColWidth = data.cell.width;
                    }
                }
            }
        });

        // Totals Row
        let finalY = (doc as any).lastAutoTable.finalY;

        // Fallback static positioning if capture failed
        if (lastColWidth === 0) {
            lastColWidth = 30; lastColX = 165;
            penultColWidth = 30; penultColX = 135;
        }

        const totalRowHeight = isVeryLarge ? 5.5 : 6;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(tableFontSize + 0.5);

        doc.rect(penultColX, finalY, penultColWidth, totalRowHeight);
        doc.rect(lastColX, finalY, lastColWidth, totalRowHeight);

        doc.text('TOTAL Bs.', penultColX + penultColWidth - 2, finalY + (totalRowHeight - 1.5), { align: 'right' });
        const printTotal = proforma.detalles.reduce((sum, item) => sum + (item.posible ? 0 : Number(item.total)), 0);
        doc.text(formatCurrency(printTotal), lastColX + lastColWidth - 2, finalY + (totalRowHeight - 1.5), { align: 'right' });

        finalY += totalRowHeight + (isVeryLarge ? 3 : 5);

        // 5. Amount in Words
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(isVeryLarge ? 7.5 : 8);
        const decimalPart = (printTotal % 1).toFixed(2).substring(2);
        const words = numberToWords(printTotal);
        doc.text(`SON: ${words} ${decimalPart}/100 BOLIVIANOS`, 14, finalY);

        finalY += isVeryLarge ? 4 : 5;

        // 5.1 Proforma Note
        if (proforma.nota) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(isVeryLarge ? 7 : 7.5);
            doc.text('NOTA:', 14, finalY);

            doc.setFont('helvetica', 'normal');
            const splitNote = doc.splitTextToSize(proforma.nota, 165);
            doc.text(splitNote, 28, finalY);

            finalY += (splitNote.length * 3.5) + (isVeryLarge ? 2 : 4);
        }

        // Automatic page break check: If bottom block (Nomenclatura, Sistema de Pago, Nota, Firmas) does not fit comfortably, move to page 2
        const totalNeededBottomHeight = isVeryLarge ? 85 : 95;
        if (finalY + totalNeededBottomHeight > 280) {
            doc.addPage();
            finalY = 38; // Clean start position on second page
        }

        // 6. Nomenclature Diagram
        const nomY = finalY + (isVeryLarge ? 4 : 6);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.text('NOMENCLATURA', 14, nomY + 3);

        const circleX = 60;
        const circleY = nomY + 8;
        const radius = 6.5;

        // Head
        doc.circle(circleX, circleY, radius);

        // Eyes (Grey Diamonds/Ellipses)
        doc.setFillColor(128, 128, 128); // Grey
        // Left Eye
        doc.ellipse(circleX - 2.5, circleY - 1.5, 0.8, 1.6, 'F');
        // Right Eye
        doc.ellipse(circleX + 2.5, circleY - 1.5, 0.8, 1.6, 'F');

        // Mouth/Nose Lines
        doc.setDrawColor(0);
        // Vertical Line (from center downwards)
        doc.line(circleX, circleY + 0.5, circleX, circleY + 5);
        // Horizontal Line (Mouth)
        doc.line(circleX - 3.2, circleY + 3.2, circleX + 3.2, circleY + 3.2);

        // Numbers
        doc.setFontSize(6.5);
        doc.text('1', circleX - 2.8, circleY + 2.0);
        doc.text('2', circleX + 1.5, circleY + 2.0);
        doc.text('3', circleX + 1.5, circleY + 5.2);
        doc.text('4', circleX - 2.8, circleY + 5.2);

        // 7. Payment System / Phases (Placed BELOW Nomenclatura)
        const paymentY = circleY + radius + (isVeryLarge ? 4 : 6);
        let paymentSectionHeight = 12;

        if (includePaymentInfo) {
            doc.setFontSize(8);
            doc.setFont('helvetica', 'bold');
            doc.rect(14, paymentY, 40, 4.5);
            doc.text('SISTEMA DE PAGO', 16, paymentY + 3.2);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.rect(14, paymentY + 4.5, 182, 6.5);
            doc.text('- Cancelación del 50% al inicio. 30% durante el tratamiento. 20% antes de finalizado el mismo.', 16, paymentY + 8.8);
            paymentSectionHeight = 11;
        } else {
            doc.setFontSize(7.5);
            doc.setFont('helvetica', 'normal');

            // Phase A
            doc.rect(14, paymentY, 55, 4);
            doc.text('Fase A Quirurgica: Implante.', 15, paymentY + 3);

            // Phase B
            const textPhaseB = 'Fase B Rehabilitación: Transcurridos 4 a 6 meses de la cirugía se realizará la rehabilitación, es decir muñones y coronas sobre implantes.';
            const splitPhaseB = doc.splitTextToSize(textPhaseB, 178);
            const heightPhaseB = Math.max(splitPhaseB.length * 3.5 + 2, 7.5);

            doc.rect(14, paymentY + 4, 182, heightPhaseB);
            doc.text(splitPhaseB, 15, paymentY + 7.5);
            paymentSectionHeight = 4 + heightPhaseB;
        }

        // 8. Guarantee Note (Flows immediately below Sistema de Pago)
        const guaranteeY = paymentY + paymentSectionHeight + (isVeryLarge ? 3 : 4);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.rect(14, guaranteeY, 182, 6.5);
        doc.text('NOTA: CURARE CENTRO DENTAL garantiza los trabajos realizados si el paciente sigue las', 16, guaranteeY + 2.6);
        doc.text('recomendaciones indicadas y asiste a sus controles periódicos de manera puntual.', 16, guaranteeY + 5.2);

        // 9. Footer Text (Flows immediately below Guarantee Note)
        const footerY = guaranteeY + 10;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.text('El presente presupuesto podría tener modificaciones en el transcurso del tratamiento; el mismo será notificado', 14, footerY);
        doc.text('oportunamente a su persona.', 14, footerY + 3.5);

        doc.text('Presupuesto válido por 15 días.', 14, footerY + 7.5);
        doc.text('En conformidad y aceptando el presente presupuesto, firmo.', 14, footerY + 11.5);

        // 10. Signatures (Generous, comfortable space for doctor and patient signatures)
        const sigY = footerY + (isVeryLarge ? 28 : 34);
        // Left Signature
        doc.line(25, sigY, 85, sigY);
        doc.text('Dr. JOSE ARTIEDA S.', 35, sigY + 5);

        // Right Signature
        if (patientSignatureBase64) {
            doc.addImage(patientSignatureBase64, 'PNG', 130, sigY - 22, 40, 20);
        }
        doc.line(120, sigY, 180, sigY);
        doc.text(patientName, 125, sigY + 5);

        if (includeSentDate && proforma.fecha_envio) {
            const pageCount = (doc as any).internal.getNumberOfPages();
            for (let i = 1; i <= pageCount; i++) {
                doc.setPage(i);
                doc.setFont('helvetica', 'italic');
                doc.setFontSize(7);
                doc.setTextColor(110, 110, 110);
                doc.text(`Enviado por WhatsApp: ${formatDateTime(proforma.fecha_envio)}`, 14, 290);
            }
            doc.setTextColor(0);
        }

        if (action !== 'blob') {
            if (Swal.isVisible()) Swal.close();
        }

        if (action === 'print') {
            printPdf(doc);
        } else if (action === 'download') {
            const fullPatientName = (formatFullName(paciente) || `${paciente?.nombre || ''} ${paciente?.paterno || ''} ${paciente?.materno || ''}`).trim() || 'Paciente';
            const safeDocName = `${fullPatientName} - Presupuesto #${proforma.numero}`.replace(/[/\\?%*:|"<>]/g, '');
            doc.save(`${safeDocName}.pdf`);
        } else if (action === 'blob') {
            return doc.output('blob');
        }
    };

    const handlePrint = async (proforma: Proforma, includePaymentInfo: boolean) => {
        let includeSentDate = false;

        if (proforma.fecha_envio) {
            const result = await Swal.fire({
                title: 'Opciones de Impresión',
                html: `
                    <div class="text-left text-sm space-y-3">
                        <div class="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg border border-emerald-200 dark:border-emerald-800">
                            <div class="text-xs text-emerald-700 dark:text-emerald-300 font-semibold mb-0.5">Fecha y hora de envío registrada:</div>
                            <div class="text-emerald-800 dark:text-emerald-200 font-bold">${formatDateTime(proforma.fecha_envio)}</div>
                        </div>
                        <p class="text-gray-700 dark:text-gray-300">
                            ¿Desea incluir la constancia <strong>"Enviado por WhatsApp"</strong> en el documento impreso?
                        </p>
                        <p class="text-xs text-gray-500 dark:text-gray-400">
                            • <strong>Sí:</strong> Se mostrará <em>"Enviado por WhatsApp: ${formatDateTime(proforma.fecha_envio)}"</em> encima de la fecha.<br/>
                            • <strong>No (Hoja membretada):</strong> Se imprimirá limpio sin datos de envío (ideal para entregar al paciente en papel membretado).
                        </p>
                    </div>
                `,
                icon: 'question',
                showCancelButton: true,
                showDenyButton: true,
                confirmButtonText: 'Sí, incluir fecha de envío',
                denyButtonText: 'No (Hoja membretada)',
                cancelButtonText: 'Cancelar',
                confirmButtonColor: '#16a34a',
                denyButtonColor: '#4b5563',
                cancelButtonColor: '#9ca3af',
                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
            });

            if (result.isDismissed) {
                return;
            }

            includeSentDate = result.isConfirmed;
        }

        await generatePDF(proforma, 'print', includePaymentInfo, includeSentDate);
    };

    const handleDownload = async (proforma: Proforma, includePaymentInfo: boolean) => {
        let includeSentDate = false;

        if (proforma.fecha_envio) {
            const result = await Swal.fire({
                title: 'Opciones de Descarga',
                html: `
                    <div class="text-left text-sm space-y-3">
                        <div class="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg border border-emerald-200 dark:border-emerald-800">
                            <div class="text-xs text-emerald-700 dark:text-emerald-300 font-semibold mb-0.5">Fecha y hora de envío registrada:</div>
                            <div class="text-emerald-800 dark:text-emerald-200 font-bold">${formatDateTime(proforma.fecha_envio)}</div>
                        </div>
                        <p class="text-gray-700 dark:text-gray-300">
                            ¿Desea incluir la constancia <strong>"Enviado por WhatsApp"</strong> en el PDF descargado?
                        </p>
                        <p class="text-xs text-gray-500 dark:text-gray-400">
                            • <strong>Sí:</strong> Se incluirá <em>"Enviado por WhatsApp: ${formatDateTime(proforma.fecha_envio)}"</em> encima de la fecha.<br/>
                            • <strong>No:</strong> Se descargará limpio sin datos de envío.
                        </p>
                    </div>
                `,
                icon: 'question',
                showCancelButton: true,
                showDenyButton: true,
                confirmButtonText: 'Sí, incluir fecha de envío',
                denyButtonText: 'No (Sin fecha de envío)',
                cancelButtonText: 'Cancelar',
                confirmButtonColor: '#16a34a',
                denyButtonColor: '#4b5563',
                cancelButtonColor: '#9ca3af',
                background: document.documentElement.classList.contains('dark') ? '#1f2937' : '#fff',
                color: document.documentElement.classList.contains('dark') ? '#f3f4f6' : '#000',
            });

            if (result.isDismissed) {
                return;
            }

            includeSentDate = result.isConfirmed;
        }

        await generatePDF(proforma, 'download', includePaymentInfo, includeSentDate);
    };

    return (
        <div className="space-y-4">
            {/* Header del Tab */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pb-4 border-b border-gray-200 dark:border-gray-700 gap-4 mb-6 no-print">
                <div>
                    <h3 className="text-xl font-bold text-gray-800 dark:text-white flex items-center gap-2">
                        <FileText className="text-blue-500" size={22} />
                        <span>Planes de Tratamiento &amp; Presupuestos</span>
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 font-medium">
                        Gestión de proformas, presupuestos odontológicos y planes de tratamiento del paciente
                    </p>
                </div>
                <div className="flex flex-wrap gap-2 justify-center md:justify-end items-center">
                    <button
                        onClick={() => setShowManual(true)}
                        className="bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 p-1.5 rounded-full flex items-center justify-center w-[30px] h-[30px] text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                        title="Ayuda / Manual"
                    >
                        ?
                    </button>
                    <button
                        onClick={() => {
                            setEditingProformaId(undefined);
                            setIsPresupuestoModalOpen(true);
                        }}
                        className="px-4 py-2 bg-green-600 hover:bg-green-700 active:scale-95 text-white hover:text-white no-underline hover:no-underline rounded-xl font-bold shadow-md transition-all transform hover:-translate-y-0.5 flex items-center gap-2 text-sm cursor-pointer"
                    >
                        <Plus size={18} />
                        <span>Nuevo Presupuesto</span>
                    </button>
                </div>
            </div>

            {/* Search Bar */}
            <div className="mb-6 flex flex-wrap gap-4 items-center justify-between bg-gray-50 dark:bg-gray-700/50 p-4 rounded-xl shadow-inner border border-gray-100 dark:border-gray-600 no-print">
                <div className="flex items-center gap-2 w-full md:w-auto flex-grow max-w-md">
                    <div className="relative flex-grow">
                        <input
                            type="text"
                            placeholder="Buscar por número, nota o fecha..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-300 text-gray-800 dark:text-gray-100 bg-white dark:bg-gray-800 text-sm"
                        />
                        <svg className="w-5 h-5 text-gray-400 absolute left-3 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
                        </svg>
                    </div>
                    {searchTerm && (
                        <button
                            type="button"
                            onClick={() => setSearchTerm('')}
                            className="px-3 py-2 bg-gray-500 hover:bg-gray-600 text-white font-bold rounded-lg shadow-sm transition-all text-xs flex items-center gap-1 shrink-0"
                        >
                            <X size={14} />
                            <span>Limpiar</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Record Count */}
            {sortedProformas.length > 0 && (
                <div className="mb-4 px-4 text-sm text-gray-600 dark:text-gray-400 flex flex-wrap items-center justify-between gap-2">
                    <div>
                        Mostrando <strong>{sortedProformas.length}</strong> {sortedProformas.length === 1 ? 'presupuesto' : 'presupuestos'}
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                        Orden:{' '}
                        <strong>
                            {sortField === 'fecha'
                                ? (sortOrder === 'desc' ? 'Fecha Descendente (más reciente a más antigua)' : 'Fecha Ascendente (más antigua a más reciente)')
                                : (sortOrder === 'desc' ? 'Descendente (# mayor a menor)' : 'Ascendente (# menor a mayor)')}
                        </strong>
                    </div>
                </div>
            )}

            <div className="overflow-x-auto rounded-lg shadow-md border border-gray-200 dark:border-gray-700">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead className="bg-gray-50 dark:bg-gray-700">
                        <tr>
                            <th
                                className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider select-none cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors"
                                onClick={() => handleSort('numero')}
                                title="Clic para ordenar por # Pres. (ASC / DESC)"
                            >
                                <div className="flex items-center gap-2">
                                    <span># Pres.</span>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleSort('numero');
                                        }}
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors ${
                                            sortField === 'numero'
                                                ? 'bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 border-blue-200 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-800'
                                                : 'bg-gray-100 dark:bg-gray-600/60 text-gray-500 dark:text-gray-300 border-gray-300 dark:border-gray-500 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-300'
                                        }`}
                                        title={sortField === 'numero'
                                            ? `Orden: ${sortOrder === 'asc' ? 'Ascendente (1 → 9)' : 'Descendente (9 → 1)'}. Clic para cambiar.`
                                            : 'Clic para ordenar por # Pres.'}
                                    >
                                        {sortField === 'numero' && sortOrder === 'desc' ? (
                                            <>
                                                <ArrowDown size={12} strokeWidth={2.5} />
                                                <span>DESC</span>
                                            </>
                                        ) : (
                                            <>
                                                <ArrowUp size={12} strokeWidth={2.5} />
                                                <span>ASC</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </th>
                            <th
                                className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider select-none cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors"
                                onClick={() => handleSort('fecha')}
                                title="Clic para ordenar por Fecha (ASC / DESC)"
                            >
                                <div className="flex items-center gap-2">
                                    <span>Fecha</span>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleSort('fecha');
                                        }}
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors ${
                                            sortField === 'fecha'
                                                ? 'bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 border-blue-200 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-800'
                                                : 'bg-gray-100 dark:bg-gray-600/60 text-gray-500 dark:text-gray-300 border-gray-300 dark:border-gray-500 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-300'
                                        }`}
                                        title={sortField === 'fecha'
                                            ? `Orden: ${sortOrder === 'asc' ? 'Fecha Ascendente' : 'Fecha Descendente'}. Clic para cambiar.`
                                            : 'Clic para ordenar por Fecha'}
                                    >
                                        {sortField === 'fecha' && sortOrder === 'desc' ? (
                                            <>
                                                <ArrowDown size={12} strokeWidth={2.5} />
                                                <span>DESC</span>
                                            </>
                                        ) : (
                                            <>
                                                <ArrowUp size={12} strokeWidth={2.5} />
                                                <span>ASC</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Registrado Por</th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Total (Bs.)</th>
                            <th className="px-6 py-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Aprobado</th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Nota</th>
                            {canSendWhatsApp && (
                                <th className="px-6 py-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider no-print">Enviar</th>
                            )}
                            <th className="px-6 py-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider no-print">Imprimir</th>
                            <th className="px-6 py-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider no-print">Exportar</th>
                            <th className="px-6 py-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Firmado</th>
                            <th className="px-6 py-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider no-print">Acciones</th>
                        </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                        {sortedProformas.map((proforma) => {
                            const isCompleted = completedBudgets.has(proforma.id);
                            return (
                                <tr key={proforma.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                                    <td className="px-5 py-4 whitespace-nowrap text-sm font-semibold text-gray-900 dark:text-gray-200">
                                        {proforma.numero}
                                    </td>
                                    <td className="px-5 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                                        <div>{formatDateUTC(proforma.fecha)}</div>
                                        {isCompleted && (
                                            <div className="text-[10px] font-bold text-green-600 dark:text-green-400 uppercase tracking-tight mt-0.5">
                                                Plan terminado
                                            </div>
                                        )}
                                    </td>
                                    <td className="px-5 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                                        {proforma.usuario?.name || 'Sistema'}
                                    </td>
                                    <td className="px-5 py-4 whitespace-nowrap text-sm font-semibold text-gray-800 dark:text-white">
                                        {formatCurrency(proforma.total)}
                                    </td>
                                    <td className="px-5 py-4 whitespace-nowrap text-center text-sm">
                                        <span
                                            className={`px-3 py-1 rounded-full text-xs font-bold shadow-sm cursor-help ${proforma.aprobado
                                                ? 'bg-gradient-to-r from-green-400 to-green-600 text-white'
                                                : 'bg-gradient-to-r from-red-400 to-red-600 text-white'
                                                }`}
                                            title={proforma.aprobado && proforma.usuarioAprobado ? `Aprobado por: ${proforma.usuarioAprobado.name}\nFecha: ${proforma.fecha_aprobado}` : ''}
                                        >
                                            {proforma.aprobado ? 'SÍ' : 'NO'}
                                        </span>
                                    </td>
                                    <td className="px-5 py-4 text-sm text-gray-500 dark:text-gray-400 max-w-xs truncate" title={proforma.nota}>
                                        {proforma.nota}
                                    </td>
                                    {canSendWhatsApp && (
                                        <td className="px-5 py-4 whitespace-nowrap text-center no-print">
                                            <div className="flex gap-2 justify-center">
                                                <button
                                                    onClick={() => handleSendWhatsApp(proforma, true)}
                                                    className="p-2 bg-green-600 text-white rounded-lg hover:bg-green-700 shadow-md transition-all transform hover:-translate-y-0.5"
                                                    title="Con pago"
                                                >
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                                                    </svg>
                                                </button>
                                                <button
                                                    onClick={() => handleSendWhatsApp(proforma, false)}
                                                    className="p-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 shadow-md transition-all transform hover:-translate-y-0.5"
                                                    title="Sin pago"
                                                >
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                                                    </svg>
                                                </button>
                                            </div>
                                            {proforma.fecha_envio && (
                                                <div className="mt-1.5 flex flex-col items-center">
                                                    <span className="text-[10px] text-gray-500 dark:text-gray-400 font-medium leading-tight">
                                                        Enviado:
                                                    </span>
                                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold leading-tight">
                                                        {formatDateTime(proforma.fecha_envio)}
                                                    </span>
                                                </div>
                                            )}
                                        </td>
                                    )}
                                    <td className="px-5 py-4 whitespace-nowrap text-center no-print">
                                        <div className="flex gap-2 justify-center">
                                            <button
                                                onClick={() => handlePrint(proforma, true)}
                                                className="p-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 shadow-md transition-all transform hover:-translate-y-0.5"
                                                title="Con Pago"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                                                </svg>
                                            </button>
                                            <button
                                                onClick={() => handlePrint(proforma, false)}
                                                className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 shadow-md transition-all transform hover:-translate-y-0.5"
                                                title="Sin pago"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                                                </svg>
                                            </button>
                                        </div>
                                    </td>
                                    <td className="px-5 py-4 whitespace-nowrap text-center no-print">
                                        <div className="flex gap-2 justify-center">
                                            <button
                                                onClick={() => handleDownload(proforma, true)}
                                                className="p-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 shadow-md transition-all transform hover:-translate-y-0.5"
                                                title="Con pago"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                                </svg>
                                            </button>
                                            <button
                                                onClick={() => handleDownload(proforma, false)}
                                                className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 shadow-md transition-all transform hover:-translate-y-0.5"
                                                title="Sin pago"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                                </svg>
                                            </button>
                                        </div>
                                    </td>
                                    <td className="p-3 text-center">
                                        <div className="flex justify-center items-center gap-2">
                                            {proforma.tieneFirma ? (
                                                <div className="flex items-center text-green-600 dark:text-green-400 font-bold" title="Presupuesto Firmado">
                                                    <CheckCircle size={20} className="mr-1" />
                                                    <span className="text-xs">Firmado</span>
                                                </div>
                                            ) : (
                                                <button
                                                    onClick={() => {
                                                        setSelectedProformaIdForSignature(proforma.id);
                                                        setShowSignatureModal(true);
                                                    }}
                                                    className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 shadow-md transition-all transform hover:-translate-y-0.5"
                                                    title="Firmar Presupuesto"
                                                >
                                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                    </svg>
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                    <td className="px-5 py-4 whitespace-nowrap text-center no-print">
                                        <div className="flex gap-2 justify-center">
                                            <button
                                                onClick={() => setViewProforma(proforma)}
                                                className="p-2 bg-orange-400 text-white rounded-lg hover:bg-orange-500 shadow-md transition-all transform hover:-translate-y-0.5"
                                                title="Ver Detalle"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                                </svg>
                                            </button>
                                            <button
                                                onClick={() => {
                                                    setEditingProformaId(proforma.id);
                                                    setIsPresupuestoModalOpen(true);
                                                }}
                                                className="p-2 bg-yellow-400 text-white rounded-lg hover:bg-yellow-500 shadow-md transition-all transform hover:-translate-y-0.5 inline-flex items-center justify-center"
                                                title="Editar"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                    <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                                                </svg>
                                            </button>
                                            {!proforma.aprobado && (
                                                <button
                                                    onClick={() => handleApprove(proforma.id)}
                                                    className="p-2 bg-green-500 text-white rounded-lg hover:bg-green-600 shadow-md transition-all transform hover:-translate-y-0.5"
                                                    title="Aprobar Presupuesto"
                                                >
                                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                    </svg>
                                                </button>
                                            )}
                                            <button
                                                onClick={() => handleDelete(proforma.id)}
                                                disabled={!canDeleteBudget(proforma.id)}
                                                className="p-2 bg-red-500 text-white rounded-lg shadow-md transition-all transform disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none hover:bg-red-600 hover:-translate-y-0.5"
                                                title={!canDeleteBudget(proforma.id) ? "No se puede eliminar: tiene pagos o historia clínica asociada" : "Eliminar Presupuesto"}
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                    <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
                                                </svg>
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                        {filteredProformas.length === 0 && (
                            <tr>
                                <td colSpan={canSendWhatsApp ? 11 : 10} className="px-5 py-10 text-center text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-800">
                                    <div className="flex flex-col items-center justify-center">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mb-2 text-gray-300 dark:text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                        </svg>
                                        <p>No hay presupuestos registrados para este paciente.</p>
                                    </div>
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <ManualModal
                isOpen={showManual}
                onClose={() => setShowManual(false)}
                title="Manual de Usuario - Presupuestos"
                sections={manualSections}
            />

            {showSignatureModal && selectedProformaIdForSignature && (
                <SignatureModal
                    isOpen={showSignatureModal}
                    onClose={() => {
                        setShowSignatureModal(false);
                        setSelectedProformaIdForSignature(null);
                    }}
                    tipoDocumento="presupuesto"
                    documentoId={selectedProformaIdForSignature}
                    rolFirmante="paciente"
                    onSuccess={() => {
                        fetchProformas(Number(id));
                    }}
                />
            )}

            <PlanTratamientoModal
                isOpen={!!viewProforma}
                onClose={() => setViewProforma(null)}
                proforma={viewProforma as any}
                historia={historiaList}
            />
            {/* Presupuesto Form Modal */}
            <PresupuestoForm
                isOpen={isPresupuestoModalOpen}
                onClose={() => setIsPresupuestoModalOpen(false)}
                onSuccess={() => {
                    fetchProformas(Number(id));
                }}
                id={id || ''}
                proformaId={editingProformaId}
            />
        </div>
    );
};

export default PresupuestoList;
