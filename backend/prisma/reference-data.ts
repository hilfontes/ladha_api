/**
 * Dados de referência: províncias e municípios de Angola (UC-01, UC-19).
 * Idempotente (upsert) — pode correr em qualquer ambiente:
 *   npm run db:reference
 *
 * ⚠️ A VALIDAR com a LADHA: as 21 províncias seguem a Lei n.º 14/24 (nova
 * Divisão Político-Administrativa). Os municípios são os da divisão anterior,
 * atribuídos às novas províncias; a lista completa dos novos municípios deve
 * ser confirmada e mantida pelo Super Admin (UC-19, "Tabelas de referência").
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

export const ANGOLA_LOCATIONS: Readonly<Record<string, readonly string[]>> = {
  Bengo: [
    'Ambriz',
    'Bula Atumba',
    'Dande',
    'Dembos',
    'Nambuangongo',
    'Pango Aluquém',
  ],
  Benguela: [
    'Baía Farta',
    'Balombo',
    'Benguela',
    'Bocoio',
    'Caimbambo',
    'Catumbela',
    'Chongorói',
    'Cubal',
    'Ganda',
    'Lobito',
  ],
  Bié: [
    'Andulo',
    'Camacupa',
    'Catabola',
    'Chinguar',
    'Chitembo',
    'Cuemba',
    'Cunhinga',
    'Cuíto',
    'Nharêa',
  ],
  Cabinda: ['Belize', 'Buco-Zau', 'Cabinda', 'Cacongo'],
  Cuando: ['Dirico', 'Mavinga', 'Rivungo'],
  Cubango: [
    'Calai',
    'Cuangar',
    'Cuchi',
    'Cuito Cuanavale',
    'Menongue',
    'Nancova',
  ],
  'Cuanza Norte': [
    'Ambaca',
    'Banga',
    'Bolongongo',
    'Cambambe',
    'Cazengo',
    'Golungo Alto',
    'Gonguembo',
    'Lucala',
    'Quiculungo',
    'Samba Cajú',
  ],
  'Cuanza Sul': [
    'Amboim',
    'Cassongue',
    'Cela',
    'Conda',
    'Ebo',
    'Libolo',
    'Mussende',
    'Porto Amboim',
    'Quibala',
    'Quilenda',
    'Seles',
    'Sumbe',
  ],
  Cunene: ['Cahama', 'Cuanhama', 'Curoca', 'Cuvelai', 'Namacunde', 'Ombadja'],
  Huambo: [
    'Bailundo',
    'Caála',
    'Cachiungo',
    'Chicala-Choloanga',
    'Chinjenje',
    'Ecunha',
    'Huambo',
    'Londuimbali',
    'Longonjo',
    'Mungo',
    'Ucuma',
  ],
  Huíla: [
    'Caconda',
    'Cacula',
    'Caluquembe',
    'Chibia',
    'Chicomba',
    'Chipindo',
    'Cuvango',
    'Gambos',
    'Humpata',
    'Jamba',
    'Lubango',
    'Matala',
    'Quilengues',
    'Quipungo',
  ],
  'Icolo e Bengo': ['Icolo e Bengo', 'Quiçama'],
  Luanda: [
    'Belas',
    'Cacuaco',
    'Cazenga',
    'Kilamba Kiaxi',
    'Luanda',
    'Talatona',
    'Viana',
  ],
  'Lunda Norte': [
    'Cambulo',
    'Capenda-Camulemba',
    'Caungula',
    'Chitato',
    'Cuango',
    'Cuilo',
    'Lóvua',
    'Lubalo',
    'Lucapa',
    'Xá-Muteba',
  ],
  'Lunda Sul': ['Cacolo', 'Dala', 'Muconda', 'Saurimo'],
  Malanje: [
    'Cacuso',
    'Calandula',
    'Cambundi-Catembo',
    'Cangandala',
    'Caombo',
    'Cuaba Nzogo',
    'Cunda-Dia-Baze',
    'Luquembo',
    'Malanje',
    'Marimba',
    'Massango',
    'Mucari',
    'Quela',
    'Quirima',
  ],
  Moxico: ['Camanongue', 'Cameia', 'Léua', 'Luchazes', 'Moxico'],
  'Moxico Leste': ['Alto Zambeze', 'Bundas', 'Luacano', 'Luau'],
  Namibe: ['Bibala', 'Camucuio', 'Moçâmedes', 'Tômbwa', 'Virei'],
  Uíge: [
    'Alto Cauale',
    'Ambuíla',
    'Bembe',
    'Buengas',
    'Bungo',
    'Damba',
    'Maquela do Zombo',
    'Milunga',
    'Mucaba',
    'Negage',
    'Puri',
    'Quimbele',
    'Quitexe',
    'Sanza Pombo',
    'Songo',
    'Uíge',
  ],
  Zaire: ['Cuimba', "M'banza Kongo", "N'zeto", 'Noqui', 'Soyo', 'Tomboco'],
};

export async function upsertReferenceData(prisma: PrismaClient): Promise<void> {
  for (const [provinceName, municipalities] of Object.entries(
    ANGOLA_LOCATIONS,
  )) {
    const province = await prisma.province.upsert({
      where: { name: provinceName },
      create: { name: provinceName },
      update: {},
    });
    for (const name of municipalities) {
      await prisma.municipality.upsert({
        where: { provinceId_name: { provinceId: province.id, name } },
        create: { provinceId: province.id, name },
        update: {},
      });
    }
  }
}

// Execução directa: `tsx prisma/reference-data.ts`
if (require.main === module) {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  upsertReferenceData(prisma)
    .then(() => console.log('Dados de referência actualizados.'))
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => void prisma.$disconnect());
}
