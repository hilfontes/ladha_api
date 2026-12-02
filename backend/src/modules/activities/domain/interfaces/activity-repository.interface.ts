import { Money } from '@/shared/domain/value-objects/money.vo';
import { Activity } from '../entities/activity.entity';

/** Números de vendas de uma actividade (lista ECR-17 e detalhe ECR-19). */
export interface ActivitySalesStats {
  /** Valor dos pagamentos confirmados (inclui os convertidos em donativo). */
  confirmedRevenue: Money;
  /** Compras que ocupam lugar (pendentes + confirmadas), para avisar os compradores. */
  buyers: number;
}

export interface IActivityRepository {
  /** Todas as actividades, ordenadas por data de início ascendente (rascunhos sem data no fim). */
  findAll(): Promise<Activity[]>;
  findById(id: string): Promise<Activity | null>;
  salesStats(ids: string[]): Promise<Map<string, ActivitySalesStats>>;
  create(activity: Activity): Promise<void>;
  /**
   * Grava as alterações (dados, tipos de ingresso, estado). Bloqueia a
   * actividade e confirma que os lugares ocupados ainda são os que a entidade
   * viu — senão ActivityConcurrentChangeError (as regras de edição dependem
   * das vendas).
   */
  save(activity: Activity): Promise<void>;
  /** Só rascunhos sem vendas (a BD recusa apagar tipos com vendas). */
  delete(id: string): Promise<void>;
}

export const ACTIVITY_REPOSITORY = Symbol('IActivityRepository');
