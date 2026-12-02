import { InvalidDomainValueError } from '../errors/domain.error';

const ANGOLA_PREFIX = '+244';

/**
 * Número de telefone guardado em E.164 (ex.: +244923000101).
 *
 * Aceita números angolanos com 9 dígitos — móveis (9XX XXX XXX) e fixos
 * (2XX XXX XXX) —, com ou sem +244/00244, e números internacionais com `+`.
 */
export class PhoneNumber {
  private constructor(public readonly value: string) {}

  static create(raw: string): PhoneNumber {
    const compact = raw.replace(/[\s.\-()]/g, '');

    const angolan = /^(?:\+244|00244)?([29]\d{8})$/.exec(compact);
    if (angolan) return new PhoneNumber(`${ANGOLA_PREFIX}${angolan[1]}`);

    if (compact.startsWith(ANGOLA_PREFIX) || compact.startsWith('00244')) {
      throw new InvalidDomainValueError(
        'Número angolano inválido: indique 9 dígitos (ex.: 923 000 000).',
      );
    }

    const international = /^(?:\+|00)([1-9]\d{6,14})$/.exec(compact);
    if (international) return new PhoneNumber(`+${international[1]}`);

    throw new InvalidDomainValueError(
      'Telefone inválido: use 9 dígitos (ex.: 923 000 000) ou o formato internacional com +.',
    );
  }

  /** Reconstrói a partir da BD (já normalizado). */
  static restore(value: string): PhoneNumber {
    return new PhoneNumber(value);
  }

  equals(other: PhoneNumber | null): boolean {
    return other !== null && other.value === this.value;
  }

  /** Só dígitos — para pesquisa. */
  digits(): string {
    return this.value.replace(/\D/g, '');
  }
}
