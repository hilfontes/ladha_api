import { ReportResult } from '../report.types';

export interface IReportDocuments {
  renderPdf(report: ReportResult): Promise<Buffer>;
  renderCsv(report: ReportResult): Buffer;
}

export const REPORT_DOCUMENTS = Symbol('IReportDocuments');
