import {
  ClinicalSeverity,
  MemberCondition,
  MemberOccupation,
} from '../../domain/enums/member-status.enum';
import { MEMBER_LABELS } from '../../application/member-labels';
import { MemberFormDocument } from '../../application/ports/member-documents.port';
import {
  countryName,
  escapeHtml as e,
  formatDate,
  formatDateTime,
  formatMemberNumber,
  formatPhone,
  ladhaLogoDataUri,
  ORGANIZATION,
} from '@/shared/infrastructure/documents/document-helpers';

const box = (checked: boolean) =>
  `<span class="box">${checked ? 'X' : ''}</span>`;

/**
 * Ficha de Associado em HTML (A4) com o layout da ficha em papel da LADHA:
 * cabeçalho com logótipo e "Ficha nº", moldura da fotografia, linhas de
 * preenchimento, quadrados da situação profissional e da ligação à causa,
 * caixa das doenças hematológicas e rodapé com os dados da sede.
 */
export function memberFormHtml({
  member: m,
  photo,
  generatedAt,
}: MemberFormDocument): string {
  const photoHtml = photo
    ? `<img src="data:${e(photo.contentType)};base64,${photo.content.toString('base64')}" alt="">`
    : '<span>FOTOGRAFIA</span>';
  const phones = [m.phone, m.phoneAlt]
    .filter(Boolean)
    .map(formatPhone)
    .join('  —  ');
  const has = (c: MemberCondition) => m.conditions.includes(c);

  return `<!doctype html>
<html lang="pt-AO"><head><meta charset="utf-8"><title>Ficha de Associado ${formatMemberNumber(m.memberNumber)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Times New Roman', Georgia, serif; color: #1d2433; font-size: 12.5pt; margin: 0; }
  .page { position: relative; min-height: 262mm; padding-bottom: 22mm; }
  header { display: flex; justify-content: space-between; align-items: flex-start; }
  header img.logo { height: 22mm; }
  .ficha-no { font-weight: bold; font-size: 14pt; margin-top: 4mm; }
  .ficha-no span { display: inline-block; min-width: 32mm; border-bottom: 1.5px dashed #1d2433; text-align: center; font-family: Arial, sans-serif; }
  .photo { position: absolute; right: 0; top: 24mm; width: 36mm; height: 40mm; border-radius: 4mm; background: #eceff3;
           display: flex; align-items: center; justify-content: center; overflow: hidden;
           font-family: Arial, sans-serif; font-size: 8pt; color: #3c4658; }
  .photo img { width: 100%; height: 100%; object-fit: cover; }
  h1 { text-align: center; font-size: 22pt; margin: 18mm 40mm 10mm 0; }
  .row { display: flex; gap: 6mm; margin: 5.5mm 0; align-items: flex-end; }
  .field { display: flex; align-items: flex-end; flex: 1; gap: 2mm; }
  .label { font-weight: bold; white-space: nowrap; }
  .value { flex: 1; border-bottom: 1px solid #1d2433; min-height: 7mm; padding: 0 2mm 1mm;
           font-family: 'Segoe Script', 'Comic Sans MS', cursive; font-size: 13.5pt; color: #1f3d7a; }
  .checks { display: flex; gap: 14mm; margin: 8mm 0 4mm; }
  .check { display: flex; align-items: center; gap: 2mm; font-weight: bold; }
  .box { display: inline-flex; width: 7mm; height: 5mm; border: 1.3px solid #1d2433; align-items: center; justify-content: center;
         font-family: Arial, sans-serif; font-size: 10pt; color: #1f3d7a; font-weight: bold; }
  .lower { display: flex; gap: 8mm; margin-top: 6mm; }
  .family { flex: 1; }
  .family .check { margin-top: 4mm; }
  .family .value { margin: 2mm 0 6mm; }
  .disease-box { width: 66mm; border: 1.3px solid #1d2433; border-radius: 2mm; padding: 4mm 5mm; font-family: Arial, sans-serif; }
  .disease-box p { margin: 0 0 4mm; font-size: 10pt; }
  .disease-box .check { justify-content: space-between; margin: 4mm 0; font-family: 'Times New Roman', serif; }
  .disease-box .severity { margin-top: 3mm; padding-top: 3mm; border-top: 1px solid #1d2433; }
  .disease-box .severity p { margin: 0 0 1mm; font-size: 9.5pt; font-weight: bold; }
  .disease-box .severity .check { margin: 1.5mm 0; font-weight: normal; }
  .extra { margin-top: 8mm; border-top: 1px solid #c8ced8; padding-top: 4mm; font-family: Arial, sans-serif; font-size: 9.5pt; color: #3c4658; }
  .extra .row { margin: 2.5mm 0; }
  .extra .value { font-family: Arial, sans-serif; font-size: 10pt; color: #1d2433; min-height: 5mm; }
  footer { position: absolute; bottom: 0; left: 0; right: 0; font-family: Arial, sans-serif; font-size: 7.5pt; color: #3c4658; line-height: 1.4; }
  footer .generated { margin-top: 1.5mm; color: #8a94a6; }
</style></head>
<body><div class="page">
  <header>
    <img class="logo" src="${ladhaLogoDataUri()}" alt="LADHA">
    <div class="ficha-no">Ficha nº <span>${formatMemberNumber(m.memberNumber)}</span></div>
  </header>
  <div class="photo">${photoHtml}</div>

  <h1>Ficha De Associado</h1>

  <div class="row"><div class="field"><span class="label">Nome:</span><span class="value">${e(m.fullName)}</span></div></div>
  <div class="row"><div class="field"><span class="label">Morada:</span><span class="value">${e(m.address)}</span></div></div>
  <div class="row">
    <div class="field"><span class="label">Província:</span><span class="value">${e(m.provinceName)}</span></div>
    <div class="field"><span class="label">Município:</span><span class="value">${e(m.municipalityName)}</span></div>
  </div>
  <div class="row">
    <div class="field"><span class="label">Nacionalidade:</span><span class="value">${e(countryName(m.nationality))}</span></div>
    <div class="field" style="flex:0.8"><span class="label">Data Nasc:</span><span class="value">${e(formatDate(m.birthDate))}</span></div>
  </div>
  <div class="row"><div class="field"><span class="label">Tlf.:</span><span class="value">${e(phones)}</span></div></div>
  <div class="row"><div class="field"><span class="label">E-Mail:</span><span class="value">${e(m.email ?? '')}</span></div></div>

  <div class="checks">
    <span class="check">Trabalhador ${box(m.occupation === MemberOccupation.WORKER)}</span>
    <span class="check">Estudante ${box(m.occupation === MemberOccupation.STUDENT)}</span>
    <span class="check">Outro ${box(m.occupation === MemberOccupation.OTHER)}
      ${m.occupationOther ? `<span style="font-weight:normal">(${e(m.occupationOther)})</span>` : ''}</span>
  </div>

  <div class="lower">
    <div class="family">
      <span class="check">Familiar de Hemofílico ${box(m.familyHemophilia)}</span>
      <div class="value">${e(m.familyHemophiliaDetails ?? '')}</div>
      <span class="check">Familiar de Drepanocitose ${box(m.familySickleCell)}</span>
      <div class="value">${e(m.familySickleCellDetails ?? '')}</div>
    </div>
    <div class="disease-box">
      <p>Para ser preenchido pelos Membros com Doença Hematológica</p>
      <span class="check">Hemofilia A ${box(has(MemberCondition.HEMOPHILIA_A))}</span>
      <span class="check">Hemofilia B ${box(has(MemberCondition.HEMOPHILIA_B))}</span>
      <span class="check">Drepanocitose ${box(has(MemberCondition.SICKLE_CELL))}</span>
      <span class="check">D. Von Willebrand ${box(has(MemberCondition.VON_WILLEBRAND))}</span>
      <div class="severity">
        <p>Classificação clínica (hemofilia)</p>
        <span class="check">Grave ${box(m.clinicalSeverity === ClinicalSeverity.SEVERE)}</span>
        <span class="check">Moderada ${box(m.clinicalSeverity === ClinicalSeverity.MODERATE)}</span>
        <span class="check">Ligeira ${box(m.clinicalSeverity === ClinicalSeverity.MILD)}</span>
      </div>
    </div>
  </div>

  <div class="extra">
    <div class="row">
      <div class="field"><span class="label">Nº BI/Passaporte:</span><span class="value">${e(m.idDocumentNumber ?? '')}</span></div>
      <div class="field"><span class="label">Data de admissão:</span><span class="value">${e(formatDate(m.admissionDate))}</span></div>
    </div>
    ${
      m.guardian
        ? `<div class="row">
             <div class="field"><span class="label">Encarregado de educação:</span><span class="value">${e(m.guardian.name)} (${e(MEMBER_LABELS.guardianRelationship[m.guardian.relationship])})</span></div>
             <div class="field" style="flex:0.6"><span class="label">Tlf.:</span><span class="value">${e(formatPhone(m.guardian.phone))}</span></div>
           </div>`
        : ''
    }
    ${
      m.conditions.length > 0
        ? `<div class="row"><span>${box(m.healthDataConsentAt !== null)} O titular (ou o seu representante legal) autorizou o tratamento dos dados de saúde.</span></div>`
        : ''
    }
  </div>

  <footer>
    ${e(ORGANIZATION.address)}; ${e(ORGANIZATION.contacts)}
    <div class="generated">Documento processado por computador em ${e(formatDateTime(generatedAt))}.</div>
  </footer>
</div></body></html>`;
}
