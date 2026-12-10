/**
 * Cria o PRIMEIRO Super Admin (UC-19) e mostra a ligação de activação.
 * Só funciona enquanto não existir nenhum Super Admin activado; depois disso
 * as contas criam-se em Configurações → Utilizadores.
 *
 *   npm run admin:bootstrap -- --name "Nome Completo" --email pessoa@exemplo.ao
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '../src/generated/prisma/client';

const VALIDITY_HOURS = 72;

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1]?.trim() : undefined;
}

async function main(): Promise<void> {
  const fullName = arg('name');
  const email = arg('email')?.toLowerCase();
  if (
    !fullName ||
    fullName.length < 3 ||
    !email ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
  ) {
    throw new Error(
      'Uso: npm run admin:bootstrap -- --name "Nome Completo" --email pessoa@exemplo.ao',
    );
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    const activated = await prisma.adminUser.count({
      where: {
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        activatedAt: { not: null },
      },
    });
    if (activated > 0) {
      throw new Error(
        'Já existe um Super Admin activo. Crie as contas em Configurações → Utilizadores.',
      );
    }

    const now = new Date();
    const token = randomBytes(32).toString('base64url');
    const invitation = {
      invitationTokenHash: createHash('sha256').update(token).digest('hex'),
      invitationExpiresAt: new Date(now.getTime() + VALIDITY_HOURS * 3_600_000),
      invitedAt: now,
    };

    const existing = await prisma.adminUser.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    const admin = existing
      ? await prisma.adminUser.update({
          where: { id: existing.id },
          data: {
            ...invitation,
            fullName,
            role: 'SUPER_ADMIN',
            status: 'ACTIVE',
          },
        })
      : await prisma.adminUser.create({
          data: {
            ...invitation,
            fullName,
            email,
            role: 'SUPER_ADMIN',
            status: 'ACTIVE',
          },
        });

    await prisma.auditLog.create({
      data: {
        action: existing ? 'ADMIN_USER_INVITE_RESENT' : 'ADMIN_USER_CREATED',
        entityType: 'ADMIN_USER',
        entityId: admin.id,
        actorName: 'Sistema (criação do primeiro Super Admin)',
        details: { email, role: 'SUPER_ADMIN', bootstrap: true },
      },
    });

    const appUrl = (
      process.env.PUBLIC_APP_URL ?? 'http://localhost:3000'
    ).replace(/\/+$/, '');
    console.log(`\nSuper Admin: ${fullName} <${email}>`);
    console.log(
      `Ligação de activação (válida ${VALIDITY_HOURS} h, uso único):`,
    );
    console.log(`${appUrl}/activar-conta?token=${token}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
