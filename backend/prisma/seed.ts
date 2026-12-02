/**
 * Dados de DEMONSTRAÇÃO para desenvolvimento (npm run db:seed).
 *
 * - Todos os associados, compradores, telefones e emails são FICTÍCIOS.
 * - O "Seminário de Formação em Hematologia — Benguela 2026" vem do cartaz
 *   real (actividade.jpg); as outras actividades são fictícias.
 * - Os valores de jóia/quota/ingressos são provisórios (até existir o UC-06).
 * - As datas são relativas ao momento do seed. Volte a correr o seed para
 *   "refrescar" os dados (APAGA todos os registos destas tabelas).
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  ActivityCategory,
  ActivityPublication,
  MemberOccupation,
  MemberStatus,
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentPeriodicity,
  PaymentStatus,
  Prisma,
  PrismaClient,
} from '../src/generated/prisma/client';
import { Member } from '../src/modules/members/domain/entities/member.entity';
import {
  GuardianRelationship,
  InactivationCause,
  MemberCondition,
  MemberOccupation as DomainOccupation,
  MemberStatus as DomainStatus,
} from '../src/modules/members/domain/enums/member-status.enum';
import {
  toMemberWriteData,
  toStatusChangeData,
} from '../src/modules/members/infrastructure/mappers/member.mapper';
import { ReceiptDraftFactory } from '../src/modules/payments/application/services/receipt-draft.factory';
import {
  DONATION_RECEIPT_NOTE,
  Receipt,
} from '../src/modules/payments/domain/entities/receipt.entity';
import { FeeSchedule } from '../src/modules/payments/domain/value-objects/fee-schedule';
import {
  PAYMENT_AGGREGATE_INCLUDE,
  toDomainPayment,
} from '../src/modules/payments/infrastructure/mappers/payment.mapper';
import { isValidAngolanIban } from '../src/modules/settings/domain/settings-rules';
import { Money } from '../src/shared/domain/value-objects/money.vo';
import { YearMonth } from '../src/shared/domain/value-objects/year-month.vo';
import { upsertReferenceData } from './reference-data';

if (process.env.NODE_ENV === 'production') {
  throw new Error('O seed de demonstração não pode correr em produção.');
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não definido.');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const NOW = new Date();
const DAY_MS = 24 * 60 * 60 * 1000;
const JOINING_FEE = 5_000;
const MONTHLY_DUE = 2_000;
const MONTHLY_DUE_STUDENT = 1_000;
const ADMIN_NAME = 'Secretariado LADHA (demo)';
const TREASURER_NAME = 'Tesouraria LADHA (demo)';

// ─── Utilitários de datas (Luanda = UTC+1, sem horário de verão) ──────────

interface Month {
  year: number;
  month: number; // 1..12
}

function luandaMonth(date: Date): Month {
  const luanda = new Date(date.getTime() + 60 * 60 * 1000);
  return { year: luanda.getUTCFullYear(), month: luanda.getUTCMonth() + 1 };
}

function addMonths({ year, month }: Month, delta: number): Month {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** `days` dias a partir de agora, à hora de Luanda indicada. */
function luandaAt(days: number, hour: number, minute = 0): Date {
  const date = new Date(NOW.getTime() + days * DAY_MS);
  date.setUTCHours(hour - 1, minute, 0, 0);
  return date;
}

/** Como luandaAt, mas nunca no futuro (registos "de hoje"). */
function pastLuandaAt(daysAgo: number, hour: number, minute: number): Date {
  const date = luandaAt(-daysAgo, hour, minute);
  const limit = new Date(NOW.getTime() - 10 * 60 * 1000);
  return date > limit ? limit : date;
}

/** Gerador pseudo-aleatório determinístico (mulberry32). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Associados ────────────────────────────────────────────────────────────

const CURRENT_MONTH = luandaMonth(NOW);

const MEMBERS: ReadonlyArray<{
  name: string;
  occupation: MemberOccupation;
  status: MemberStatus;
  admittedMonthsAgo: number;
  admittedDay?: number;
  joiningFeePaid: boolean;
  /** Quotas regularizadas (migração) até ao mês corrente menos N; null = nunca pagou. */
  monthsBehind: number | null;
}> = [
  {
    name: 'Ana Paula Mendes',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 30,
    joiningFeePaid: true,
    monthsBehind: 0,
  },
  {
    name: 'Bernardo Cassule',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 26,
    joiningFeePaid: true,
    monthsBehind: -2,
  },
  {
    name: 'Celeste Muondo',
    occupation: 'STUDENT',
    status: 'ACTIVE',
    admittedMonthsAgo: 22,
    joiningFeePaid: true,
    monthsBehind: 4,
  },
  {
    name: 'Domingos Tchipilica',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 20,
    joiningFeePaid: true,
    monthsBehind: 3,
  },
  {
    name: 'Eunice Kiala',
    occupation: 'OTHER',
    status: 'ACTIVE',
    admittedMonthsAgo: 18,
    joiningFeePaid: true,
    monthsBehind: 1,
  },
  {
    name: 'Fernando Ngola',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 16,
    joiningFeePaid: true,
    monthsBehind: -6,
  },
  {
    name: 'Graça Sapalo',
    occupation: 'STUDENT',
    status: 'ACTIVE',
    admittedMonthsAgo: 14,
    joiningFeePaid: true,
    monthsBehind: 1,
  },
  {
    name: 'Hélder Capemba',
    occupation: 'WORKER',
    status: 'SUSPENDED',
    admittedMonthsAgo: 13,
    joiningFeePaid: true,
    monthsBehind: 7,
  },
  {
    name: 'Isabel Lutucuta',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 12,
    joiningFeePaid: true,
    monthsBehind: 2,
  },
  {
    name: 'Joaquim Mbala',
    occupation: 'OTHER',
    status: 'ACTIVE',
    admittedMonthsAgo: 10,
    joiningFeePaid: true,
    monthsBehind: 5,
  },
  {
    name: 'Luzia Cangombe',
    occupation: 'STUDENT',
    status: 'ACTIVE',
    admittedMonthsAgo: 9,
    joiningFeePaid: true,
    monthsBehind: 1,
  },
  {
    name: 'Manuel Quissanga',
    occupation: 'WORKER',
    status: 'INACTIVE',
    admittedMonthsAgo: 28,
    joiningFeePaid: true,
    monthsBehind: 10,
  },
  {
    name: 'Nádia Sebastião',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 7,
    joiningFeePaid: true,
    monthsBehind: -3,
  },
  {
    name: 'Osvaldo Kalunga',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 5,
    joiningFeePaid: true,
    monthsBehind: 2,
  },
  {
    name: 'Patrícia Vunge',
    occupation: 'STUDENT',
    status: 'ACTIVE',
    admittedMonthsAgo: 3,
    joiningFeePaid: true,
    monthsBehind: 3,
  },
  {
    name: 'Rui Mateus',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 2,
    joiningFeePaid: false,
    monthsBehind: null,
  },
  {
    name: 'Sara Chilombo',
    occupation: 'OTHER',
    status: 'ACTIVE',
    admittedMonthsAgo: 0,
    admittedDay: 3,
    joiningFeePaid: true,
    monthsBehind: 0,
  },
  {
    name: 'Teresa Kandimba',
    occupation: 'WORKER',
    status: 'ACTIVE',
    admittedMonthsAgo: 0,
    admittedDay: 1,
    joiningFeePaid: false,
    monthsBehind: null,
  },
];

