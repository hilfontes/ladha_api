import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { memberFixture, profileInput } from '../../testing/member.fixture';
import {
  ClinicalSeverity,
  GuardianRelationship,
  InactivationCause,
  MemberCondition,
  MemberOccupation,
  MemberStatus,
} from '../enums/member-status.enum';
import {
  AdmissionDateLockedError,
  InvalidStatusTransitionError,
  MemberCannotBeDeletedError,
} from '../errors/member.errors';
import { DuesPolicy } from '../value-objects/dues-policy.vo';
import { Member, RegisterMemberInput } from './member.entity';

const NOW = new Date('2026-11-20T10:00:00Z');
const policy = DuesPolicy.create(10);

function register(overrides: Partial<RegisterMemberInput> = {}): Member {
  return Member.register(
    {
      id: 'new-id',
      profile: profileInput(),
      admissionDate: '2026-11-20',
      ...overrides,
    },
    NOW,
  );
}

/** Erros por campo de uma DomainValidationError. */
function fieldErrors(fn: () => unknown): Record<string, string[]> {
  try {
    fn();
  } catch (error) {
    if (error instanceof DomainValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('Esperava DomainValidationError');
}

function months(year: number, month: number, count: number): YearMonth[] {
  return Array.from({ length: count }, (_, i) =>
    YearMonth.of(year, month).addMonths(i),
  );
}

describe('Member.register (UC-01)', () => {
  it('cria um associado activo, com o nº por atribuir', () => {
    const member = register();
    expect(member.status).toBe(MemberStatus.ACTIVE);
    expect(member.hasMemberNumber()).toBe(false);
    member.assignMemberNumber(150);
    expect(member.memberNumber).toBe(150);
    expect(() => member.assignMemberNumber(151)).toThrow();
  });

  it('normaliza telefone (E.164), email e espaços do nome', () => {
    const member = register({
      profile: profileInput({
        fullName: '  Ana   Paula  ',
        phone: '923 000 101',
        email: ' ANA@Exemplo.AO ',
      }),
    });
    expect(member.fullName).toBe('Ana Paula');
    expect(member.profile.phone.value).toBe('+244923000101');
    expect(member.profile.email?.value).toBe('ana@exemplo.ao');
  });

  it('acumula os erros de todos os campos inválidos', () => {
    const errors = fieldErrors(() =>
      register({
        profile: profileInput({
          fullName: 'A1',
          birthDate: '2030-01-01',
          phone: '12',
          address: ' ',
          email: 'não-é-email',
        }),
      }),
    );
    expect(Object.keys(errors).sort()).toEqual(
      ['address', 'birthDate', 'email', 'fullName', 'phone'].sort(),
    );
  });

  it('exige especificar a situação profissional "Outro"', () => {
    const errors = fieldErrors(() =>
      register({
        profile: profileInput({ occupation: MemberOccupation.OTHER }),
      }),
    );
    expect(errors.occupationOther).toBeDefined();
  });

  it('exige os dados do familiar quando a ligação está marcada', () => {
    const errors = fieldErrors(() =>
      register({
        profile: profileInput({
          familyHemophilia: true,
          familyHemophiliaDetails: '',
        }),
      }),
    );
    expect(errors.familyHemophiliaDetails).toBeDefined();
  });

  it('Hemofilia A e B são mutuamente exclusivas', () => {
    const errors = fieldErrors(() =>
      register({
        profile: profileInput({
          conditions: [
            MemberCondition.HEMOPHILIA_A,
            MemberCondition.HEMOPHILIA_B,
          ],
          healthDataConsent: true,
        }),
      }),
    );
    expect(errors.conditions).toBeDefined();
  });

  it('exige consentimento quando há patologia (Q-15) e regista a data', () => {
    const withoutConsent = fieldErrors(() =>
      register({
        profile: profileInput({ conditions: [MemberCondition.SICKLE_CELL] }),
      }),
    );
    expect(withoutConsent.healthDataConsent).toBeDefined();

    const member = register({
      profile: profileInput({
        conditions: [MemberCondition.SICKLE_CELL],
        healthDataConsent: true,
      }),
    });
    expect(member.profile.healthDataConsentAt).toEqual(NOW);
  });

  it('classificação clínica: guarda-se para hemofílicos (A ou B) e é opcional', () => {
    const severe = register({
      profile: profileInput({
        conditions: [MemberCondition.HEMOPHILIA_A],
        clinicalSeverity: ClinicalSeverity.SEVERE,
        healthDataConsent: true,
      }),
    });
    expect(severe.profile.clinicalSeverity).toBe(ClinicalSeverity.SEVERE);

    const mildB = register({
      profile: profileInput({
        conditions: [MemberCondition.HEMOPHILIA_B],
        clinicalSeverity: ClinicalSeverity.MILD,
        healthDataConsent: true,
      }),
    });
    expect(mildB.profile.clinicalSeverity).toBe(ClinicalSeverity.MILD);

    const notIndicated = register({
      profile: profileInput({
        conditions: [MemberCondition.HEMOPHILIA_A],
        healthDataConsent: true,
      }),
    });
    expect(notIndicated.profile.clinicalSeverity).toBeNull();
  });

  it('classificação clínica: não se guarda para drepanocitose nem Von Willebrand', () => {
    for (const condition of [
      MemberCondition.SICKLE_CELL,
      MemberCondition.VON_WILLEBRAND,
    ]) {
      const member = register({
        profile: profileInput({
          conditions: [condition],
          clinicalSeverity: ClinicalSeverity.SEVERE,
          healthDataConsent: true,
        }),
      });
      expect(member.profile.clinicalSeverity).toBeNull();
    }
  });

  it('classificação clínica: sem doença marcada não se guarda; ao tirar a doença, apaga-se', () => {
    const friend = register({
      profile: profileInput({ clinicalSeverity: ClinicalSeverity.MILD }),
    });
    expect(friend.profile.clinicalSeverity).toBeNull();

    const member = register({
      profile: profileInput({
        conditions: [MemberCondition.HEMOPHILIA_B],
        clinicalSeverity: ClinicalSeverity.MODERATE,
        healthDataConsent: true,
      }),
    });
    const changes = member.updateProfile(
      profileInput({ clinicalSeverity: ClinicalSeverity.MODERATE }),
      NOW,
    );
    expect(member.profile.clinicalSeverity).toBeNull();
    expect(changes.map((c) => c.field)).toContain('clinicalSeverity');
  });

  it('exige encarregado de educação para menores de 18 anos', () => {
    const minor = profileInput({ birthDate: '2012-05-10' });
    expect(
      fieldErrors(() => register({ profile: minor }))['guardian.name'],
    ).toBeDefined();

    const member = register({
      profile: {
        ...minor,
        guardian: {
          name: 'Marta Mendes',
          relationship: GuardianRelationship.MOTHER,
          phone: '923000999',
        },
      },
    });
    expect(member.isMinor(NOW)).toBe(true);
    expect(member.profile.guardian?.phone.value).toBe('+244923000999');
  });

  it('ignora o encarregado indicado para um adulto', () => {
    const member = register({
      profile: profileInput({
        guardian: {
          name: 'Alguém',
          relationship: GuardianRelationship.OTHER,
          phone: '923000999',
        },
      }),
    });
    expect(member.profile.guardian).toBeNull();
  });

  it('rejeita admissão futura e telefone alternativo igual ao principal', () => {
    const errors = fieldErrors(() =>
      register({
        admissionDate: '2026-12-01',
        profile: profileInput({ phoneAlt: '+244 923 000 101' }),
      }),
    );
    expect(errors.admissionDate).toBeDefined();
    expect(errors.phoneAlt).toBeDefined();
  });

  it('migração: valida "quotas regularizadas até" (UC-01 A1)', () => {
    const member = register({
      memberNumber: 42,
      admissionDate: '2024-03-01',
      legacy: { joiningFeePaid: true, duesPaidThrough: '2026-06' },
    });
    expect(member.memberNumber).toBe(42);
    expect(member.duesPaidThrough()?.toString()).toBe('2026-06');

    const errors = fieldErrors(() =>
      register({
        admissionDate: '2024-03-01',
        legacy: { joiningFeePaid: true, duesPaidThrough: '2023-12' },
      }),
    );
    expect(errors['legacy.duesPaidThrough']).toBeDefined();
  });
});

describe('Member.updateProfile (UC-03)', () => {
  it('devolve as alterações campo a campo (antes/depois)', () => {
    const member = register();
    const changes = member.updateProfile(
      profileInput({ address: 'Nova morada, Rua 3', email: 'novo@exemplo.ao' }),
      NOW,
    );
    expect(changes).toEqual([
      {
        field: 'address',
        before: 'Bairro Popular, Rua 12, Casa 4',
        after: 'Nova morada, Rua 3',
      },
      { field: 'email', before: 'ana@exemplo.ao', after: 'novo@exemplo.ao' },
    ]);
  });

  it('sem alterações não devolve nada', () => {
    const member = register();
    expect(member.updateProfile(profileInput(), NOW)).toEqual([]);
  });

  it('mantém a data do consentimento original ao editar', () => {
    const member = register({
      profile: profileInput({
        conditions: [MemberCondition.SICKLE_CELL],
        healthDataConsent: true,
      }),
    });
    const later = new Date('2026-12-01T10:00:00Z');
    member.updateProfile(
      profileInput({
        conditions: [MemberCondition.SICKLE_CELL],
        healthDataConsent: true,
        address: 'Outra',
      }),
      later,
    );
    expect(member.profile.healthDataConsentAt).toEqual(NOW);
  });

  it('data de admissão bloqueada com pagamentos confirmados', () => {
    const member = memberFixture();
    expect(() => member.changeAdmissionDate('2026-01-10', NOW, true)).toThrow(
      AdmissionDateLockedError,
    );
    expect(member.changeAdmissionDate('2026-01-10', NOW, false)).toEqual({
      field: 'admissionDate',
      before: '2026-01-15',
      after: '2026-01-10',
    });
  });
});

describe('Member.changeStatus (UC-03)', () => {
  const command = {
    changeId: 'chg-1',
    effectiveDate: '2026-06-10',
    reason: 'Ausência prolongada do país',
    changedBy: 'Admin',
  };

  it('suspende e regista o histórico', () => {
    const member = memberFixture();
    const change = member.changeStatus(
      { ...command, to: MemberStatus.SUSPENDED },
      NOW,
    );
    expect(member.status).toBe(MemberStatus.SUSPENDED);
    expect(change.from).toBe(MemberStatus.ACTIVE);
    expect(member.statusHistory).toHaveLength(1);
  });

  it('rejeita transições não permitidas', () => {
    const member = memberFixture({ status: MemberStatus.INACTIVE });
    expect(() =>
      member.changeStatus({ ...command, to: MemberStatus.SUSPENDED }, NOW),
    ).toThrow(InvalidStatusTransitionError);
    expect(() =>
      memberFixture().changeStatus(
        { ...command, to: MemberStatus.ACTIVE },
        NOW,
      ),
    ).toThrow(InvalidStatusTransitionError);
  });

  it('exige motivo (≥ 10) e causa para inactivar', () => {
    const errors = fieldErrors(() =>
      memberFixture().changeStatus(
        { ...command, reason: 'curto', to: MemberStatus.INACTIVE },
        NOW,
      ),
    );
    expect(errors.reason).toBeDefined();
    expect(errors.inactivationCause).toBeDefined();
  });

  it('rejeita data de efeito futura ou anterior à admissão', () => {
    expect(
      fieldErrors(() =>
        memberFixture().changeStatus(
          {
            ...command,
            effectiveDate: '2026-12-25',
            to: MemberStatus.SUSPENDED,
          },
          NOW,
        ),
      ).effectiveDate,
    ).toBeDefined();
    expect(
      fieldErrors(() =>
        memberFixture().changeStatus(
          {
            ...command,
            effectiveDate: '2025-12-31',
            to: MemberStatus.SUSPENDED,
          },
          NOW,
        ),
      ).effectiveDate,
    ).toBeDefined();
  });
});

describe('Quotas e períodos de suspensão (UC-03 / UC-07)', () => {
  it('não conta quotas durante a suspensão', () => {
    // Pago até Mar/2026; suspenso a 10/04 (pausa a partir de Mai); reactivado a 05/09 (volta em Set).
    const member = memberFixture({
      legacyDuesPaidThrough: YearMonth.of(2026, 3),
    });
    member.changeStatus(
      {
        changeId: 'a',
        to: MemberStatus.SUSPENDED,
        effectiveDate: '2026-04-10',
        reason: 'Motivo suficiente',
        changedBy: 'x',
      },
      NOW,
    );
    member.changeStatus(
      {
        changeId: 'b',
        to: MemberStatus.ACTIVE,
        effectiveDate: '2026-09-05',
        reason: 'Regressou ao país',
        changedBy: 'x',
      },
      NOW,
    );
    expect(
      member.billingPauses().map((p) => [p.from.toString(), p.to?.toString()]),
    ).toEqual([['2026-05', '2026-08']]);
    // Em atraso: Abr + Set, Out, Nov (20/11 > dia 10) = 4 meses
    expect(member.duesSituation(NOW, policy).overdueMonths).toBe(4);
  });

  it('inactivo: deixa de acumular quotas a partir do mês seguinte', () => {
    const member = memberFixture({
      legacyDuesPaidThrough: YearMonth.of(2026, 6),
    });
    member.changeStatus(
      {
        changeId: 'a',
        to: MemberStatus.INACTIVE,
        effectiveDate: '2026-07-20',
        reason: 'Desistência por escrito',
        inactivationCause: InactivationCause.WITHDRAWAL,
        changedBy: 'x',
      },
      NOW,
    );
    // Só Jul/2026 em dívida (mantém-se como dívida).
    expect(member.duesSituation(NOW, policy).overdueMonths).toBe(1);
  });

  it('não conta o mês corrente antes do dia de vencimento', () => {
    const member = memberFixture({
      legacyDuesPaidThrough: YearMonth.of(2026, 10),
    });
    expect(
      member.duesSituation(new Date('2026-11-10T12:00:00Z'), policy)
        .overdueMonths,
    ).toBe(0);
    expect(
      member.duesSituation(new Date('2026-11-11T12:00:00Z'), policy)
        .overdueMonths,
    ).toBe(1);
  });

  it('combina a migração com os pagamentos confirmados', () => {
    const member = memberFixture({
      legacyDuesPaidThrough: YearMonth.of(2026, 5),
      coverage: {
        joiningFee: null,
        paidMonths: months(2026, 6, 6),
        pendingMonths: [],
      },
    });
    expect(member.duesSituation(NOW, policy).isUpToDate).toBe(true);
    expect(member.duesPaidThrough()?.toString()).toBe('2026-11');
  });

  it('meses pendentes não são dívida nem contam como pagos (UC-07 regra 3)', () => {
    const member = memberFixture({
      legacyDuesPaidThrough: YearMonth.of(2026, 8),
      coverage: {
        joiningFee: 'PENDING',
        paidMonths: [],
        pendingMonths: months(2026, 9, 3),
      },
    });
    const dues = member.duesSituation(NOW, policy);
    expect(dues.overdueMonths).toBe(0);
    expect(dues.pendingMonths).toBe(3);
    expect(dues.joiningFee).toBe('PAID'); // legacy: jóia paga na migração
    expect(dues.paidThrough?.toString()).toBe('2026-08');
  });

  it('um pagamento anulado no meio reabre os meses (UC-11)', () => {
    // Jan–Mar e Jul–Set pagos; Abr–Jun anulados → primeiro mês em aberto: Abr.
    const member = memberFixture({
      admissionDate: new Date('2026-01-15T00:00:00Z'),
      coverage: {
        joiningFee: 'PAID',
        paidMonths: [...months(2026, 1, 3), ...months(2026, 7, 3)],
        pendingMonths: [],
      },
    });
    expect(member.duesPaidThrough()?.toString()).toBe('2026-03');
    expect(
      member.nextOpenMonths(4, YearMonth.of(2027, 11)).map((m) => m.toString()),
    ).toEqual(['2026-04', '2026-05', '2026-06', '2026-10']);
    // Abr, Mai, Jun, Out e Nov vencidos (20/11 > dia 10).
    expect(member.duesSituation(NOW, policy).overdueMonths).toBe(5);
  });

  it('nextOpenMonths salta pendentes e suspensões e respeita a antecipação máxima', () => {
    const member = memberFixture({
      admissionDate: new Date('2026-01-15T00:00:00Z'),
      legacyDuesPaidThrough: YearMonth.of(2026, 2),
      coverage: {
        joiningFee: 'PAID',
        paidMonths: [],
        pendingMonths: months(2026, 3, 2),
      },
    });
    expect(member.nextOpenMonths(3, YearMonth.of(2026, 6)).map(String)).toEqual(
      ['2026-05', '2026-06'],
    );
  });

  it('admitido depois do dia de vencimento não fica logo em atraso (graça de 30 dias)', () => {
    const member = memberFixture({
      admissionDate: new Date('2026-11-20T00:00:00Z'),
      legacyDuesPaidThrough: null,
    });
    expect(member.duesSituation(NOW, policy).overdueMonths).toBe(0);
    // Depois da graça: Nov e Dez vencidos (dia 21 > 10).
    expect(
      member.duesSituation(new Date('2026-12-21T12:00:00Z'), policy)
        .overdueMonths,
    ).toBe(2);
  });

  it('jóia por pagar só é dívida depois de 30 dias', () => {
    const member = memberFixture({
      legacyJoiningFeePaid: false,
      admissionDate: new Date('2026-11-01T00:00:00Z'),
      legacyDuesPaidThrough: YearMonth.of(2026, 11),
    });
    expect(member.duesSituation(NOW, policy).isUpToDate).toBe(true);
    expect(
      member.duesSituation(new Date('2026-12-05T12:00:00Z'), policy)
        .joiningFeeOverdue,
    ).toBe(true);
  });
});

describe('Member.assertCanBeDeleted (UC-03 A4)', () => {
  it('só nas primeiras 24 h e sem pagamentos', () => {
    const member = memberFixture({
      createdAt: new Date('2026-11-20T08:00:00Z'),
    });
    expect(() => member.assertCanBeDeleted(NOW, false)).not.toThrow();
    expect(() => member.assertCanBeDeleted(NOW, true)).toThrow(
      MemberCannotBeDeletedError,
    );
    expect(() =>
      member.assertCanBeDeleted(new Date('2026-11-21T09:00:00Z'), false),
    ).toThrow(MemberCannotBeDeletedError);
  });
});
