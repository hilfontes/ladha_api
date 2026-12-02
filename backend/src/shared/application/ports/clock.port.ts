/**
 * Fonte de "agora". Os use cases nunca chamam `new Date()` directamente,
 * para que as regras de vencimento e de estado sejam testáveis.
 */
export interface IClock {
  now(): Date;
}

export const CLOCK = Symbol('IClock');
