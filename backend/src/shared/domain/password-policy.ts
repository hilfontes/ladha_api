/**
 * Requisitos da password (UC-A02, aplicados no UC-04): 8 ou mais caracteres,
 * uma maiúscula, um número e um caractere especial.
 * Devolve as mensagens das regras que falham (vazio = válida).
 */
export function passwordPolicyErrors(password: string): string[] {
  const errors: string[] = [];
  if (password.length < 8) errors.push('Deve ter pelo menos 8 caracteres.');
  if (password.length > 128)
    errors.push('Não pode ter mais de 128 caracteres.');
  if (!/[A-ZÀ-Ý]/.test(password))
    errors.push('Deve ter pelo menos uma letra maiúscula.');
  if (!/\d/.test(password)) errors.push('Deve ter pelo menos um número.');
  if (!/[^\p{L}\p{N}\s]/u.test(password)) {
    errors.push('Deve ter pelo menos um caractere especial (ex.: ! @ # $ %).');
  }
  return errors;
}
