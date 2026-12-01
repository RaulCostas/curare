import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Odontograma } from './entities/odontograma.entity';
import { OdontogramaService } from './odontograma.service';
import { OdontogramaController } from './odontograma.controller';

@Module({
    imports: [TypeOrmModule.forFeature([Odontograma])],
    controllers: [OdontogramaController],
    providers: [OdontogramaService],
    exports: [OdontogramaService],
})
export class OdontogramaModule {}
