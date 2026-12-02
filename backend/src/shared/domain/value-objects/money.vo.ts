import { InvalidDomainValueError } from '../errors/domain.error';

/**
 * Valor monetário em Kwanza (AOA), guardado em cêntimos inteiros para evitar
 * erros de vírgula flutuante (RN-06).
 */
export class Money {
  private constructor(public readonly minorUnits: number) {}

  static fromMinor(minorUnits: number): Money {
    if (!Number.isInteger(minorUnits)) {
      throw new InvalidDomainValueError(
        'Money must be an integer number of cents',
      );
    }
    return new Money(minorUnits);
  }

  static fromKwanza(kwanza: number): Money {
    return Money.fromMinor(Math.round(kwanza * 100));
  }

  static zero(): Money {
    return new Money(0);
  }

  static sum(values: readonly Money[]): Money {
    return values.reduce((acc, value) => acc.add(value), Money.zero());
  }

  add(other: Money): Money {
    return new Money(this.minorUnits + other.minorUnits);
  }

  subtract(other: Money): Money {
    return new Money(this.minorUnits - other.minorUnits);
  }

  /** Valor × quantidade (ex.: preço unitário de um ingresso × nº de ingressos). */
  times(quantity: number): Money {
    if (!Number.isInteger(quantity)) {
      throw new InvalidDomainValueError('Quantity must be an integer');
    }
    return new Money(this.minorUnits * quantity);
  }

  isNegative(): boolean {
    return this.minorUnits < 0;
  }

  /** Percentagem do valor, arredondada ao cêntimo (meio cêntimo para cima). */
  percent(percentage: number): Money {
    return new Money(Math.round((this.minorUnits * percentage) / 100));
  }

  equals(other: Money): boolean {
    return this.minorUnits === other.minorUnits;
  }

  isPositive(): boolean {
    return this.minorUnits > 0;
  }

  isZero(): boolean {
    return this.minorUnits === 0;
  }

  toKwanza(): number {
    return this.minorUnits / 100;
  }

  /** RN-06: "5 000,00 Kz". */
  format(): string {
    const negative = this.minorUnits < 0;
    const abs = Math.abs(this.minorUnits);
    const units = Math.floor(abs / 100)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const cents = String(abs % 100).padStart(2, '0');
    return `${negative ? '-' : ''}${units},${cents} Kz`;
  }
}
