import { Money } from '@/shared/domain/value-objects/money.vo';
import { amountInWords, integerInWords } from './amount-in-words';

describe('amountInWords (UC-12 critério 4)', () => {
  it.each([
    [0.5, 'Cinquenta cêntimos'],
    [1_000, 'Mil kwanzas'],
    [1_000_000, 'Um milhão de kwanzas'],
    [
      21_345.75,
      'Vinte e um mil trezentos e quarenta e cinco kwanzas e setenta e cinco cêntimos',
    ],
    [15_000, 'Quinze mil kwanzas'],
    [1, 'Um kwanza'],
    [0.01, 'Um cêntimo'],
    [2_000_000, 'Dois milhões de kwanzas'],
    [1_100, 'Mil e cem kwanzas'],
    [2_005, 'Dois mil e cinco kwanzas'],
    [101, 'Cento e um kwanzas'],
    [0, 'Zero kwanzas'],
  ])('%d Kz → "%s"', (kwanza, words) => {
    expect(amountInWords(Money.fromKwanza(kwanza))).toBe(words);
  });

  it('centenas, dezenas e números especiais', () => {
    expect(integerInWords(100)).toBe('cem');
    expect(integerInWords(116)).toBe('cento e dezasseis');
    expect(integerInWords(999)).toBe('novecentos e noventa e nove');
    expect(integerInWords(1_250_000)).toBe(
      'um milhão duzentos e cinquenta mil',
    );
  });
});

describe('Money.format (RN-06)', () => {
  it('separa milhares com espaço e usa vírgula decimal', () => {
    expect(Money.fromKwanza(5_000).format()).toBe('5 000,00 Kz');
    expect(Money.fromKwanza(1_234_567.5).format()).toBe('1 234 567,50 Kz');
    expect(Money.fromKwanza(0.5).format()).toBe('0,50 Kz');
  });
});