const EXTERNAL_BUYERS = [
  'Carlos Nzinga',
  'Mariana Tomás',
  'Adelino Cassoma',
  'Beatriz Kapinga',
  'Edson Muteka',
  'Filomena Ndala',
  'Gaspar Chiwale',
  'Helena Mufuma',
  'Inácio Tchissola',
  'Judite Kanjila',
];

// ─── Actividades ───────────────────────────────────────────────────────────

interface TicketSeed {
  key: string;
  name: string;
  price: number;
  quantity?: number;
  membersOnly?: boolean;
  requiresDuesUpToDate?: boolean;
  /** Lugares ocupados (reservas + emitidos) a gerar com compras confirmadas. */
  targetSold: number;
}

interface ActivitySeed {
  key: string;
  data: Omit<Prisma.ActivityCreateInput, 'ticketTypes'>;
  tickets: TicketSeed[];
}

const luandaDate = (iso: string) => new Date(`${iso}+01:00`);

const ACTIVITIES: ActivitySeed[] = [
  {
    key: 'seminario',
    data: {
      title: 'Seminário de Formação em Hematologia — Benguela 2026',
      category: ActivityCategory.TRAINING,
      description:
        'Capacitação em Diagnóstico e Manejo da Hemofilia e outras coagulopatias. Diagnosticar é cuidar!',
      startsAt: luandaDate('2026-11-03T08:00:00'),
      endsAt: luandaDate('2026-11-06T17:00:00'),
      location: 'Hospital Geral de Benguela',
      city: 'Benguela',
      posterPath: 'activities/seminario-hematologia-benguela-2026.jpg',
      salesStartAt: luandaDate('2026-10-01T08:00:00'),
      salesEndAt: luandaDate('2026-11-03T08:00:00'),
      publication: ActivityPublication.PUBLISHED,
    },
    tickets: [],
  },
  {
    key: 'convivio',
    data: {
      title: 'Convívio de Fim de Ano com as Famílias',
      category: ActivityCategory.SOCIAL,
      description:
        'Uma tarde de partilha entre associados, doentes e famílias, com actividades para as crianças.',
      startsAt: luandaAt(5, 14),
      endsAt: luandaAt(5, 19),
      location: 'Sede da LADHA — Hospital Pediátrico David Bernardino',
      city: 'Luanda',
      capacity: 40,
      salesStartAt: luandaAt(-40, 8),
      salesEndAt: luandaAt(3, 18),
      publication: ActivityPublication.PUBLISHED,
    },
    tickets: [
      { key: 'convivio-adulto', name: 'Adulto', price: 3_000, targetSold: 26 },
      { key: 'convivio-crianca', name: 'Criança', price: 0, targetSold: 14 },
    ],
  },
  {
    key: 'gala',
    data: {
      title: 'Gala Solidária LADHA',
      category: ActivityCategory.FUNDRAISING,
      description:
        'Jantar de angariação de fundos para o apoio ao tratamento de crianças com doenças hematológicas.\n\n**Programa**\n- 19:00 Recepção e cocktail\n- 20:00 Jantar e leilão solidário\n- 22:00 Música ao vivo\n\nO valor dos ingressos reverte integralmente para o fundo de apoio aos doentes.',
      startsAt: luandaAt(24, 19),
      endsAt: luandaAt(24, 23, 30),
      location: 'Luanda — local a confirmar',
      city: 'Luanda',
      capacity: 300,
      salesStartAt: luandaAt(-30, 8),
      salesEndAt: luandaAt(23, 18),
      publication: ActivityPublication.PUBLISHED,
    },
    tickets: [
      { key: 'gala-normal', name: 'Normal', price: 25_000, targetSold: 46 },
      {
        key: 'gala-associado',
        name: 'Associado',
        price: 15_000,
        quantity: 100,
        membersOnly: true,
        requiresDuesUpToDate: true,
        targetSold: 18,
      },
    ],
  },
  {
    key: 'doacao',
    data: {
      title: 'Campanha de Doação de Sangue',
      category: ActivityCategory.AWARENESS,
      description:
        'Doar sangue salva vidas. Inscreva-se e ajude os doentes que dependem de transfusões.',
      startsAt: luandaAt(45, 8),
      endsAt: luandaAt(45, 14),
      location: 'Hospital Pediátrico David Bernardino',
      city: 'Luanda',
      capacity: 150,
      salesStartAt: luandaAt(-5, 8),
      salesEndAt: luandaAt(44, 18),
      publication: ActivityPublication.PUBLISHED,
    },
    tickets: [
      { key: 'doacao-inscricao', name: 'Inscrição', price: 0, targetSold: 38 },
    ],
  },
  {
    key: 'caminhada',
    data: {
      title: 'Caminhada Solidária pela Hemofilia',
      category: ActivityCategory.SPORTS,
      description:
        'Caminhada de sensibilização para a hemofilia e outras coagulopatias. Traga a família!',
      startsAt: luandaAt(80, 7),
      endsAt: luandaAt(80, 11),
      location: 'Marginal de Luanda',
      city: 'Luanda',
      capacity: 500,
      salesStartAt: luandaAt(-10, 8),
      salesEndAt: luandaAt(79, 18),
      publication: ActivityPublication.PUBLISHED,
    },
    tickets: [
      { key: 'caminhada-normal', name: 'Normal', price: 5_000, targetSold: 24 },
      {
        key: 'caminhada-crianca',
        name: 'Criança',
        price: 2_000,
        targetSold: 12,
      },
    ],
  },
  {
    // UC-16: cancelada com compras confirmadas (a reembolsar, reembolsada, donativo).
    key: 'feira',
    data: {
      title: 'Feira Solidária de Natal',
      category: ActivityCategory.FUNDRAISING,
      description:
        'Feira de artesanato e doces com bancas de voluntários. Cancelada por falta de autorização do espaço.',
      startsAt: luandaAt(12, 9),
      endsAt: luandaAt(12, 17),
      location: 'Largo da Independência',
      city: 'Luanda',
      capacity: 200,
      salesStartAt: luandaAt(-25, 8),
      salesEndAt: luandaAt(11, 18),
      publication: ActivityPublication.CANCELLED,
      cancelledAt: pastLuandaAt(2, 10, 0),
      cancelledByName: 'Administrador (sem sessão)',
      cancellationReason:
        'O espaço deixou de estar disponível na data prevista. Pedimos desculpa pelo incómodo.',
    },
    tickets: [
      { key: 'feira-entrada', name: 'Entrada', price: 1_000, targetSold: 0 },
      {
        key: 'feira-banca',
        name: 'Banca',
        price: 10_000,
        quantity: 20,
        targetSold: 0,
      },
    ],
  },
  {
    key: 'palestra',
    data: {
      title: 'Palestra: Viver com Drepanocitose',
      category: ActivityCategory.TRAINING,
      description:
        'Palestra sobre o dia-a-dia com drepanocitose: crises, prevenção e apoio às famílias.',
      startsAt: luandaAt(60, 10),
      endsAt: luandaAt(60, 12),
      location: 'A definir',
      city: 'Luanda',
      capacity: 80,
      salesStartAt: luandaAt(20, 8),
      salesEndAt: luandaAt(59, 18),
      publication: ActivityPublication.DRAFT,
    },
    tickets: [],
  },
];

