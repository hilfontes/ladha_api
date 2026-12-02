import { PageRequest, PageResult } from '../pagination';
import { RequestMeta } from '../request-meta';

export type AuditResult = 'SUCCESS' | 'FAILED';

export interface AuditEntryInput {
  /** Ex.: MEMBER_CREATED, MEMBER_UPDATED, MEMBER_STATUS_CHANGED. */
  action: string;
  entityType: string;
  entityId?: string | null;
  meta: RequestMeta;
  result?: AuditResult;
  details?: Record<string, unknown>;
}

export interface AuditEntry {
  id: string;
  occurredAt: Date;
  action: string;
  result: AuditResult;
  entityType: string;
  entityId: string | null;
  actorName: string;
  ipAddress: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
}

/** Trilha de auditoria imutável (UC-A05): só se acrescenta, nunca se altera. */
export interface IAuditTrail {
  record(entry: AuditEntryInput): Promise<void>;
  /** Mais recente primeiro. */
  findByEntity(
    entityType: string,
    entityId: string,
    page: PageRequest,
  ): Promise<PageResult<AuditEntry>>;
}

export const AUDIT_TRAIL = Symbol('IAuditTrail');
