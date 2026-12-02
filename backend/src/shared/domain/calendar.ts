/**
 * Datas de calendário (sem hora) no fuso de Luanda (UTC+1, sem horário de
 * verão). Uma "data de calendário" é representada por um Date à meia-noite UTC
 * — o mesmo formato das colunas DATE do PostgreSQL.
 */
const LUANDA_OFFSET_MS = 60 * 60 * 1000;

/** Data de hoje em Luanda (meia-noite UTC desse dia). */
export function luandaToday(now: Date): Date {
  const luanda = new Date(now.getTime() + LUANDA_OFFSET_MS);
  return new Date(
    Date.UTC(
      luanda.getUTCFullYear(),
      luanda.getUTCMonth(),
      luanda.getUTCDate(),
    ),
  );
}

/** Data de calendário em Luanda correspondente a um instante. */
export function toLuandaCalendarDate(instant: Date): Date {
  return luandaToday(instant);
}

/** "AAAA-MM-DD" → data de calendário; null se o texto não for uma data real. */
export function parseCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  const isReal =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  return isReal ? date : null;
}

/** Data de calendário → "AAAA-MM-DD". */
export function formatCalendarDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Idade completa (anos) numa data de calendário. */
export function ageOn(birthDate: Date, today: Date): number {
  let age = today.getUTCFullYear() - birthDate.getUTCFullYear();
  const beforeBirthday =
    today.getUTCMonth() < birthDate.getUTCMonth() ||
    (today.getUTCMonth() === birthDate.getUTCMonth() &&
      today.getUTCDate() < birthDate.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/** Instante (UTC) em que começa, em Luanda, o dia de calendário indicado. */
export function luandaDayStart(calendarDate: Date): Date {
  return new Date(calendarDate.getTime() - LUANDA_OFFSET_MS);
}
