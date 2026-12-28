import { Controller, Get, Post, Body, Patch, Param, Delete, Query, HttpException, HttpStatus } from '@nestjs/common';
import { HistoriaClinicaService } from './historia_clinica.service';
import { CreateHistoriaClinicaDto } from './dto/create-historia_clinica.dto';
import { UpdateHistoriaClinicaDto } from './dto/update-historia_clinica.dto';
import { HistoriaClinicaPdfService } from './historia-clinica-pdf.service';
import { ChatbotService } from '../chatbot/chatbot.service';
import { formatWhatsAppJid } from '../common/utils/phone.utils';

@Controller('historia-clinica')
export class HistoriaClinicaController {
    constructor(
        private readonly historiaClinicaService: HistoriaClinicaService,
        private readonly pdfService: HistoriaClinicaPdfService,
        private readonly chatbotService: ChatbotService,
    ) { }

    @Post()
    create(@Body() createDto: CreateHistoriaClinicaDto) {
        return this.historiaClinicaService.create(createDto);
    }

    @Get()
    findAll() {
        return this.historiaClinicaService.findAll();
    }

    @Get('paciente/:id')
    findAllByPaciente(@Param('id') id: string) {
        return this.historiaClinicaService.findAllByPaciente(+id);
    }

    @Get('pendientes/:doctorId')
    findPendientesPago(@Param('doctorId') doctorId: string) {
        return this.historiaClinicaService.findPendientesPago(+doctorId);
    }

    @Get('doctores/pendientes')
    findDoctoresConPendientes() {
        return this.historiaClinicaService.findDoctoresConPendientes();
    }

    @Get('cancelados')
    findCancelados() {
        return this.historiaClinicaService.findCancelados();
    }

    @Get('trabajos-realizados/no-pagados')
    findTrabajosNoPagados(
        @Query('doctorId') doctorId: string,
        @Query('page') page?: string,
        @Query('limit') limit?: string,
        @Query('search') search?: string,
        @Query('sortOrder') sortOrder?: string,
    ) {
        return this.historiaClinicaService.findTrabajosNoPagados(
            +doctorId,
            page ? +page : 1,
            limit ? +limit : 10,
            search,
            sortOrder
        );
    }

    @Get('trabajos-realizados/pagados')
    findTrabajosPagados(
        @Query('doctorId') doctorId: string,
        @Query('page') page?: string,
        @Query('limit') limit?: string,
        @Query('search') search?: string,
        @Query('sortOrder') sortOrder?: string,
    ) {
        return this.historiaClinicaService.findTrabajosPagados(
            +doctorId,
            page ? +page : 1,
            limit ? +limit : 10,
            search,
            sortOrder
        );
    }

    @Get(':id')
    findOne(@Param('id') id: string) {
        return this.historiaClinicaService.findOne(+id);
    }

    @Patch(':id')
    update(@Param('id') id: string, @Body() updateDto: UpdateHistoriaClinicaDto) {
        return this.historiaClinicaService.update(+id, updateDto);
    }

    @Delete(':id')
    remove(@Param('id') id: string) {
        return this.historiaClinicaService.remove(+id);
    }

    @Post('send-whatsapp/:pacienteId/:proformaId')
    async sendWhatsApp(@Param('pacienteId') pacienteId: string, @Param('proformaId') proformaId: string) {
        try {
            // Get patient info
            const historiaRecords = await this.historiaClinicaService.findAllByPaciente(+pacienteId);

            if (!historiaRecords || historiaRecords.length === 0) {
                throw new HttpException('No se encontraron registros de historia clínica', HttpStatus.NOT_FOUND);
            }

            const paciente = historiaRecords[0].paciente;

            if (!paciente) {
                throw new HttpException('Paciente no encontrado', HttpStatus.NOT_FOUND);
            }

            if (!paciente.celular) {
                throw new HttpException('El paciente no tiene número de celular registrado', HttpStatus.BAD_REQUEST);
            }

            // Check chatbot status
            const chatbotStatus = this.chatbotService.getStatus();
            if (chatbotStatus.status !== 'connected') {
                throw new HttpException('El chatbot no está conectado. Por favor, conecte el chatbot primero.', HttpStatus.SERVICE_UNAVAILABLE);
            }

            // Format phone number
            const jid = formatWhatsAppJid(paciente.celular);
            if (!jid) {
                throw new HttpException('El número de celular del paciente no es válido.', HttpStatus.BAD_REQUEST);
            }

            // Generate PDF
            const pdfBuffer = await this.pdfService.generateHistoriaClinicaPdf(+pacienteId, +proformaId);

            // Send message with PDF
            const message = `Estimado(a) ${paciente.nombre}, le enviamos su historial de tratamientos.`;

            await this.chatbotService.sendMessage(jid, {
                document: pdfBuffer,
                mimetype: 'application/pdf',
                fileName: `historia_clinica_${paciente.paterno}.pdf`,
                caption: message
            });

            return {
                success: true,
                message: 'Historia clínica enviada por WhatsApp exitosamente'
            };
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }
            throw new HttpException(
                error.message || 'Error al enviar la historia clínica por WhatsApp',
                HttpStatus.INTERNAL_SERVER_ERROR
            );
        }
    }
}
