import { DomainError } from '@/shared/domain/errors/domain.error';
import { MemberStatus } from '../enums/member-status.enum';

export class MemberNotFoundError extends DomainError {
  constructor(id: string) {
    super(`Associado ${id} não encontrado.`, 'MEMBER_NOT_FOUND', 404);
  }
}

/** UC-01 A3 — o email identifica a conta do portal; tem de ser único. */
export class MemberEmailInUseError extends DomainError {
  constructor() {
    super(
      'Já existe um utilizador com este email.',
      'MEMBER_EMAIL_IN_USE',
      409,
      {
        errors: { email: ['Já existe um utilizador com este email.'] },
      },
    );
  }
}

export class MemberIdDocumentInUseError extends DomainError {
  constructor() {
    super(
      'Já existe um associado com este nº de BI/Passaporte.',
      'MEMBER_ID_DOCUMENT_IN_USE',
      409,
      {
        errors: {
          idDocumentNumber: ['Já existe um associado com este documento.'],
        },
      },
    );
  }
}

/** UC-01 A1 — o nº da ficha em papel já está atribuído. */
export class MemberNumberInUseError extends DomainError {
  constructor(memberNumber: number) {
    super(
      `O nº de associado ${memberNumber} já está atribuído.`,
      'MEMBER_NUMBER_IN_USE',
      409,
      { errors: { memberNumber: [`O nº ${memberNumber} já está atribuído.`] } },
    );
  }
}

export interface PossibleDuplicate {
  id: string;
  memberNumber: number;
  fullName: string;
  birthDate: string;
  status: MemberStatus;
}

/** UC-01 A2 — mesmo nome e data de nascimento; o Administrador pode continuar. */
export class PossibleDuplicateMemberError extends DomainError {
  constructor(duplicates: PossibleDuplicate[]) {
    super(
      'Existe(m) associado(s) com o mesmo nome e data de nascimento.',
      'POSSIBLE_DUPLICATE_MEMBER',
      409,
      { duplicates },
    );
  }
}

export class InvalidMunicipalityError extends DomainError {
  constructor() {
    super(
      'O município não pertence à província escolhida.',
      'INVALID_MUNICIPALITY',
      422,
      {
        errors: {
          municipalityId: ['O município não pertence à província escolhida.'],
        },
      },
    );
  }
}

export class InvalidStatusTransitionError extends DomainError {
  constructor(from: MemberStatus, to: MemberStatus) {
    super(
      `Não é possível passar de ${from} para ${to}.`,
      'INVALID_STATUS_TRANSITION',
      422,
      { errors: { status: ['Transição de estado não permitida.'] } },
    );
  }
}

/** UC-03 A1 */
export class MemberHasPendingPaymentsError extends DomainError {
  constructor(count: number) {
    super(
      `Existem ${count} pagamento(s) por confirmar. Confirme ou rejeite antes de inactivar.`,
      'MEMBER_HAS_PENDING_PAYMENTS',
      409,
      { pendingPayments: count },
    );
  }
}

/** UC-03 — a data de admissão fica bloqueada depois do primeiro pagamento confirmado. */
export class AdmissionDateLockedError extends DomainError {
  constructor() {
    super(
      'A data de admissão não pode ser alterada: já existem pagamentos confirmados.',
      'ADMISSION_DATE_LOCKED',
      409,
      {
        errors: {
          admissionDate: ['Bloqueada: já existem pagamentos confirmados.'],
        },
      },
    );
  }
}

/** UC-03 A4 */
export class MemberCannotBeDeletedError extends DomainError {
  constructor(reason: string) {
    super(reason, 'MEMBER_CANNOT_BE_DELETED', 409);
  }
}

export type MemberFileKind = 'photo' | 'signed-form';

export class InvalidMemberFileError extends DomainError {
  constructor(message: string) {
    super(message, 'INVALID_MEMBER_FILE', 422, { errors: { file: [message] } });
  }
}

export class MemberFileNotFoundError extends DomainError {
  constructor(kind: MemberFileKind) {
    super(
      kind === 'photo'
        ? 'O associado não tem fotografia.'
        : 'O associado não tem ficha assinada.',
      'MEMBER_FILE_NOT_FOUND',
      404,
    );
  }
}
