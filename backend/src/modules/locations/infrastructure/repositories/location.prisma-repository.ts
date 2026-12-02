import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import {
  ILocationRepository,
  MunicipalityRef,
  ProvinceWithMunicipalities,
} from '../../domain/interfaces/location-repository.interface';

@Injectable()
export class LocationPrismaRepository implements ILocationRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAllProvinces(): Promise<ProvinceWithMunicipalities[]> {
    return this.prisma.province.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        municipalities: {
          orderBy: { name: 'asc' },
          select: { id: true, name: true },
        },
      },
    });
  }

  findMunicipality(id: number): Promise<MunicipalityRef | null> {
    return this.prisma.municipality.findUnique({
      where: { id },
      select: { id: true, name: true, provinceId: true },
    });
  }
}