// ─── Pagamentos ────────────────────────────────────────────────────────────

type LineSpec =
  | { kind: 'fee' }
  /** N meses: os mais antigos em aberto (RN-04), calculados pelo domínio. */
  | { kind: 'dues'; months: number }
  | { kind: 'ticket'; ticket: string; quantity: number };

interface PaymentSeed {
  daysAgo: number;
  time: [number, number];
  /** Índice em MEMBERS ou nome de comprador externo. */
  payer: number | string;
  lines: LineSpec[];
  /** Nulo nas reservas sem comprovativo e nos pedidos gratuitos. */
  method: PaymentMethod | null;
  origin: PaymentOrigin;
  status: PaymentStatus;
  reference?: string;
  possibleDuplicate?: boolean;
  /** UC-15 — reserva do portal sem comprovativo (a aguardar ou expirada). */
  reservation?: 'AWAITING' | 'EXPIRED';
  /** UC-16 — compra de uma actividade cancelada. */
  refund?: 'REQUESTED' | 'REFUNDED' | 'DONATION';
}

/** Pagamentos "recentes" desenhados à mão para o dashboard. */
const CURATED_PAYMENTS: PaymentSeed[] = [
  {
    // UC-15: reserva no portal à espera do comprovativo (expira em ~40 h).
    daysAgo: 0,
    time: [7, 50],
    payer: 13,
    lines: [{ kind: 'ticket', ticket: 'gala-normal', quantity: 2 }],
    method: null,
    origin: 'MEMBER',
    status: 'PENDING',
    reservation: 'AWAITING',
  },
  {
    // UC-15 A1: reserva expirada (lugares libertados).
    daysAgo: 4,
    time: [19, 5],
    payer: 10,
    lines: [{ kind: 'ticket', ticket: 'caminhada-normal', quantity: 3 }],
    method: null,
    origin: 'MEMBER',
    status: 'EXPIRED',
    reservation: 'EXPIRED',
  },
  {
    // UC-15 A3: pedido gratuito, pendente até o Administrador confirmar.
    daysAgo: 1,
    time: [20, 12],
    payer: 4,
    lines: [{ kind: 'ticket', ticket: 'doacao-inscricao', quantity: 1 }],
    method: null,
    origin: 'MEMBER',
    status: 'PENDING',
  },
  {
    daysAgo: 15,
    time: [10, 30],
    payer: 3,
    lines: [{ kind: 'ticket', ticket: 'feira-banca', quantity: 1 }],
    method: 'BANK_TRANSFER',
    origin: 'MEMBER',
    status: 'TO_REFUND',
    reference: 'TRF-2026-113300',
    refund: 'REQUESTED',
  },
  {
    daysAgo: 13,
    time: [12, 0],
    payer: 'Rosa Kiala',
    lines: [{ kind: 'ticket', ticket: 'feira-entrada', quantity: 4 }],
    method: 'CASH',
    origin: 'ADMIN',
    status: 'TO_REFUND',
    refund: 'REQUESTED',
  },
  {
    daysAgo: 18,
    time: [9, 20],
    payer: 6,
    lines: [{ kind: 'ticket', ticket: 'feira-banca', quantity: 1 }],
    method: 'MULTICAIXA_EXPRESS',
    origin: 'MEMBER',
    status: 'REFUNDED',
    reference: 'MCX-57300911',
    refund: 'REFUNDED',
  },
  {
    daysAgo: 17,
    time: [16, 45],
    payer: 'Paulo Cassoma',
    lines: [{ kind: 'ticket', ticket: 'feira-entrada', quantity: 2 }],
    method: 'POS',
    origin: 'ADMIN',
    status: 'CONFIRMED',
    refund: 'DONATION',
  },
  {
    // UC-11: confirmado por engano e anulado — os meses voltaram a ficar em aberto.
    daysAgo: 20,
    time: [11, 30],
    payer: 9,
    lines: [{ kind: 'dues', months: 2 }],
    method: 'BANK_TRANSFER',
    origin: 'ADMIN',
    status: 'VOIDED',
    reference: 'TRF-2026-110077',
  },
  {
    daysAgo: 0,
    time: [9, 42],
    payer: 14,
    lines: [{ kind: 'dues', months: 3 }],
    method: 'MULTICAIXA_EXPRESS',
    origin: 'MEMBER',
    status: 'PENDING',
    reference: 'MCX-58210447',
  },
  {
    daysAgo: 0,
    time: [8, 15],
    payer: 'Carlos Nzinga',
    lines: [{ kind: 'ticket', ticket: 'gala-normal', quantity: 2 }],
    method: 'CASH',
    origin: 'ADMIN',
    status: 'CONFIRMED',
  },
  {
    daysAgo: 1,
    time: [17, 5],
    payer: 2,
    lines: [{ kind: 'dues', months: 3 }],
    method: 'BANK_TRANSFER',
    origin: 'MEMBER',
    status: 'PENDING',
    reference: 'TRF-2026-118842',
    possibleDuplicate: true,
  },
  {
    daysAgo: 1,
    time: [11, 20],
    payer: 0,
    lines: [{ kind: 'dues', months: 1 }],
    method: 'MULTICAIXA_EXPRESS',
    origin: 'MEMBER',
    status: 'CONFIRMED',
    reference: 'MCX-58190012',
  },
  {
    daysAgo: 2,
    time: [15, 48],
    payer: 15,
    lines: [{ kind: 'fee' }, { kind: 'dues', months: 3 }],
    method: 'BANK_DEPOSIT',
    origin: 'MEMBER',
    status: 'PENDING',
    reference: 'DEP-00451277',
  },
  {
    daysAgo: 2,
    time: [10, 2],
    payer: 12,
    lines: [{ kind: 'ticket', ticket: 'gala-associado', quantity: 1 }],
    method: 'BANK_TRANSFER',
    origin: 'MEMBER',
    status: 'CONFIRMED',
    reference: 'TRF-2026-118120',
  },
  {
    daysAgo: 3,
    time: [16, 30],
    payer: 9,
    lines: [{ kind: 'dues', months: 1 }],
    method: 'MULTICAIXA_EXPRESS',
    origin: 'MEMBER',
    status: 'REJECTED',
    reference: 'MCX-58011938',
  },
  {
    daysAgo: 3,
    time: [9, 10],
    payer: 6,
    lines: [{ kind: 'dues', months: 12 }],
    method: 'BANK_TRANSFER',
    origin: 'ADMIN',
    status: 'CONFIRMED',
    reference: 'TRF-2026-117604',
  },
  {
    daysAgo: 4,
    time: [14, 12],
    payer: 17,
    lines: [{ kind: 'fee' }],
    method: 'CASH',
    origin: 'ADMIN',
    status: 'PENDING',
  },
  {
    daysAgo: 5,
    time: [12, 55],
    payer: 'Mariana Tomás',
    lines: [
      { kind: 'ticket', ticket: 'caminhada-normal', quantity: 2 },
      { kind: 'ticket', ticket: 'caminhada-crianca', quantity: 3 },
    ],
    method: 'POS',
    origin: 'ADMIN',
    status: 'CONFIRMED',
  },
  {
    daysAgo: 6,
    time: [18, 40],
    payer: 4,
    lines: [{ kind: 'dues', months: 1 }],
    method: 'MULTICAIXA_EXPRESS',
    origin: 'MEMBER',
    status: 'CANCELLED',
    reference: 'MCX-57900551',
  },
  {
    daysAgo: 7,
    time: [10, 25],
    payer: 3,
    lines: [{ kind: 'dues', months: 6 }],
    method: 'BANK_TRANSFER',
    origin: 'MEMBER',
    status: 'CONFIRMED',
    reference: 'TRF-2026-116390',
  },
  {
    daysAgo: 8,
    time: [9, 5],
    payer: 10,
    lines: [{ kind: 'dues', months: 1 }],
    method: 'CASH',
    origin: 'ADMIN',
    status: 'CONFIRMED',
  },
  {
    daysAgo: 9,
    time: [13, 37],
    payer: 1,
    lines: [{ kind: 'ticket', ticket: 'gala-associado', quantity: 2 }],
    method: 'BANK_TRANSFER',
    origin: 'MEMBER',
    status: 'PENDING',
    reference: 'TRF-2026-115201',
  },
  {
    daysAgo: 10,
    time: [11, 0],
    payer: 16,
    lines: [{ kind: 'dues', months: 1 }],
    method: 'CASH',
    origin: 'ADMIN',
    status: 'CONFIRMED',
  },
  {
    daysAgo: 12,
    time: [15, 15],
    payer: 8,
    lines: [{ kind: 'dues', months: 3 }],
    method: 'BANK_DEPOSIT',
    origin: 'MEMBER',
    status: 'CONFIRMED',
    reference: 'DEP-00449810',
  },
  {
    daysAgo: 14,
    time: [10, 45],
    payer: 13,
    lines: [{ kind: 'dues', months: 1 }],
    method: 'MULTICAIXA_EXPRESS',
    origin: 'MEMBER',
    status: 'CONFIRMED',
    reference: 'MCX-57511130',
  },
  {
    daysAgo: 16,
    time: [16, 2],
    payer: 5,
    lines: [{ kind: 'dues', months: 6 }],
    method: 'BANK_TRANSFER',
    origin: 'MEMBER',
    status: 'REJECTED',
    reference: 'TRF-2026-112954',
  },
  {
    daysAgo: 33,
    time: [10, 10],
    payer: 11,
    lines: [{ kind: 'dues', months: 1 }],
    method: 'MULTICAIXA_EXPRESS',
    origin: 'MEMBER',
    status: 'CONFIRMED',
    reference: 'MCX-56110093',
  },
];

