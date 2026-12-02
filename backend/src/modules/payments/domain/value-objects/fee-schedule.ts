import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { MemberOccupation } from '@/modules/members/domain/enums/member-status.enum';
import { FeeTableMissingError } from '../errors/payment.errors';

/** Tabela de valores da jóia e das quotas (UC-06), em vigor desde `validFrom`. */
export interface FeeTable {
  validFrom: YearMonth;
  joiningFee: Money;
  /** Quota mensal por situação profissional (Q-03). */
  monthlyDue: Record<MemberOccupation, Money>;
}

/**
 * Histórico das tabelas de valores. Cada mês de quota usa a tabela em vigor
 * nesse mês (UC-07 regra 4); a jóia usa a tabela em vigor no mês do pagamento.
 */
export class FeeSchedule {
  private readonly tables: FeeTable[];

  constructor(tables: readonly FeeTable[]) {
    // Mais recente primeiro.
    this.tables = [...tables].sort((a, b) =>
      a.validFrom.isAfter(b.validFrom) ? -1 : 1,
    );
  }

  tableFor(month: YearMonth): FeeTable {
    const table = this.tables.find((t) => !t.validFrom.isAfter(month));
    if (!table) throw new FeeTableMissingError(month.toString());
    return table;
  }

  joiningFee(month: YearMonth): Money {
    return this.tableFor(month).joiningFee;
  }

  monthlyDue(month: YearMonth, occupation: MemberOccupation): Money {
    return this.tableFor(month).monthlyDue[occupation];
  }
}
