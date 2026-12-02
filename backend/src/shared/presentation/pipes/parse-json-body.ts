import { BadRequestException, Type, ValidationPipe } from '@nestjs/common';

const validation = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

/**
 * Pedidos multipart (dados + ficheiro): os dados vêm em JSON num campo de
 * texto. Valida-os com as mesmas regras do ValidationPipe global.
 */
export async function parseJsonBody<T>(
  raw: unknown,
  metatype: Type<T>,
): Promise<T> {
  if (typeof raw !== 'string') {
    throw new BadRequestException('O campo "data" (JSON) é obrigatório.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadRequestException('O campo "data" não é JSON válido.');
  }
  return (await validation.transform(parsed, {
    type: 'body',
    metatype,
  })) as T;
}