/**
 * Compras de ingressos confirmadas (8 a 35 dias atrás) para atingir os
 * lugares ocupados de cada tipo (`targetSold`), descontando os curados.
 */
function generateTicketPurchases(): PaymentSeed[] {
  const rand = random(20261119);
  const pick = <T>(items: readonly T[]): T =>
    items[Math.floor(rand() * items.length)];

  const curatedSold = new Map<string, number>();
  for (const payment of CURATED_PAYMENTS) {
    if (payment.status !== 'PENDING' && payment.status !== 'CONFIRMED')
      continue;
    for (const line of payment.lines) {
      if (line.kind === 'ticket') {
        curatedSold.set(
          line.ticket,
          (curatedSold.get(line.ticket) ?? 0) + line.quantity,
        );
      }
    }
  }

  const activeMemberIndexes = MEMBERS.flatMap((m, i) =>
    m.status === 'ACTIVE' ? [i] : [],
  );
  const purchases: PaymentSeed[] = [];

  for (const activity of ACTIVITIES) {
    for (const ticket of activity.tickets) {
      let remaining = ticket.targetSold - (curatedSold.get(ticket.key) ?? 0);
      while (remaining > 0) {
        const quantity = Math.min(remaining, 1 + Math.floor(rand() * 4));
        remaining -= quantity;
        const byMember = ticket.membersOnly || rand() < 0.5;
        const method = pick<PaymentMethod>([
          'BANK_TRANSFER',
          'MULTICAIXA_EXPRESS',
          'CASH',
          'POS',
        ]);
        const inPerson = method === 'CASH' || method === 'POS';
        const free = ticket.price === 0;
        purchases.push({
          daysAgo: 8 + Math.floor(rand() * 28),
          time: [8 + Math.floor(rand() * 10), Math.floor(rand() * 60)],
          payer: byMember ? pick(activeMemberIndexes) : pick(EXTERNAL_BUYERS),
          lines: [{ kind: 'ticket', ticket: ticket.key, quantity }],
          // Gratuitos (UC-15 A3): sem passo de pagamento.
          method: free ? null : method,
          origin: byMember && (free || !inPerson) ? 'MEMBER' : 'ADMIN',
          status: 'CONFIRMED',
          reference:
            free || inPerson
              ? undefined
              : `REF-${Math.floor(rand() * 9e7 + 1e7)}`,
        });
      }
    }
  }
  return purchases;
}

