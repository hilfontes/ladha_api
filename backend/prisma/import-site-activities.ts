/**
 * Importa as 2 actividades que estavam nos banners do site (Novembro de 2026),
 * para o carrossel da página inicial e a página Actividades mostrarem o mesmo.
 *
 * Uso (na pasta backend): npx tsx prisma/import-site-activities.ts
 *
 * - Idempotente: uma actividade com o mesmo título não é criada outra vez.
 * - As datas já passaram, por isso não se usa o fluxo "Publicar" da aplicação
 *   (que exige uma data futura): os registos são criados directamente, como no
 *   seed, e ficam na auditoria em nome do "Sistema".
 * - Os cartazes estão em uploads/activities/ (versionados no repositório).
 */
import 'dotenv/config';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  ActivityCategory,
  ActivityPublication,
  Prisma,
  PrismaClient,
} from '../src/generated/prisma/client';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

/** Hora de Luanda (UTC+1). */
const luanda = (iso: string) => new Date(`${iso}+01:00`);

const ACTOR = 'Sistema (importação das actividades do site)';

const ACTIVITIES: Prisma.ActivityCreateInput[] = [
  {
    title: 'Seminário de Formação em Hematologia — Benguela 2026',
    category: ActivityCategory.TRAINING,
    description:
      'Capacitação em Diagnóstico e Manejo da Hemofilia e outras coagulopatias. Diagnosticar é cuidar!\n\nContactos: +244 923 875 181 / 924 192 969',
    startsAt: luanda('2026-11-03T08:00:00'),
    endsAt: luanda('2026-11-06T17:00:00'),
    location: 'Hospital Geral de Benguela',
    city: 'Benguela',
    posterPath: 'activities/seminario-hematologia-benguela-2026.jpg',
    salesStartAt: luanda('2026-10-01T08:00:00'),
    salesEndAt: luanda('2026-11-03T08:00:00'),
    publication: ActivityPublication.PUBLISHED,
    visibleInPortal: true,
  },
  {
    title: 'Palestra online: Sangramento em Mulher',
    category: ActivityCategory.TRAINING,
    description:
      'Quando o sangramento não é normal: desafios na abordagem das mulheres com distúrbios hemorrágicos.\n\nPalestrante: Feliciano Mangovo, médico especialista em Hematologia e TMO.\n\nVia Zoom, inscrição gratuita.',
    startsAt: luanda('2026-11-25T18:30:00'),
    endsAt: luanda('2026-11-25T20:00:00'),
    location: 'Online (Zoom)',
    city: 'Online',
    posterPath: 'activities/palestra-sangramento-em-mulher-2026.jpg',
    salesStartAt: luanda('2026-11-01T08:00:00'),
    salesEndAt: luanda('2026-11-25T18:30:00'),
    publication: ActivityPublication.PUBLISHED,
    visibleInPortal: true,
  },
];

async function main(): Promise<void> {
  const now = new Date();
  for (const data of ACTIVITIES) {
    const poster = resolve(process.cwd(), 'uploads', data.posterPath!);
    if (!existsSync(poster)) throw new Error(`Cartaz em falta: ${poster}`);

    const existing = await prisma.activity.findFirst({
      where: { title: data.title },
      select: { id: true },
    });
    if (existing) {
      console.log(`já existe: ${data.title}`);
      continue;
    }
    const created = await prisma.$transaction(async (tx) => {
      const activity = await tx.activity.create({
        data: { ...data, publishedAt: now },
      });
      for (const action of ['ACTIVITY_CREATED', 'ACTIVITY_PUBLISHED']) {
        await tx.auditLog.create({
          data: {
            action,
            entityType: 'ACTIVITY',
            entityId: activity.id,
            actorName: ACTOR,
            details: {
              title: activity.title,
              source: 'Banners do site (importação)',
            },
          },
        });
      }
      return activity;
    });
    console.log(`criada: ${created.title} (${created.id})`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
