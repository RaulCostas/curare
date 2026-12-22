import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getMediaUrl } from '../services/api';
import type { Paciente } from '../types';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import Pagination from './Pagination';
import ManualModal, { type ManualSection } from './ManualModal';
import { formatDate } from '../utils/dateUtils';
import PacienteImagenesModal from './PacienteImagenesModal';
import Swal from 'sweetalert2';
import SignatureModal from './SignatureModal';
import { CheckCircle } from 'lucide-react';

const PacienteList: React.FC = () => {
    const [pacientes, setPacientes] = useState<Paciente[]>([]);
    const [searchTerm, setSearchTerm] = useState(sessionStorage.getItem('pacientesSearchTerm') || '');
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(0);
    const [totalRecords, setTotalRecords] = useState(0);

    const userStr = localStorage.getItem('user');
    const userObj = userStr ? JSON.parse(userStr) : null;
    const permisosUsuario = userObj && Array.isArray(userObj.permisos) ? userObj.permisos : [];
    const ocultarDatosPersonales = permisosUsuario.includes('ocultar-datos-personales-paciente');

    const [showManual, setShowManual] = useState(false);
    const [showImagenesModal, setShowImagenesModal] = useState(false);
    const [selectedPacienteIdForImages, setSelectedPacienteIdForImages] = useState<number | null>(null);
    const [showSignatureModal, setShowSignatureModal] = useState(false);
    const [selectedPacienteIdForSignature, setSelectedPacienteIdForSignature] = useState<number | null>(null);
    const limit = 10;
    const navigate = useNavigate();

    const manualSections: ManualSection[] = [
        {
            title: 'Gestión de Pacientes',
            content: 'Desde esta pantalla puede administrar todo el registro de pacientes de la clínica.'
        },
        {
            title: 'Agregar Paciente',
            content: 'Use el botón azul "+ Nuevo Paciente" para registrar una nueva ficha. Es importante completar los datos personales y de contacto.'
        },
        {
            title: 'Acciones Rápidas',
            content: (
                <ul className="list-disc pl-5 mt-2 space-y-1">
                    <li>💰 <strong>Presupuestos:</strong> Ver y crear presupuestos para el paciente.</li>
                    <li>📑 <strong>Propuestas:</strong> Gestionar propuestas de tratamiento.</li>
                    <li>📋 <strong>Historia Clínica:</strong> Acceder al historial médico completo.</li>
                    <li>📷 <strong>Imágenes:</strong> Gestionar y visualizar imágenes de tratamientos.</li>
                </ul>
            )
        },
        {
            title: 'Dar de Baja y Reactivar',
            content: 'Use el botón de lápiz (amarillo) para modificar datos personales. Para pacientes activos, el botón rojo (papelera) cambia el estado a "Inactivo". Para pacientes inactivos, aparece un botón verde (check) que permite reactivarlos a estado "Activo".'
        },
        {
            title: 'Búsqueda y Reportes',
            content: 'Puede buscar por nombre/apellido y exportar la lista filtrada a Excel o PDF para reportes externos.'
        }
    ];

    const formatCelular = (celular: string) => {
        if (!celular) return '';
        const countryCodes = ['+591', '+54', '+55', '+56', '+51', '+595', '+598', '+57', '+52', '+34', '+1'];
        const code = countryCodes.find(c => celular.startsWith(c));
        if (code) {
            const number = celular.substring(code.length);
            return `(${code}) ${number}`;
        }
        return celular;
    };


    useEffect(() => {
        fetchPacientes();
    }, [searchTerm, currentPage]);

    const fetchPacientes = async () => {
        try {
            const response = await api.get(`/pacientes?page=${currentPage}&limit=${limit}&search=${searchTerm}`);
            setPacientes(Array.isArray(response.data.data) ? response.data.data : []);
            setTotalPages(response.data.totalPages || 0);
            setTotalRecords(response.data.total || 0);
        } catch (error) {
            console.error('Error fetching pacientes:', error);
            setPacientes([]);
        }
    };

    const handleDelete = async (id: number) => {
        const result = await Swal.fire({
            title: '¿Dar de baja paciente?',
            text: 'El paciente pasará a estado Inactivo sin eliminar el registro de la base de datos.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#d33',
            cancelButtonColor: '#3085d6',
            confirmButtonText: 'Sí, dar de baja',
            cancelButtonText: 'Cancelar'
        });

        if (result.isConfirmed) {
            try {
                await api.patch(`/pacientes/${id}`, { estado: 'inactivo' });
                await Swal.fire({
                    icon: 'success',
                    title: '¡Paciente dado de baja!',
                    text: 'El estado del paciente ha sido cambiado a Inactivo.',
                    showConfirmButton: false,
                    timer: 1500
                });
                fetchPacientes();
            } catch (error) {
                console.error('Error al dar de baja paciente:', error);
                Swal.fire({
                    icon: 'error',
                    title: 'Error',
                    text: 'No se pudo dar de baja el paciente'
                });
            }
        }
    };

    const handleReactivate = async (id: number) => {
        const result = await Swal.fire({
            title: '¿Reactivar paciente?',
            text: 'El paciente volverá a estado Activo.',
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: '#16a34a',
            cancelButtonColor: '#3085d6',
            confirmButtonText: 'Sí, reactivar',
            cancelButtonText: 'Cancelar'
        });

        if (result.isConfirmed) {
            try {
                await api.patch(`/pacientes/${id}`, { estado: 'activo' });
                await Swal.fire({
                    icon: 'success',
                    title: '¡Paciente reactivado!',
                    text: 'El estado del paciente ha sido cambiado a Activo.',
                    showConfirmButton: false,
                    timer: 1500
                });
                fetchPacientes();
            } catch (error) {
                console.error('Error al reactivar paciente:', error);
                Swal.fire({
                    icon: 'error',
                    title: 'Error',
                    text: 'No se pudo reactivar el paciente'
                });
            }
        }
    };

    const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
        setSearchTerm(e.target.value);
        sessionStorage.setItem('pacientesSearchTerm', e.target.value);
        setCurrentPage(1);
    };

    const handleClearSearch = () => {
        setSearchTerm('');
        sessionStorage.removeItem('pacientesSearchTerm');
        setCurrentPage(1);
    };

    const handlePageChange = (newPage: number) => {
        if (newPage >= 1 && newPage <= totalPages) {
            setCurrentPage(newPage);
        }
    };

    const exportToExcel = () => {
        const dataToExport = pacientes.map(p => ({
            Paciente: `${p.paterno} ${p.materno} ${p.nombre}`,
            Celular: p.celular,
            'Tipo Paciente': p.tipo_paciente
        }));
        const ws = XLSX.utils.json_to_sheet(dataToExport);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Pacientes");
        XLSX.writeFile(wb, "pacientes.xlsx");
    };

    const exportToPDF = () => {
        const doc = new jsPDF();
        doc.text("Lista de Pacientes", 20, 10);
        const tableColumn = ["Paciente", "Celular", "Tipo Paciente"];
        const tableRows = pacientes.map(p => [
            `${p.paterno} ${p.materno} ${p.nombre}`,
            p.celular,
            p.tipo_paciente
        ]);

        (doc as any).autoTable({
            head: [tableColumn],
            body: tableRows,
            startY: 20,
        });
        doc.save("pacientes.pdf");
    };


    const handlePrint = async () => {
        try {
            // Fetch ALL records for printing
            const response = await api.get(`/pacientes?page=1&limit=9999&search=${searchTerm}`);
            const allPacientes = Array.isArray(response.data.data) ? response.data.data : [];

            const iframe = document.createElement('iframe');
            iframe.style.position = 'fixed';
            iframe.style.right = '0';
            iframe.style.bottom = '0';
            iframe.style.width = '0';
            iframe.style.height = '0';
            iframe.style.border = '0';
            document.body.appendChild(iframe);

            const doc = iframe.contentWindow?.document;
            if (!doc) {
                document.body.removeChild(iframe);
                return;
            }

            const printDate = new Date().toLocaleDateString('es-ES', {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            });

            const printContent = `
                <!DOCTYPE html>
                <html>
                <head>
                    <title>Lista de Pacientes</title>
                    <style>
                        @page {
                            size: A4; /* Vertical */
                            margin: 2cm 1.5cm 3cm 1.5cm;
                        }
                        
                        body {
                            font-family: Arial, sans-serif;
                            margin: 0;
                            padding: 0;
                            color: #333;
                        }
                        
                        .header {
                            display: flex;
                            align-items: center;
                            margin-bottom: 20px;
                            padding-bottom: 15px;
                            border-bottom: 2px solid #3498db;
                        }
                        
                        .header img {
                            height: 60px;
                            margin-right: 20px;
                        }
                        
                        h1 {
                            color: #2c3e50;
                            margin: 0;
                            font-size: 24px;
                        }
                        
                        table {
                            width: 100%;
                            border-collapse: collapse;
                            margin-top: 20px;
                            font-size: 10px;
                        }
                        
                        th {
                            background-color: #3498db;
                            color: white;
                            padding: 8px 6px;
                            text-align: left;
                            font-weight: bold;
                            border: 1px solid #2980b9;
                        }
                        
                        td {
                            padding: 6px;
                            border: 1px solid #ddd;
                        }
                        
                        tr:nth-child(even) {
                            background-color: #f8f9fa;
                        }
                        
                        .status-active {
                            color: #27ae60;
                            font-weight: bold;
                        }
                        
                        .status-inactive {
                            color: #e74c3c;
                            font-weight: bold;
                        }
                        
                        .footer {
                            position: fixed;
                            bottom: 0;
                            left: 0;
                            right: 0;
                            padding: 10px 0;
                        }
                        
                        .footer-line {
                            border-top: 1px solid #333;
                            margin-bottom: 10px;
                        }
                        
                        .footer-content {
                            display: flex;
                            justify-content: flex-end;
                            font-size: 9px;
                            color: #666;
                        }
                        
                        .footer-info {
                            text-align: right;
                        }
                        
                        @media print {
                            th {
                                background-color: #3498db !important;
                                -webkit-print-color-adjust: exact;
                                print-color-adjust: exact;
                            }
                            
                            tr:nth-child(even) {
                                background-color: #f8f9fa !important;
                                -webkit-print-color-adjust: exact;
                                print-color-adjust: exact;
                            }
                            
                            .footer {
                                position: fixed;
                                bottom: 0;
                            }
                        }
                    </style>
                </head>
                <body>
                    <div class="header">
                        <img src="/logo-curare.png" alt="Curare Centro Dental">
                        <h1>Lista de Pacientes</h1>
                    </div>
                    
                    <table>
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Paciente</th>
                                <th>Celular</th>
                                <th>Fecha Nac.</th>
                                <th>Categoría</th>
                                <th>Estado</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${allPacientes.map((p: Paciente, index: number) => `
                                <tr>
                                    <td>${index + 1}</td>
                                    <td>${p.paterno} ${p.materno} ${p.nombre}</td>
                                    <td>${p.celular}</td>
                                    <td>${formatDate(p.fecha_nacimiento)}</td>
                                    <td>${p.categoria ? p.categoria.sigla : '-'}</td>
                                    <td class="${p.estado === 'activo' ? 'status-active' : 'status-inactive'}">
                                        ${p.estado.charAt(0).toUpperCase() + p.estado.slice(1)}
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>

                    <div class="footer">
                        <div class="footer-line"></div>
                        <div class="footer-content">
                            <div class="footer-info">
                                <div>Fecha de impresión: ${printDate}</div>
                            </div>
                        </div>
                    </div>
                </body>
                </html>
            `;

            doc.open();
            doc.write(printContent);
            doc.close();

            const doPrint = () => {
                try {
                    iframe.contentWindow?.focus();
                    iframe.contentWindow?.print();
                } catch (e) {
                    console.error('Print error:', e);
                } finally {
                    setTimeout(() => {
                        if (document.body.contains(iframe)) {
                            document.body.removeChild(iframe);
                        }
                    }, 2000);
                }
            };

            const logo = doc.querySelector('img');
            if (logo) {
                if (logo.complete) {
                    doPrint();
                } else {
                    logo.onload = doPrint;
                    logo.onerror = doPrint;
                }
            } else {
                doPrint();
            }
        } catch (error) {
            console.error('Error al imprimir:', error);
            alert('Error al generar el documento de impresión');
        }
    };

    const handlePrintPaciente = async (pacientePreview: Paciente) => {
        try {
            // Show loading alert because we are not opening a window immediately
            Swal.fire({
                title: 'Generando Ficha...',
                text: 'Por favor espere',
                allowOutsideClick: false,
                didOpen: () => {
                    Swal.showLoading();
                }
            });

            // Fetch full patient data
            const response = await api.get<Paciente>(`/pacientes/${pacientePreview.id}`);
            const fullPaciente = response.data;
            const ficha = fullPaciente.fichaMedica;

            let patientSignature = null;
            try {
                const firmasRes = await api.get(`/firmas/documento/paciente/${pacientePreview.id}`);
                const firmas = firmasRes.data || [];
                patientSignature = firmas.find((s: any) => s.rolFirmante === 'paciente');
            } catch (e) {
                console.error('Error al obtener firma del paciente:', e);
            }

            // Helper for boolean checks
            const check = (val: boolean | undefined) => val ? 'SÍ' : 'NO';
            const checkIcon = (val: boolean | undefined) => val ? '☒' : '☐';

            // Create a hidden iframe
            const iframe = document.createElement('iframe');
            iframe.style.position = 'fixed';
            iframe.style.right = '0';
            iframe.style.bottom = '0';
            iframe.style.width = '0';
            iframe.style.height = '0';
            iframe.style.border = '0';
            document.body.appendChild(iframe);

            const doc = iframe.contentWindow?.document;
            if (!doc) {
                document.body.removeChild(iframe);
                throw new Error('No se pudo crear el iframe de impresión');
            }

            const printContent = `
                <!DOCTYPE html>
                <html>
                <head>
                    <meta charset="UTF-8">
                    <title>Ficha de Paciente - ${fullPaciente.nombre} ${fullPaciente.paterno}</title>
                    <style>
                        @page {
                            size: A4;
                            margin: 0;
                        }
                        
                        body {
                            font-family: Arial, sans-serif;
                            margin: 0;
                            padding: 0;
                            color: #333;
                            line-height: 1.4;
                            font-size: 12px;
                        }

                        .page-container {
                            height: 297mm;
                            width: 210mm;
                            position: relative;
                            padding: 2cm 1.5cm;
                            box-sizing: border-box;
                            page-break-after: always;
                            display: flex;
                            flex-direction: column;
                        }

                        .page-container:last-child {
                            page-break-after: auto;
                        }

                        .content-wrap {
                            flex: 1;
                        }

                        .header {
                            display: flex;
                            align-items: center;
                            margin-bottom: 20px;
                            padding-bottom: 15px;
                            border-bottom: 2px solid #3498db;
                        }
                        
                        .header img {
                            height: 60px;
                            margin-right: 20px;
                        }
                        
                        h1 {
                            color: #2c3e50;
                            margin: 0;
                            font-size: 24px;
                        }

                        h2 {
                            color: #2c3e50;
                            border-bottom: 1px solid #ccc;
                            padding-bottom: 5px;
                            margin-top: 20px;
                            font-size: 16px;
                            text-transform: uppercase;
                        }

                        .info-grid {
                            display: grid;
                            grid-template-columns: 1fr 1fr;
                            gap: 15px;
                        }

                        .field {
                            margin-bottom: 8px;
                        }
                        
                        .label {
                            font-weight: bold;
                            color: #555;
                            display: block;
                            font-size: 10px;
                            text-transform: uppercase;
                        }
                        
                        .value {
                            font-size: 13px;
                            color: #000;
                            border-bottom: 1px dotted #ccc;
                            padding-bottom: 2px;
                            min-height: 18px;
                        }

                        /* Ficha Medica Styles */
                        .ficha-section {
                            margin-bottom: 15px;
                        }
                        
                        .checkbox-grid {
                            display: grid;
                            grid-template-columns: repeat(3, 1fr);
                            gap: 10px;
                        }

                        .checkbox-item {
                            display: flex;
                            align-items: center;
                            gap: 5px;
                        }

                        .footer {
                            position: absolute;
                            bottom: 1.5cm;
                            left: 1.5cm;
                            right: 1.5cm;
                            padding-top: 10px;
                            border-top: 1px solid #eee;
                            font-size: 10px;
                            color: #777;
                            display: flex;
                            justify-content: space-between;
                        }

                        @media print {
                            .no-print { display: none; }
                        }
                    </style>
                </head>
                <body>
                    <!-- PAGE 1: DATOS PERSONALES -->
                    <div class="page-container">
                        <div class="content-wrap">
                            <div class="header">
                                <img src="/logo-curare.png" alt="Curare Centro Dental">
                                <div>
                                    <h1>Ficha de Paciente</h1>
                                </div>
                            </div>

                            <div class="info-grid">
                                <div class="field"><span class="label">Nombres</span><div class="value">${fullPaciente.nombre}</div></div>
                                <div class="field"><span class="label">Apellido Paterno</span><div class="value">${fullPaciente.paterno}</div></div>
                                <div class="field"><span class="label">Apellido Materno</span><div class="value">${fullPaciente.materno}</div></div>
                                <div class="field"><span class="label">Fecha Nacimiento</span><div class="value">${formatDate(fullPaciente.fecha_nacimiento)}</div></div>
                                <div class="field"><span class="label">CI / Documento</span><div class="value">${fullPaciente.nomenclatura || '-'}</div></div>
                                <div class="field"><span class="label">Celular</span><div class="value">${fullPaciente.celular}</div></div>
                                <div class="field"><span class="label">Teléfono</span><div class="value">${fullPaciente.telefono || '-'}</div></div>
                                <div class="field"><span class="label">Dirección</span><div class="value">${fullPaciente.direccion}</div></div>
                                <div class="field"><span class="label">Email</span><div class="value">${fullPaciente.email || '-'}</div></div>
                                <div class="field"><span class="label">Estado Civil</span><div class="value">${fullPaciente.estado_civil || '-'}</div></div>
                                <div class="field"><span class="label">Profesión / Ocupación</span><div class="value">${fullPaciente.profesion || '-'}</div></div>
                                <div class="field"><span class="label">Casilla</span><div class="value">${fullPaciente.casilla || '-'}</div></div>
                                
                                <!-- Trabajo -->
                                <div class="field"><span class="label">Dirección Oficina</span><div class="value">${fullPaciente.direccion_oficina || '-'}</div></div>
                                <div class="field"><span class="label">Teléfono Oficina</span><div class="value">${fullPaciente.telefono_oficina || '-'}</div></div>

                                <!-- Seguro -->
                                <div class="field"><span class="label">Seguro Médico</span><div class="value">${fullPaciente.seguro_medico || '-'}</div></div>
                                <div class="field"><span class="label">Póliza</span><div class="value">${fullPaciente.poliza || '-'}</div></div>

                                <!-- Responsable -->
                                <div class="field"><span class="label">Responsable</span><div class="value">${fullPaciente.responsable || '-'}</div></div>
                                <div class="field"><span class="label">Parentesco</span><div class="value">${fullPaciente.parentesco || '-'}</div></div>
                                <div class="field"><span class="label">Dirección Resp.</span><div class="value">${fullPaciente.direccion_responsable || '-'}</div></div>
                                <div class="field"><span class="label">Teléfono Resp.</span><div class="value">${fullPaciente.telefono_responsable || '-'}</div></div>
                                
                                <!-- Extra -->
                                <div class="field"><span class="label">Recomendado por</span><div class="value">${fullPaciente.recomendado || '-'}</div></div>
                                <div class="field"><span class="label">Tipo Paciente</span><div class="value">${fullPaciente.tipo_paciente || '-'}</div></div>
                            </div>
                        </div>

                        <div class="footer">
                            <div>Curare Centro Dental - Sistema de Gestión</div>
                            <div>Página 1 de 2</div>
                        </div>
                    </div>

                    <!-- PAGE 2: FICHA MEDICA -->
                    <div class="page-container">
                        <div class="content-wrap" style="display: flex; flex-direction: column;">
                            <div class="header">
                                <img src="/logo-curare.png" alt="Curare Centro Dental">
                                <div>
                                    <h1>Ficha Médica</h1>
                                </div>
                            </div>

                            ${ficha ? `
                                <div class="ficha-section">
                                    <h2>Antecedentes Médicos</h2>
                                    <div class="checkbox-grid">
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.alergia_anestesicos)}</span> Alergia Anestésicos${ficha.alergia_anestesicos && ficha.alergia_anestesicos_detalle ? ` (${ficha.alergia_anestesicos_detalle})` : ''}</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.alergias_drogas)}</span> Alergia Drogas${ficha.alergias_drogas && ficha.alergias_drogas_detalle ? ` (${ficha.alergias_drogas_detalle})` : ''}</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.hepatitis)}</span> Hepatitis</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.asma)}</span> Asma</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.diabetes)}</span> Diabetes</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.dolencia_cardiaca)}</span> Dolencia Cardíaca</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.hipertension)}</span> Hipertensión</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.fiebre_reumatica)}</span> Fiebre Reumática</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.diatesis_hemorragia)}</span> Diátesis Hemorragia</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.sinusitis)}</span> Sinusitis</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.ulcera_gastroduodenal)}</span> Úlcera Gastroduodenal</div>
                                        <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.enfermedades_tiroides)}</span> Enf. Tiroides</div>
                                    </div>
                                </div>

                                <div class="info-grid" style="margin-top: 20px;">
                                    <div class="field"><span class="label">Médico de Cabecera</span><div class="value">${ficha.medico_cabecera || '-'}</div></div>
                                    <div class="field"><span class="label">Enfermedad Actual</span><div class="value">${ficha.enfermedad_actual || '-'}</div></div>
                                    <div class="field"><span class="label">Toma Medicamentos</span><div class="value">${check(ficha.toma_medicamentos)}</div></div>
                                    <div class="field"><span class="label">Detalle Medicamentos</span><div class="value">${ficha.medicamentos_detalle || '-'}</div></div>
                                    <div class="field"><span class="label">Tratamiento Actual</span><div class="value">${ficha.tratamiento || '-'}</div></div>
                                    <div class="field" style="grid-column: span 2;"><span class="label">Observaciones Médicas</span><div class="value">${ficha.observaciones || '-'}</div></div>
                                </div>

                                <h2>Antecedentes Odontológicos</h2>
                                <div class="info-grid">
                                    <div class="field"><span class="label">Última Consulta</span><div class="value">${ficha.ultima_consulta || '-'}</div></div>
                                    <div class="field"><span class="label">Frecuencia Cepillado</span><div class="value">${ficha.frecuencia_cepillado || '-'}</div></div>
                                </div>
                                
                                <div class="checkbox-grid" style="margin-top: 10px;">
                                    <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.usa_cepillo)}</span> Usa Cepillo</div>
                                    <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.usa_hilo_dental)}</span> Usa Hilo Dental</div>
                                    <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.usa_enjuague)}</span> Usa Enjuague</div>
                                    <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.mal_aliento)}</span> Mal Aliento</div>
                                    <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.sangra_encias)}</span> Sangra Encías</div>
                                    <div class="checkbox-item"><span style="font-size: 16px;">${checkIcon(ficha.dolor_cara)}</span> Dolor Cara</div>
                                </div>
                                
                                <div class="info-grid" style="margin-top: 20px;">
                                     <div class="field"><span class="label">Causa Mal Aliento</span><div class="value">${ficha.causa_mal_aliento || '-'}</div></div>
                                     <div class="field" style="grid-column: span 2;"><span class="label">Comentarios / Quejas Principales</span><div class="value">${ficha.comentarios || '-'}</div></div>
                                </div>

                            ` : '<p style="text-align: center; margin-top: 50px; font-style: italic;">No se ha registrado ficha médica para este paciente.</p>'}

                            <div class="signature-section" style="margin-top: auto; padding-bottom: 1cm; text-align: center;">
                                <div style="display: inline-block; text-align: center;">
                                    ${patientSignature ? `<img src="${getMediaUrl(patientSignature.firmaData)}" style="max-height: 55px; margin-bottom: 2px; position: relative; z-index: 1; display: block; margin-left: auto; margin-right: auto;" />` : '<div style="height: 55px; margin-bottom: 2px;"></div>'}
                                    <div style="border-top: 1px solid #333; width: 250px; margin-bottom: 5px; ${patientSignature ? 'margin-top: -10px;' : ''}"></div>
                                    <div style="font-weight: bold;">Firma del Paciente</div>
                                    <div style="font-size: 10px;">${fullPaciente.paterno} ${fullPaciente.materno} ${fullPaciente.nombre}</div>
                                </div>
                            </div>
                        </div>

                        <div class="footer">
                            <div>Curare Centro Dental - Sistema de Gestión</div>
                            <div>Página 2 de 2</div>
                        </div>
                    </div>
                </body>
                </html>
            `;

            doc.open();
            doc.write(printContent);
            doc.close();

            let printTriggered = false;
            const doPrint = () => {
                if (printTriggered) return;
                printTriggered = true;

                if (Swal.isVisible()) Swal.close();

                try {
                    iframe.contentWindow?.focus();
                    iframe.contentWindow?.print();
                } catch (e) {
                    console.error('Print error:', e);
                }

                // Remove iframe after sufficient time
                setTimeout(() => {
                    if (document.body.contains(iframe)) {
                        document.body.removeChild(iframe);
                    }
                }, 2000);
            };

            // Wait for all images to load before printing
            const images = Array.from(doc.querySelectorAll('img'));
            
            if (images.length > 0) {
                let loadedCount = 0;
                const checkAllLoaded = () => {
                    loadedCount++;
                    if (loadedCount === images.length) {
                        // All images loaded, wait a tiny bit more for rendering
                        setTimeout(doPrint, 200);
                    }
                };

                images.forEach((img) => {
                    if (img.complete) {
                        checkAllLoaded();
                    } else {
                        img.onload = checkAllLoaded;
                        img.onerror = checkAllLoaded;
                    }
                });

                // Fallback if any image fails or takes too long
                setTimeout(doPrint, 2000);
            } else {
                setTimeout(doPrint, 200);
            }

        } catch (error) {
            console.error('Error al imprimir ficha de paciente:', error);
            Swal.fire({
                icon: 'error',
                title: 'Error',
                text: 'No se pudo cargar la información del paciente para imprimir.'
            });
        }
    };


    return (
        <div className="content-card">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 no-print gap-4">
                <div className="flex items-center gap-3">
                    <div className="p-3 bg-blue-100 dark:bg-blue-900/40 rounded-2xl shadow-sm">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-blue-600 dark:text-blue-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                        </svg>
                    </div>
                    <div>
                        <h2 className="text-2xl md:text-3xl font-bold text-gray-800 dark:text-white">
                            Pacientes
                        </h2>
                        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                            Gestionar registros, información médica y seguimiento de pacientes
                        </p>
                    </div>
                </div>
                <div className="flex gap-2 flex-wrap justify-center">
                    <button
                        onClick={() => setShowManual(true)}
                        className="bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 p-1.5 rounded-full flex items-center justify-center w-[30px] h-[30px] text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                        title="Ayuda / Manual"
                    >
                        ?
                    </button>
                    {!ocultarDatosPersonales && (
                        <>
                            <button
                                onClick={exportToExcel}
                                className="bg-green-600 hover:bg-green-700 text-white font-semibold py-2 px-4 rounded-lg flex items-center gap-2 shadow-md transition-all transform hover:-translate-y-0.5"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2 6a1 1 0 011-1h6a1 1 0 110 2H7a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H7z" clipRule="evenodd" /></svg> Excel
                            </button>
                            <button
                                onClick={exportToPDF}
                                className="bg-red-600 hover:bg-red-700 text-white font-semibold py-2 px-4 rounded-lg flex items-center gap-2 shadow-md transition-all transform hover:-translate-y-0.5"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" clipRule="evenodd" /></svg> PDF
                            </button>
                            <button
                                onClick={handlePrint}
                                className="bg-purple-600 hover:bg-purple-700 text-white font-semibold py-2 px-4 rounded-lg flex items-center gap-2 shadow-md transition-all transform hover:-translate-y-0.5"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5 4v3H4a2 2 0 00-2 2v3a2 2 0 002 2h1v2a2 2 0 002 2h6a2 2 0 002-2v-2h1a2 2 0 002-2V9a2 2 0 00-2-2h-1V4a2 2 0 00-2-2H7a2 2 0 00-2 2zm8 0H7v3h6V4zm0 8H7v4h6v-4z" clipRule="evenodd" /></svg> Imprimir
                            </button>
                        </>
                    )}
                    <button
                        onClick={() => navigate('/pacientes/create')}
                        className="bg-[#3498db] hover:bg-blue-600 text-white hover:text-white font-semibold py-2 px-6 rounded-lg flex items-center gap-2 shadow-md transition-all transform hover:-translate-y-0.5"
                    >
                        <span className="text-xl">+</span> Nuevo Paciente
                    </button>
                </div>
            </div>

            {/* Search Bar */}
            <div className="mb-6 flex flex-wrap gap-4 items-center justify-between bg-white dark:bg-gray-800 p-4 rounded-xl shadow-sm border border-gray-100 dark:border-gray-700 no-print">
                <div className="flex items-center gap-2 max-w-md w-full">
                    <div className="relative flex-grow">
                        <input
                            type="text"
                            placeholder="Buscar por nombre, paterno o materno..."
                            value={searchTerm}
                            onChange={handleSearch}
                            className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-300 text-gray-800 dark:text-white bg-white dark:bg-gray-700 placeholder-gray-400 dark:placeholder-gray-300 text-sm"
                        />
                        <svg className="w-5 h-5 text-gray-400 absolute left-3 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
                        </svg>
                    </div>
                    {searchTerm && (
                        <button
                            onClick={handleClearSearch}
                            className="px-3.5 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-300 font-medium rounded-xl text-sm transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap"
                            title="Limpiar búsqueda"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                            Limpiar
                        </button>
                    )}
                </div>
            </div>

            <div className="mb-2 text-sm text-gray-500 dark:text-gray-400">
                Mostrando {totalRecords === 0 ? 0 : (currentPage - 1) * limit + 1} - {Math.min(currentPage * limit, totalRecords)} de {totalRecords} resultados
            </div>

            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead className="bg-gray-50 dark:bg-gray-700">
                        <tr>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">#</th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Foto</th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Paciente</th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Fecha</th>
                            {!ocultarDatosPersonales && (
                                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Celular</th>
                            )}
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Fecha Nacimiento</th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Estado</th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Categoría</th>
                            <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Firmado</th>
                            <th className="no-print px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-300 uppercase tracking-wider">Acciones</th>
                        </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                        {Array.isArray(pacientes) && pacientes.map((paciente, index) => (
                            <tr key={paciente.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                                <td className="p-3 text-gray-700 dark:text-gray-300">{(currentPage - 1) * limit + index + 1}</td>
                                <td className="p-3">
                                    <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-200 dark:bg-gray-700 flex items-center justify-center">
                                        {paciente.foto ? (
                                            <img src={getMediaUrl(`pacientes/foto/file/${paciente.foto.replace(/^\/+/, '')}`)} alt="Foto" className="w-full h-full object-cover" />
                                        ) : (
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                            </svg>
                                        )}
                                    </div>
                                </td>
                                <td className="p-3 font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer" onClick={() => navigate(`/pacientes/${paciente.id}`)}>{`${paciente.paterno} ${paciente.materno} ${paciente.nombre}`}</td>
                                <td className="p-3 text-gray-700 dark:text-gray-300">{formatDate(paciente.fecha)}</td>
                                {!ocultarDatosPersonales && (
                                    <td className="p-3 text-gray-700 dark:text-gray-300">{formatCelular(paciente.celular)}</td>
                                )}
                                <td className="p-3 text-gray-700 dark:text-gray-300">{formatDate(paciente.fecha_nacimiento)}</td>
                                <td className="p-3">
                                    <span className={`px-2 py-1 rounded text-sm font-medium ${paciente.estado === 'activo'
                                        ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                                        : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
                                        }`}>
                                        {paciente.estado}
                                    </span>
                                </td>
                                <td className="p-3 text-gray-700 dark:text-gray-300">
                                    {paciente.categoria ? (
                                        <div className="flex items-center gap-2">
                                            <div style={{ width: '15px', height: '15px', borderRadius: '50%', backgroundColor: paciente.categoria.color }} title={paciente.categoria.descripcion}></div>
                                            <span>{paciente.categoria.sigla}</span>
                                        </div>
                                    ) : '-'}
                                </td>
                                <td className="p-3 text-center">
                                    <div className="flex justify-center items-center gap-2">
                                        {paciente.tieneFirma ? (
                                            <div className="flex items-center text-green-600 dark:text-green-400 font-bold" title="Paciente Firmado">
                                                <CheckCircle size={20} className="mr-1" />
                                                <span className="text-xs">Firmado</span>
                                            </div>
                                        ) : (
                                            <button
                                                onClick={() => {
                                                    setSelectedPacienteIdForSignature(paciente.id);
                                                    setShowSignatureModal(true);
                                                }}
                                                className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 shadow-md transition-all transform hover:-translate-y-0.5"
                                                title="Firmar Paciente"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                </svg>
                                            </button>
                                        )}
                                    </div>
                                </td>
                                <td className="no-print p-3 flex gap-2">
                                    {!ocultarDatosPersonales && (
                                        <>
                                            <button
                                                onClick={() => handlePrintPaciente(paciente)}
                                                className="p-2 bg-blue-500 hover:bg-blue-600 text-white rounded-lg shadow-md transition-all transform hover:-translate-y-0.5"
                                                title="Imprimir Ficha"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                    <polyline points="6 9 6 2 18 2 18 9"></polyline>
                                                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                                                    <rect x="6" y="14" width="12" height="8"></rect>
                                                </svg>
                                            </button>
                                            <button
                                                onClick={() => navigate(`/pacientes/edit/${paciente.id}`)}
                                                className="p-2 bg-amber-400 hover:bg-amber-500 text-white rounded-lg shadow-md transition-all transform hover:-translate-y-0.5"
                                                title="Editar"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
                                                    <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                                                </svg>
                                            </button>
                                        </>
                                    )}
                                    {paciente.estado === 'activo' ? (
                                        <button
                                            onClick={() => handleDelete(paciente.id)}
                                            className="p-2 bg-red-500 hover:bg-red-600 text-white rounded-lg shadow-md transition-all transform hover:-translate-y-0.5"
                                            title="Eliminar"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2M10 11v6M14 11v6" />
                                            </svg>
                                        </button>
                                    ) : (
                                        <button
                                            onClick={() => handleReactivate(paciente.id)}
                                            className="p-2 bg-green-600 hover:bg-green-700 text-white rounded-lg shadow-md transition-all transform hover:-translate-y-0.5"
                                            title="Reactivar"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                                            </svg>
                                        </button>
                                    )}
                                </td>
                            </tr>
                        ))}
                        {(!pacientes || pacientes.length === 0) && (
                            <tr>
                                <td colSpan={9} className="p-5 text-center text-gray-500 dark:text-gray-400">No hay pacientes registrados</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* Pagination */}
            <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={handlePageChange}
            />
            {/* Manual Modal */}
            <ManualModal
                isOpen={showManual}
                onClose={() => setShowManual(false)}
                title="Manual de Usuario - Pacientes"
                sections={manualSections}
            />
            <PacienteImagenesModal
                isOpen={showImagenesModal}
                onClose={() => setShowImagenesModal(false)}
                pacienteId={selectedPacienteIdForImages}
            />
            {showSignatureModal && selectedPacienteIdForSignature && (
                <SignatureModal
                    isOpen={showSignatureModal}
                    onClose={() => setShowSignatureModal(false)}
                    documentoId={selectedPacienteIdForSignature}
                    tipoDocumento="paciente"
                    rolFirmante="paciente"
                    onSuccess={() => {
                        fetchPacientes();
                    }}
                />
            )}
        </div>
    );
};

export default PacienteList;