// ─── Fichas de associado (dados fictícios) ────────────────────────────────

const PLACES: ReadonlyArray<[string, string]> = [
  ['Luanda', 'Kilamba Kiaxi'],
  ['Luanda', 'Belas'],
  ['Luanda', 'Cazenga'],
  ['Luanda', 'Talatona'],
  ['Luanda', 'Viana'],
  ['Luanda', 'Cacuaco'],
  ['Benguela', 'Lobito'],
  ['Huíla', 'Lubango'],
];
const NEIGHBOURHOODS = [
  'Bairro Popular',
  'Golfe 2',
  'Rocha Pinto',
  'Maculusso',
  'Prenda',
  'Cassequel',
  'Nova Vida',
  'Zango 3',
];
const CONDITIONS: Record<number, MemberCondition[]> = {
  2: [MemberCondition.SICKLE_CELL],
  5: [MemberCondition.HEMOPHILIA_A],
  10: [MemberCondition.HEMOPHILIA_B],
  14: [MemberCondition.VON_WILLEBRAND],
};
const FAMILY_HEMOPHILIA: Record<number, string> = {
  0: 'Filho — Pedro Mendes',
  7: 'Irmão — Abel Capemba',
};
const FAMILY_SICKLE_CELL: Record<number, string> = {
  3: 'Filha — Rosa Tchipilica',
  12: 'Sobrinho — Edgar Sebastião',
};
/** Associada menor de idade (com encarregado de educação). */
const MINOR_INDEX = 10;

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildSeedMember(
  index: number,
  seed: (typeof MEMBERS)[number],
  findMunicipality: (
    province: string,
    name: string,
  ) => { id: number; provinceId: number },
): Member {
  const memberNumber = 101 + index;
  const [provinceName, municipalityName] = PLACES[index % PLACES.length];
  const municipality = findMunicipality(provinceName, municipalityName);
  const admission = addMonths(CURRENT_MONTH, -seed.admittedMonthsAgo);
  const todayDay = luandaAt(0, 12).getUTCDate();
  const admissionDate = new Date(
    Date.UTC(
      admission.year,
      admission.month - 1,
      Math.min(seed.admittedDay ?? 15, todayDay),
    ),
  );
  const age = index === MINOR_INDEX ? 16 : 22 + ((index * 7) % 45);
  const birthDate = new Date(
    Date.UTC(
      NOW.getUTCFullYear() - age,
      (index * 5) % 12,
      1 + ((index * 3) % 27),
    ),
  );
  const conditions = CONDITIONS[index] ?? [];
  const dues =
    seed.monthsBehind === null
      ? null
      : addMonths(CURRENT_MONTH, -seed.monthsBehind);

  const member = Member.register(
    {
      id: crypto.randomUUID(),
      memberNumber,
      admissionDate: isoDate(admissionDate),
      legacy: {
        joiningFeePaid: seed.joiningFeePaid,
        duesPaidThrough: dues
          ? `${dues.year}-${String(dues.month).padStart(2, '0')}`
          : null,
      },
      profile: {
        fullName: seed.name,
        birthDate: isoDate(birthDate),
        nationality: 'AO',
        idDocumentNumber: `${String(4815000 + index * 137).padStart(9, '0')}LA0${40 + (index % 10)}`,
        address: `${NEIGHBOURHOODS[index % NEIGHBOURHOODS.length]}, Rua ${index + 3}, Casa ${10 + index}`,
        provinceId: municipality.provinceId,
        municipalityId: municipality.id,
        phone: `923000${memberNumber}`,
        phoneAlt: index % 3 === 0 ? `912000${memberNumber}` : null,
        email: `associado${memberNumber}@exemplo.ao`,
        occupation: seed.occupation as DomainOccupation,
        occupationOther:
          seed.occupation === 'OTHER'
            ? index % 2
              ? 'Reformado'
              : 'Doméstica'
            : null,
        familyHemophilia: Boolean(FAMILY_HEMOPHILIA[index]),
        familyHemophiliaDetails: FAMILY_HEMOPHILIA[index] ?? null,
        familySickleCell: Boolean(FAMILY_SICKLE_CELL[index]),
        familySickleCellDetails: FAMILY_SICKLE_CELL[index] ?? null,
        conditions,
        healthDataConsent: conditions.length > 0,
        guardian:
          index === MINOR_INDEX
            ? {
                name: 'Marta Cangombe',
                relationship: GuardianRelationship.MOTHER,
                phone: '923000990',
              }
            : null,
        notes: index === 9 ? 'Prefere ser contactado por telefone.' : null,
      },
    },
    NOW,
  );

  // UC-03 — histórico de estado dos associados suspensos/inactivos.
  if (seed.status === 'SUSPENDED') {
    member.changeStatus(
      {
        changeId: crypto.randomUUID(),
        to: DomainStatus.SUSPENDED,
        effectiveDate: isoDate(luandaAt(-180, 12)),
        reason: 'Suspensão a pedido do associado por ausência prolongada.',
        changedBy: 'Seed de demonstração',
      },
      NOW,
    );
  } else if (seed.status === 'INACTIVE') {
    member.changeStatus(
      {
        changeId: crypto.randomUUID(),
        to: DomainStatus.INACTIVE,
        effectiveDate: isoDate(luandaAt(-270, 12)),
        reason: 'Desistência comunicada por carta à direcção.',
        inactivationCause: InactivationCause.WITHDRAWAL,
        changedBy: 'Seed de demonstração',
      },
      NOW,
    );
  }
  return member;
}

