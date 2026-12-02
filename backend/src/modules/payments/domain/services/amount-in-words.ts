import { Money } from '@/shared/domain/value-objects/money.vo';

const UNITS = [
  'zero',
  'um',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
  'onze',
  'doze',
  'treze',
  'catorze',
  'quinze',
  'dezasseis',
  'dezassete',
  'dezoito',
  'dezanove',
];
const TENS = [
  '',
  '',
  'vinte',
  'trinta',
  'quarenta',
  'cinquenta',
  'sessenta',
  'setenta',
  'oitenta',
  'noventa',
];
const HUNDREDS = [
  '',
  'cento',
  'duzentos',
  'trezentos',
  'quatrocentos',
  'quinhentos',
  'seiscentos',
  'setecentos',
  'oitocentos',
  'novecentos',
];

/** 1–999 por extenso. */
function belowThousand(n: number): string {
  if (n === 100) return 'cem';
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds > 0) parts.push(HUNDREDS[hundreds]);
  if (rest > 0) {
    if (rest < 20) parts.push(UNITS[rest]);
    else {
      const tens = TENS[Math.floor(rest / 10)];
      const units = rest % 10;
      parts.push(units > 0 ? `${tens} e ${UNITS[units]}` : tens);
    }
  }
  return parts.join(' e ');
}

/** Escala (mil, milhão, mil milhões) — escala longa usada em Angola e Portugal. */
const SCALES: Array<{ singular: string; plural: string }> = [
  { singular: '', plural: '' },
  { singular: 'mil', plural: 'mil' },
  { singular: 'milhão', plural: 'milhões' },
  { singular: 'mil milhões', plural: 'mil milhões' },
];

/** Inteiro ≥ 0 por extenso ("vinte e um mil trezentos e quarenta e cinco"). */
export function integerInWords(value: number): string {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`Invalid amount: ${value}`);
  }
  if (value === 0) return UNITS[0];

  const groups: number[] = [];
  for (let n = value; n > 0; n = Math.floor(n / 1000)) groups.push(n % 1000);
  if (groups.length > SCALES.length) throw new RangeError('Amount too large');

  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    const group = groups[i];
    if (group === 0) continue;
    const scale = SCALES[i];
    let text: string;
    if (i === 1 && group === 1) text = 'mil';
    else if (i === 0) text = belowThousand(group);
    else
      text = `${belowThousand(group)} ${group === 1 ? scale.singular : scale.plural}`;
    words.push(text);
  }

  // "e" antes do último grupo quando este é < 100 ou uma centena exacta
  // ("mil e cem", "dois mil e cinco"); senão junta-se com espaço.
  const lowest = groups.findIndex((g) => g > 0);
  if (words.length > 1) {
    const last = groups[lowest];
    const joiner = last < 100 || last % 100 === 0 ? ' e ' : ' ';
    return `${words.slice(0, -1).join(' ')}${joiner}${words[words.length - 1]}`;
  }
  return words[0];
}

/** "de" antes da moeda quando o valor acaba em milhões exactos ("um milhão de kwanzas"). */
function needsDe(value: number): boolean {
  return value >= 1_000_000 && value % 1_000_000 === 0;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Valor por extenso para o recibo (RN-06):
 * 15 000,00 → "Quinze mil kwanzas"; 0,50 → "Cinquenta cêntimos";
 * 21 345,75 → "Vinte e um mil trezentos e quarenta e cinco kwanzas e setenta e cinco cêntimos".
 */
export function amountInWords(amount: Money): string {
  const minor = Math.abs(amount.minorUnits);
  const kwanzas = Math.floor(minor / 100);
  const cents = minor % 100;

  const parts: string[] = [];
  if (kwanzas > 0) {
    const unit = kwanzas === 1 ? 'kwanza' : 'kwanzas';
    parts.push(
      `${integerInWords(kwanzas)}${needsDe(kwanzas) ? ' de' : ''} ${unit}`,
    );
  }
  if (cents > 0) {
    parts.push(
      `${integerInWords(cents)} ${cents === 1 ? 'cêntimo' : 'cêntimos'}`,
    );
  }
  if (parts.length === 0) return 'Zero kwanzas';
  return capitalize(parts.join(' e '));
}
