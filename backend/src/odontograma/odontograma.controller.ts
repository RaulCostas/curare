import { Controller, Get, Put, Param, Body } from '@nestjs/common';
import { OdontogramaService } from './odontograma.service';
import { UpsertOdontogramaDto } from './dto/upsert-odontograma.dto';

@Controller('odontograma')
export class OdontogramaController {
    constructor(private readonly odontogramaService: OdontogramaService) {}

    @Get('paciente/:pacienteId')
    findByPaciente(@Param('pacienteId') pacienteId: string) {
        return this.odontogramaService.findByPaciente(+pacienteId);
    }

    @Put('paciente/:pacienteId')
    upsert(
        @Param('pacienteId') pacienteId: string,
        @Body() dto: UpsertOdontogramaDto,
    ) {
        return this.odontogramaService.upsert(+pacienteId, dto);
    }
}