// ─── Execução ──────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE audit_logs, admin_users, terms_versions, system_settings, member_status_changes, tickets, ticket_sequences, receipts, receipt_sequences, payment_lines, payments, bank_accounts, fee_tables, ticket_types, activities, members RESTART IDENTITY CASCADE',
  );
  await upsertReferenceData(prisma);
  const municipalities = await prisma.municipality.findMany({
    include: { province: true },
  });
  const findMunicipality = (province: string, name: string) => {
    const found = municipalities.find(
      (m) => m.province.name === province && m.name === name,
    );
    if (!found) throw new Error(`Município em falta: ${province}/${name}`);
    return found;
  };

  // Associados — criados pela entidade de domínio (mesmas regras da ficha).
  const members: {
    id: string;
    fullName: string;
    phone: string;
    memberNumber: number;
  }[] = [];
  /** Estado de quotas de cada associado, actualizado à medida que os pagamentos são criados. */
  const accounts: Member[] = [];
  for (const [index, seed] of MEMBERS.entries()) {
    const member = buildSeedMember(index, seed, findMunicipality);
    // Fichas migradas: a data de criação acompanha a admissão.
    await prisma.member.create({
      data: { ...toMemberWriteData(member), createdAt: member.admissionDate },
    });
    for (const change of member.statusHistory) {
      await prisma.memberStatusChange.create({
        data: toStatusChangeData(member.id, change),
      });
    }
    accounts.push(member);
    members.push({
      id: member.id,
      fullName: member.fullName,
      phone: member.profile.phone.value,
      memberNumber: member.memberNumber,
    });
  }
  // A sequência continua depois do maior nº de associado (UC-01 A1).
  await prisma.$executeRawUnsafe(
    `SELECT setval(pg_get_serial_sequence('members', 'member_number'), (SELECT MAX(member_number) FROM members))`,
  );

  // Actividades e tipos de ingresso
  const ticketTypes = new Map<
    string,
    { id: string; name: string; price: number; activityTitle: string }
  >();
  for (const activity of ACTIVITIES) {
    const created = await prisma.activity.create({
      data: {
        ...activity.data,
        publishedAt:
          activity.data.publication === ActivityPublication.DRAFT
            ? null
            : (activity.data.salesStartAt as Date),
        ticketTypes: {
          create: activity.tickets.map((ticket, position) => ({
            position,
            name: ticket.name,
            price: ticket.price,
            quantity: ticket.quantity ?? null,
            membersOnly: ticket.membersOnly ?? false,
            requiresDuesUpToDate: ticket.requiresDuesUpToDate ?? false,
          })),
        },
      },
      include: { ticketTypes: true },
    });
    for (const ticket of activity.tickets) {
      const row = created.ticketTypes.find((t) => t.name === ticket.name)!;
      ticketTypes.set(ticket.key, {
        id: row.id,
        name: row.name,
        price: ticket.price,
        activityTitle: created.title,
      });
    }
  }

  // Tabela de valores (UC-06) e contas da LADHA — provisórias, de demonstração.
  await prisma.feeTable.create({
    data: {
      validFrom: new Date(Date.UTC(2024, 0, 1)),
      joiningFee: JOINING_FEE,
      monthlyDueWorker: MONTHLY_DUE,
      monthlyDueStudent: MONTHLY_DUE_STUDENT,
      monthlyDueOther: MONTHLY_DUE,
    },
  });
  const bankAccount = await prisma.bankAccount.create({
    data: {
      position: 0,
      bank: 'Banco de demonstração',
      holder: 'LADHA — Liga dos Amigos de Doentes Hematológicos de Angola',
      iban: demoIban('0000000000000000001'),
      accountNumber: '0000000001',
    },
  });
  await prisma.bankAccount.create({
    data: {
      position: 1,
      bank: 'Banco de demonstração 2',
      holder: 'LADHA — Liga dos Amigos de Doentes Hematológicos de Angola',
      iban: demoIban('0000000000000000002'),
      accountNumber: '0000000002',
    },
  });
  const schedule = new FeeSchedule([
    {
      validFrom: YearMonth.of(2024, 1),
      joiningFee: Money.fromKwanza(JOINING_FEE),
      monthlyDue: {
        [DomainOccupation.WORKER]: Money.fromKwanza(MONTHLY_DUE),
        [DomainOccupation.STUDENT]: Money.fromKwanza(MONTHLY_DUE_STUDENT),
        [DomainOccupation.OTHER]: Money.fromKwanza(MONTHLY_DUE),
      },
    },
  ]);
  const lastPayable = YearMonth.fromDate(NOW).addMonths(12);

  // Pagamentos por ordem de submissão: cada pagamento de quotas cobre os
  // meses em aberto mais antigos nesse momento (RN-04), como na aplicação.
  const seeds = [...CURATED_PAYMENTS, ...generateTicketPurchases()]
    .map((seed) => ({
      seed,
      submittedAt: pastLuandaAt(seed.daysAgo, ...seed.time),
    }))
    .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());

  const toIssue: { id: string; confirmedAt: Date }[] = [];
  let created = 0;
  for (const { seed, submittedAt } of seeds) {
    const index = typeof seed.payer === 'number' ? seed.payer : null;
    const member = index !== null ? members[index] : null;
    const account = index !== null ? accounts[index] : null;
    const takesItems = seed.status === 'PENDING' || seed.status === 'CONFIRMED';

    const lines: Omit<Prisma.PaymentLineCreateManyPaymentInput, 'position'>[] =
      [];
    const months: YearMonth[] = [];
    let adjusted = false;
    for (const line of seed.lines) {
      if (line.kind === 'fee') {
        if (account?.joiningFeeState() !== 'DUE') {
          adjusted = true;
          continue;
        }
        lines.push({ type: PaymentLineType.JOINING_FEE, amount: JOINING_FEE });
      } else if (line.kind === 'dues') {
        const open = account!.nextOpenMonths(line.months, lastPayable);
        if (open.length < line.months) adjusted = true;
        for (const month of open) {
          months.push(month);
          lines.push({
            type: PaymentLineType.MONTHLY_DUE,
            amount: schedule
              .monthlyDue(month, account!.profile.occupation)
              .toKwanza(),
            periodMonth: new Date(Date.UTC(month.year, month.month - 1, 1)),
          });
        }
      } else {
        const ticket = ticketTypes.get(line.ticket)!;
        lines.push({
          type: PaymentLineType.TICKET,
          amount: ticket.price * line.quantity,
          ticketTypeId: ticket.id,
          quantity: line.quantity,
          activityTitle: ticket.activityTitle,
          ticketTypeName: ticket.name,
        });
      }
    }
    if (adjusted) {
      console.warn(
        `Seed: pagamento de ${member?.fullName ?? String(seed.payer)} ajustado (sem jóia/meses em aberto suficientes).`,
      );
    }
    if (lines.length === 0) continue;

    const hasFee = lines.some((l) => l.type === PaymentLineType.JOINING_FEE);
    if (account && index !== null && takesItems) {
      const coverage = account.coverage;
      const confirmed = seed.status === 'CONFIRMED';
      accounts[index] = account.withPaymentCoverage({
        joiningFee: hasFee
          ? confirmed
            ? 'PAID'
            : 'PENDING'
          : coverage.joiningFee,
        paidMonths: confirmed
          ? [...coverage.paidMonths, ...months]
          : coverage.paidMonths,
        pendingMonths: confirmed
          ? coverage.pendingMonths
          : [...coverage.pendingMonths, ...months],
      });
    }

    const total = lines.reduce((sum, line) => sum + Number(line.amount), 0);
    const reviewed = seed.status !== 'PENDING' && seed.status !== 'CANCELLED';
    const confirmedAt =
      seed.status === 'CONFIRMED' ||
      seed.status === 'VOIDED' ||
      seed.status === 'TO_REFUND' ||
      seed.status === 'REFUNDED'
        ? new Date(
            Math.min(submittedAt.getTime() + 45 * 60 * 1000, NOW.getTime()),
          )
        : null;
    const byBank =
      seed.method === 'BANK_TRANSFER' || seed.method === 'BANK_DEPOSIT';
    const registeredByName =
      seed.origin === 'ADMIN' || !member
        ? ADMIN_NAME
        : `Associado nº ${String(member.memberNumber).padStart(6, '0')} — ${member.fullName}`;

    const payment = await prisma.payment.create({
      data: {
        memberId: member?.id ?? null,
        payerName: member?.fullName ?? (seed.payer as string),
        payerPhone:
          member?.phone ??
          `+244923000${String(900 + (seed.payer as string).length)}`,
        payerMemberNumber: member?.memberNumber ?? null,
        method: seed.method,
        reference: seed.reference ?? null,
        payerEmail: null,
        destinationAccountId:
          byBank && (reviewed || seed.origin === 'ADMIN')
            ? bankAccount.id
            : null,
        origin: seed.origin,
        status: seed.status,
        periodicity: months.length > 0 ? periodicityOf(months.length) : null,
        total,
        paidAt: seed.method
          ? luandaCalendarDay(
              new Date(submittedAt.getTime() - 2 * 60 * 60 * 1000),
            )
          : null,
        ...(seed.reservation === 'AWAITING'
          ? {
              reservationExpiresAt: new Date(
                submittedAt.getTime() + 48 * 60 * 60 * 1000,
              ),
            }
          : {}),
        ...(seed.reservation === 'EXPIRED'
          ? { expiredAt: new Date(submittedAt.getTime() + 48 * 60 * 60 * 1000) }
          : {}),
        ...refundFields(seed, confirmedAt),
        submittedAt,
        registeredByName,
        confirmedAt,
        confirmedByName: confirmedAt ? TREASURER_NAME : null,
        possibleDuplicate: seed.possibleDuplicate ?? false,
        ...(seed.status === 'REJECTED'
          ? {
              rejectedAt: new Date(submittedAt.getTime() + 3 * 60 * 60 * 1000),
              rejectedByName: TREASURER_NAME,
              rejectionReason: 'NOT_IN_STATEMENT' as const,
              rejectionDetails:
                'A transferência não aparece no extracto da conta. Confirme a referência e volte a submeter.',
            }
          : {}),
        ...(seed.status === 'CANCELLED'
          ? { cancelledAt: new Date(submittedAt.getTime() + 60 * 60 * 1000) }
          : {}),
        ...(seed.status === 'VOIDED' && confirmedAt
          ? {
              voidedAt: new Date(confirmedAt.getTime() + 2 * DAY_MS),
              voidedByName: TREASURER_NAME,
              voidReason:
                'Pagamento lançado no associado errado — o valor foi registado de novo na ficha correcta.',
            }
          : {}),
        lines: {
          createMany: {
            data: lines.map((line, position) => ({ ...line, position })),
          },
        },
      },
    });
    created += 1;
    if (confirmedAt && total > 0) {
      toIssue.push({ id: payment.id, confirmedAt });
    }
  }

  // Recibos: pelo mesmo código da aplicação (snapshot + nº sequencial por ano
  // de confirmação). Valor 0 não gera recibo (UC-15 A3).
  const factory = new ReceiptDraftFactory();
  const bankAccounts = new Map(
    (await prisma.bankAccount.findMany()).map((a) => [a.id, a]),
  );
  const sequenceByYear = new Map<number, number>();
  toIssue.sort((a, b) => a.confirmedAt.getTime() - b.confirmedAt.getTime());
  for (const { id } of toIssue) {
    const row = await prisma.payment.findUniqueOrThrow({
      where: { id },
      include: PAYMENT_AGGREGATE_INCLUDE,
    });
    const bank = row.destinationAccountId
      ? (bankAccounts.get(row.destinationAccountId) ?? null)
      : null;
    const draft = factory.build(toDomainPayment(row), bank);
    if (!draft) continue;
    const sequence = (sequenceByYear.get(draft.year) ?? 0) + 1;
    sequenceByYear.set(draft.year, sequence);
    const number = Receipt.formatNumber(draft.year, sequence);
    await prisma.receipt.create({
      data: {
        paymentId: id,
        number,
        year: draft.year,
        sequence,
        issuedAt: draft.issuedAt,
        verificationCode: draft.verificationCode,
        snapshot: { ...draft.snapshot, number },
        ...(row.status === 'VOIDED'
          ? {
              status: 'VOIDED' as const,
              statusChangedAt: row.voidedAt,
              statusReason: row.voidReason,
            }
          : {}),
        ...(row.status === 'REFUNDED'
          ? {
              status: 'REFUNDED' as const,
              statusChangedAt: row.refundDate,
              statusReason: row.refundRequestReason,
            }
          : {}),
        ...(row.donationAt
          ? {
              statusChangedAt: row.donationAt,
              statusReason: DONATION_RECEIPT_NOTE,
            }
          : {}),
      },
    });
  }
  for (const [year, lastNumber] of sequenceByYear) {
    await prisma.receiptSequence.create({ data: { year, lastNumber } });
  }

  // Ingressos (UC-14 passo 8): um por unidade das compras confirmadas, pela
  // ordem de confirmação e numerados por ano — como na migração.
  const issuedTickets = await prisma.$executeRawUnsafe(ISSUE_TICKETS_SQL);
  await prisma.$executeRawUnsafe(
    `INSERT INTO ticket_sequences (year, last_number) SELECT year, MAX(sequence) FROM tickets GROUP BY year`,
  );

  // UC-19 — contas da administração (fictícias) e termos v1.
  await prisma.adminUser.createMany({
    data: [
      {
        fullName: ADMIN_NAME,
        email: 'super.admin@ladha.example',
        role: 'SUPER_ADMIN',
        invitedAt: pastLuandaAt(60, 9, 0),
        activatedAt: pastLuandaAt(60, 10, 0),
        lastLoginAt: pastLuandaAt(0, 8, 30),
        twoFactorEnabled: true,
      },
      {
        fullName: TREASURER_NAME,
        email: 'tesouraria@ladha.example',
        role: 'ADMIN',
        invitedAt: pastLuandaAt(45, 9, 0),
        activatedAt: pastLuandaAt(44, 11, 0),
        lastLoginAt: pastLuandaAt(1, 17, 5),
        twoFactorEnabled: true,
      },
      {
        fullName: 'Secretariado LADHA',
        email: 'secretariado@ladha.example',
        role: 'ADMIN',
        invitedAt: pastLuandaAt(1, 15, 0),
        invitationTokenHash: 'f'.repeat(64),
        invitationExpiresAt: new Date(NOW.getTime() + 48 * 60 * 60 * 1000),
      },
    ],
  });
  await prisma.termsVersion.create({
    data: {
      version: 1,
      title: 'Termos de utilização e Política de Privacidade',
      content: TERMS_V1,
      publishedAt: pastLuandaAt(60, 9, 0),
      publishedByName: ADMIN_NAME,
    },
  });

  console.log(
    `Seed concluído: ${members.length} associados, ${ACTIVITIES.length} actividades, ${created} pagamentos, ${toIssue.length} recibos, ${issuedTickets} ingressos.`,
  );
}

