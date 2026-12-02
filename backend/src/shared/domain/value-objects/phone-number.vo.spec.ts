import { InvalidDomainValueError } from '../errors/domain.error';
import { PhoneNumber } from './phone-number.vo';

describe('PhoneNumber', () => {
  it.each([
    ['923 000 101', '+244923000101'],
    ['923-000-101', '+244923000101'],
    ['+244 923 000 101', '+244923000101'],
    ['00244923000101', '+244923000101'],
    ['222 391 545', '+244222391545'], // fixo (sede)
    ['+351 912 345 678', '+351912345678'],
  ])('%s → %s', (raw, expected) => {
    expect(PhoneNumber.create(raw).value).toBe(expected);
  });

  it.each(['12345', '+244 12345', '823000101', 'abc'])('rejeita %s', (raw) => {
    expect(() => PhoneNumber.create(raw)).toThrow(InvalidDomainValueError);
  });
});
