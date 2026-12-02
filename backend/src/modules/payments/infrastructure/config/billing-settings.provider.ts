import { Provider } from '@nestjs/common';
import {
  type ISettingsStore,
  SETTINGS_STORE,
} from '@/shared/application/ports/settings-store.port';
import { MethodCode, PeriodicityCode } from '@/shared/domain/settings';
import {
  PaymentMethod,
  PaymentPeriodicity,
} from '../../domain/enums/payment.enums';
import {
  BILLING_SETTINGS,
  BillingSettings,
  FixedPeriodicity,
} from '../../domain/value-objects/billing-settings';

const METHOD: Record<MethodCode, PaymentMethod> = {
  BANK_TRANSFER: PaymentMethod.BANK_TRANSFER,
  BANK_DEPOSIT: PaymentMethod.BANK_DEPOSIT,
  MULTICAIXA_EXPRESS: PaymentMethod.MULTICAIXA_EXPRESS,
  POS: PaymentMethod.POS,
  CASH: PaymentMethod.CASH,
};

const PERIODICITY: Record<PeriodicityCode, FixedPeriodicity> = {
  MONTHLY: PaymentPeriodicity.MONTHLY,
  QUARTERLY: PaymentPeriodicity.QUARTERLY,
  SEMIANNUAL: PaymentPeriodicity.SEMIANNUAL,
  ANNUAL: PaymentPeriodicity.ANNUAL,
};

/** UC-09: a data do pagamento submetido pelo associado não pode ter mais de 90 dias. */
const MEMBER_SUBMISSION_MAX_AGE_DAYS = 90;

/**
 * Parâmetros de cobrança em vigor (UC-06 / UC-19), lidos do SettingsStore em
 * cada acesso: uma alteração no ecrã de configurações aplica-se logo.
 */
export const billingSettingsProvider: Provider = {
  provide: BILLING_SETTINGS,
  inject: [SETTINGS_STORE],
  useFactory: (store: ISettingsStore): BillingSettings => ({
    get maxAdvanceMonths() {
      return store.billing().maxAdvanceMonths;
    },
    get periodicities() {
      return store.billing().periodicities.map((p) => ({
        periodicity: PERIODICITY[p.periodicity],
        months: p.months,
        active: p.active,
        discountPercent: p.discountPercent,
      }));
    },
    get customMaxMonths() {
      return store.billing().customMaxMonths;
    },
    get activeMethods() {
      return store.billing().activeMethods.map((m) => METHOD[m]);
    },
    get multicaixaExpressNumber() {
      return store.billing().multicaixaExpressNumber;
    },
    get paymentInstructions() {
      return store.billing().paymentInstructions;
    },
    get segregationOfDuties() {
      return store.system().segregationOfDuties;
    },
    memberSubmissionMaxAgeDays: MEMBER_SUBMISSION_MAX_AGE_DAYS,
    get maxProofBytes() {
      return store.system().maxProofMb * 1024 * 1024;
    },
  }),
};