const CANCEL_REASON =
  'Actividade cancelada: O espaço deixou de estar disponível na data prevista. Pedimos desculpa pelo incómodo.';

/** Campos do UC-16 (actividade cancelada): a reembolsar, reembolsado, donativo. */
function refundFields(
  seed: PaymentSeed,
  confirmedAt: Date | null,
): Partial<Prisma.PaymentUncheckedCreateInput> {
  if (!seed.refund || !confirmedAt) return {};
  const requestedAt = pastLuandaAt(2, 10, 0);
  const requested = {
    refundRequestedAt: requestedAt,
    refundRequestReason: CANCEL_REASON,
  };
  switch (seed.refund) {
    case 'REQUESTED':
      return requested;
    case 'REFUNDED':
      return {
        ...requested,
        refundedAt: pastLuandaAt(1, 11, 30),
        refundedByName: TREASURER_NAME,
        refundMethod: 'BANK_TRANSFER',
        refundDate: luandaCalendarDay(pastLuandaAt(1, 11, 30)),
        refundReference: 'TRF-REEMB-0001',
      };
    case 'DONATION':
      return {
        ...requested,
        donationAt: pastLuandaAt(1, 15, 0),
        donationByName: TREASURER_NAME,
        donationNote:
          'O comprador aceitou por telefone (21/11) converter o valor em donativo para a LADHA.',
      };
  }
}

