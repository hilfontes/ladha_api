/** Dados de um PDF de ingressos (ECR-20a). */
export interface TicketsDocument {
  activity: {
    title: string;
    startsAt: Date | null;
    endsAt: Date | null;
    location: string;
    city: string;
  };
  buyerName: string;
  receiptNumber: string | null;
  tickets: Array<{ number: string; typeName: string; price: number }>;
}

export interface SalesListRow {
  submittedAt: Date;
  buyerName: string;
  memberNumber: number | null;
  phone: string | null;
  items: string;
  quantity: number;
  total: number;
  stateLabel: string;
  ticketNumbers: string[];
  receiptNumber: string | null;
}

export interface SalesListDocument {
  activityTitle: string;
  startsAt: Date | null;
  location: string;
  generatedAt: Date;
  rows: SalesListRow[];
}

export interface ITicketDocuments {
  /** Uma página A4 com vários ingressos (UC-14 "Documento do Ingresso"). */
  renderTicketsPdf(doc: TicketsDocument): Promise<Buffer>;
  /** ECR-19 — lista de compradores (lista de presenças informal). */
  renderSalesCsv(doc: SalesListDocument): Buffer;
  renderSalesPdf(doc: SalesListDocument): Promise<Buffer>;
}

export const TICKET_DOCUMENTS = Symbol('ITicketDocuments');
