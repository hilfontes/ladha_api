/** Quem fez o pedido e de onde — para a auditoria (UC-A05). */
export interface RequestMeta {
  actorId: string | null;
  actorName: string;
  ipAddress: string | null;
  userAgent: string | null;
}