const ISSUE_TICKETS_SQL = `
WITH units AS (
  SELECT p.id AS payment_id, pl.id AS line_id, pl.ticket_type_id, tt.activity_id,
         COALESCE(pl.ticket_type_name, tt.name) AS type_name,
         ROUND(pl.amount / pl.quantity, 2) AS price,
         p.payer_name, p.confirmed_at, p.status, p.donation_at, g.n,
         EXTRACT(YEAR FROM p.confirmed_at AT TIME ZONE 'Africa/Luanda')::int AS y
  FROM payments p
  JOIN payment_lines pl ON pl.payment_id = p.id AND pl.type = 'TICKET'
  JOIN ticket_types tt ON tt.id = pl.ticket_type_id
  CROSS JOIN LATERAL generate_series(1, pl.quantity) AS g(n)
  WHERE p.confirmed_at IS NOT NULL
), numbered AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY y ORDER BY confirmed_at, payment_id, line_id, n) AS seq FROM units
)
INSERT INTO tickets (id, number, year, sequence, payment_id, payment_line_id, ticket_type_id, activity_id,
                     ticket_type_name, price, holder_name, issued_at, status, status_changed_at)
SELECT gen_random_uuid(), 'ING ' || y || '/' || LPAD(seq::text, 6, '0'), y, seq, payment_id, line_id,
       ticket_type_id, activity_id, type_name, price, payer_name, confirmed_at,
       (CASE WHEN status = 'VOIDED' OR donation_at IS NOT NULL THEN 'VOIDED'
             WHEN status = 'REFUNDED' THEN 'REFUNDED' ELSE 'ISSUED' END)::"TicketStatus",
       CASE WHEN status IN ('VOIDED', 'REFUNDED') OR donation_at IS NOT NULL THEN NOW() END
FROM numbered`;

/** IBAN angolano de demonstração (AO06 + 21 dígitos) com o dígito de controlo certo. */
function demoIban(base19: string): string {
  for (let check = 0; check < 100; check += 1) {
    const iban = `AO06${base19}${String(check).padStart(2, '0')}`;
    if (isValidAngolanIban(iban)) return iban;
  }
  throw new Error('IBAN de demonstração impossível');
}

const TERMS_V1 = `A LADHA trata os dados pessoais dos associados para gerir a associação: ficha de associado, quotas, pagamentos, recibos e actividades.

Os dados de saúde (ligação à causa) são dados sensíveis (Lei n.º 22/11 — Protecção de Dados Pessoais): só os Administradores e o próprio associado os vêem, e só com o consentimento do titular.

O associado pode consultar e corrigir os seus dados no portal, ou pedir à LADHA a sua actualização. Os registos financeiros (pagamentos e recibos) são conservados mesmo depois da saída da associação.

Texto de demonstração — a versão oficial deve ser revista pela direcção da LADHA.`;

function periodicityOf(months: number): PaymentPeriodicity {
  switch (months) {
    case 1:
      return 'MONTHLY';
    case 3:
      return 'QUARTERLY';
    case 6:
      return 'SEMIANNUAL';
    case 12:
      return 'ANNUAL';
    default:
      return 'CUSTOM';
  }
}

/** Data de calendário (meia-noite UTC) do dia em Luanda. */
function luandaCalendarDay(instant: Date): Date {
  const luanda = new Date(instant.getTime() + 60 * 60 * 1000);
  return new Date(
    Date.UTC(
      luanda.getUTCFullYear(),
      luanda.getUTCMonth(),
      luanda.getUTCDate(),
    ),
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
