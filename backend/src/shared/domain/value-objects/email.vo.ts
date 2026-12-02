import { InvalidDomainValueError } from '../errors/domain.error';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Email normalizado (minúsculas, sem espaços). */
export class Email {
  private constructor(public readonly value: string) {}

  static create(raw: string): Email {
    const value = raw.trim().toLowerCase();
    if (value.length > 254 || !EMAIL_PATTERN.test(value)) {
      throw new InvalidDomainValueError('Email inválido.');
    }
    return new Email(value);
  }

  static restore(value: string): Email {
    return new Email(value);
  }

  equals(other: Email | null): boolean {
    return other !== null && other.value === this.value;
  }
}
