# LADHA — API (NestJS + Prisma + PostgreSQL)

API da Liga dos Amigos de Doentes Hematológicos de Angola. Segue a Clean Architecture de
[`spec-backend-nest`](../spec-backend-nest/SKILL.md) e a especificação funcional em [`spec`](../spec/README.md).

## Arrancar

Requisitos: Node 20+ e PostgreSQL.

```bash
cp .env.example .env          # preencher DATABASE_URL (base de dados: ladha)
npm install                   # também corre `prisma generate` (postinstall)
npm run db:migrate            # cria a base de dados/tabelas (prisma migrate dev)
npm run db:reference          # províncias e municípios (idempotente — também em produção)
npm run db:seed               # dados de demonstração (APAGA e recria os registos)
npm run start:dev             # http://localhost:4000/api/v1  ·  Swagger: /api/docs
```

| Script | O que faz |
|---|---|
| `db:migrate` | Aplica as migrações e cria novas a partir de `prisma/schema.prisma` (desenvolvimento) |
| `db:deploy` | Aplica as migrações em produção (`prisma migrate deploy`) |
| `db:seed` | Recria os dados de demonstração (`prisma/seed.ts`) |
| `db:reset` | Apaga a base de dados, aplica as migrações e corre o seed |
| `db:generate` | Regenera o cliente Prisma em `src/generated/prisma` (não vai para o git) |
| `db:studio` | Abre o Prisma Studio |
| `db:reference` | Províncias e municípios (UC-19); pode correr em produção |

## Persistência

- **Prisma 7.10.1** (última estável; a `latest` do npm é uma RC da 8) com `@prisma/adapter-pg`.
  A configuração está em `prisma.config.ts`, e o cliente é gerado em `src/generated/prisma` (CommonJS).
- Tabelas: `members`, `payments`, `payment_lines`, `receipts`, `receipt_sequences`, `fee_tables`, `bank_accounts`, `activities`, `ticket_types`.
  - Os valores monetários usam `DECIMAL(14,2)` em Kz; no domínio são `Money`, em cêntimos.
  - Os meses de quota guardam-se como `DATE` com o dia 1.
- **Nada de contadores duplicados:**
  - a situação de quotas de cada associado é calculada a partir dos dados de migração (UC-01 A1)
    e dos meses cobertos por pagamentos pendentes e confirmados (um pagamento anulado ou rejeitado
    liberta os seus meses);
  - os lugares vendidos de cada tipo de ingresso somam as linhas dos pagamentos pendentes e
    confirmados (reserva mais emitido, UC-15).
- Os repositórios (`*.prisma-repository.ts`) implementam as interfaces do domínio. Os mappers e os
  conversores de enums ficam em `infrastructure/mappers/`.

## Rotas disponíveis

| Método | Rota | UC | Descrição |
|---|---|---|---|
| GET | `/api/v1/dashboard/summary` | UC-17 | KPIs: associados activos, % em dia, pagamentos por confirmar, receita do mês |
| GET | `/api/v1/members?search=&status=&duesStatus=&occupation=&causeLink=&provinceId=&municipalityId=&admittedFrom=&admittedTo=&page=&limit=` | UC-02 | Lista e pesquisa (sem acentos/maiúsculas) |
| POST | `/api/v1/members` | UC-01 | Registar ficha (409: email/BI/nº em uso ou possível duplicado; 422: erros por campo) |
| POST | `/api/v1/members/duplicates` | UC-01 A2 | Possíveis duplicados (nome + data de nascimento) |
| GET | `/api/v1/members/export?format=csv\|pdf&includeHealthData=&reason=` | UC-02 A1 | Exportação (dados de saúde só com motivo; auditada) |
| GET / PUT | `/api/v1/members/:id` | UC-02 / UC-03 | Detalhe / editar ficha (auditoria antes/depois) |
| POST | `/api/v1/members/:id/status` | UC-03 | Suspender, inactivar, reactivar |
| DELETE | `/api/v1/members/:id` | UC-03 A4 | Eliminar (só < 24 h e sem pagamentos; motivo obrigatório) |
| GET | `/api/v1/members/:id/history` | UC-03 | Auditoria do associado |
| GET | `/api/v1/members/:id/form.pdf` | UC-02 A2 | Ficha em PDF (layout da ficha em papel) |
| PUT / GET / DELETE | `/api/v1/members/:id/photo` · `/signed-form` | UC-01 | Fotografia (redimensionada) e ficha assinada — storage privado |
| GET | `/api/v1/locations/provinces` | UC-01 | Províncias e municípios |
| GET | `/api/v1/payments?status=&type=&method=&origin=&from=&to=&search=&memberId=&activityId=&awaitingProof=&order=&page=&limit=` | UC-08–UC-12 | Pagamentos; `status=PENDING&awaitingProof=false&order=oldest` = fila "Por confirmar" |
| GET | `/api/v1/payments/pending/count` | UC-10 | Nº de pagamentos por confirmar (badge do menu) |
| GET | `/api/v1/payments/billing/:memberId` | UC-08 | Conta-corrente resumida, pendentes e opções de pagamento (ECR-10) |
| POST | `/api/v1/payments/quote` | UC-08 | Meses cobertos (RN-04) e valor, sempre calculados no backend |
| POST | `/api/v1/payments` | UC-08 | Registar (multipart: `data` JSON + `proof`); `confirmNow` = "Registar e confirmar" |
| POST | `/api/v1/payments/confirm-batch` | UC-10 A3 | Confirmação em lote (relatório por pagamento; duplicados ficam de fora) |
| GET | `/api/v1/payments/:id` · `/:id/proof` | UC-10 | Detalhe (permissões, histórico) e comprovativo |
| POST | `/api/v1/payments/:id/confirm` · `/reject` · `/void` | UC-10 / UC-11 | Confirmar (emite o recibo), rejeitar, anular |
| GET | `/api/v1/receipts` · `/receipts/export` | UC-12 | Lista de recibos e CSV (auditado) |
| GET | `/api/v1/receipts/:id/pdf?download=1` | UC-12 | PDF do recibo (snapshot; marca de água se anulado) |
| POST | `/api/v1/receipts/:id/resend` | UC-12 | Reenviar a ligação ao pagador (UC-18: hoje só regista no log) |
| GET | `/api/v1/public/receipts/verify/:code` | UC-12 A3 | Verificação pública (rate limiting: 20/min por IP) |
| GET / POST | `/api/v1/portal/billing` · `/portal/payments` · `/portal/payments/quote` · `/portal/payments/:id/cancel` · `/portal/receipts/:id/pdf` | UC-09 / UC-12 | Portal do associado (identidade de demonstração no cabeçalho `x-ladha-member-id`) |
| GET | `/api/v1/activities?status=&category=&from=&to=&search=&page=&limit=` | UC-13 | Lista (ECR-17) com vendidos/lotação e receita confirmada |
| GET | `/api/v1/activities/featured?limit=` | UC-13 | Carrossel: próximas e realizadas recentemente |
| POST | `/api/v1/activities` | UC-13 | Nova actividade: rascunho ou publicada (`publish`, `notifyMembers`) |
| GET / PUT / DELETE | `/api/v1/activities/:id` | UC-13 | Detalhe (permissões, modo de edição, histórico) / editar (regras por estado; aviso aos compradores) / eliminar rascunho |
| POST | `/api/v1/activities/:id/publish` · `/close-sales` · `/reopen-sales` · `/duplicate` | UC-13 | Publicar, encerrar/reabrir vendas, duplicar (rascunho sem datas) |
| POST / DELETE | `/api/v1/activities/:id/poster` | UC-13 | Cartaz JPG/PNG até 5 MB (público em `/uploads/activities`) |
| GET | `/api/v1/activities/:id/sales` · `/sales/export?format=csv\|pdf` | UC-13 | Ingressos vendidos (lista de presenças informal) |
| GET | `/api/v1/activities/:id/financial-summary` | UC-13 / UC-16 | Pendente, confirmado, a reembolsar, reembolsado e donativo por tipo |
| GET | `/api/v1/activities/:id/sale-options?memberId=` | UC-14 | Tipos com disponibilidade e condições para o comprador, métodos, contas |
| POST | `/api/v1/tickets/quote` | UC-14 | Validar a escolha e calcular o total |
| POST | `/api/v1/tickets/sales` | UC-14 | Vender (multipart: `data` + `proof`); `confirmNow` = "Registar e confirmar" |
| GET | `/api/v1/tickets/buyers?phone=` | UC-14 A1 | Compradores externos já registados com esse telefone |
| GET | `/api/v1/payments/:id/tickets/pdf?download=1` | UC-14 | PDF dos ingressos (só depois da confirmação) |
| GET | `/api/v1/activities/:id/cancellation-impact` | UC-16 | Ingressos emitidos, valor confirmado, reservas pendentes |
| POST | `/api/v1/activities/:id/cancel` | UC-16 | Cancelar: rejeita os pendentes e passa os confirmados a "A reembolsar" |
| POST | `/api/v1/payments/:id/refund` · `GET /:id/refund/proof` | UC-16 | Registar reembolso (multipart) e comprovativo |
| POST | `/api/v1/payments/:id/donation` | UC-16 | Converter em donativo |
| GET / POST | `/api/v1/portal/activities` · `/portal/activities/:id` · `/portal/tickets` · `/portal/tickets/quote` · `/portal/tickets/reservations` · `/portal/tickets/:paymentId/payment-info` · `/portal/tickets/:paymentId/proof` · `/portal/tickets/:paymentId/pdf` | UC-15 | Portal: actividades, reservar, comprovativo, os meus ingressos e PDF |
| GET | `/api/v1/reports` | UC-17 | Catálogo dos relatórios R-01 a R-08 e opções dos filtros |
| GET | `/api/v1/reports/:code?…` | UC-17 | Pré-visualização (até 300 linhas por secção); filtros em query |
| GET | `/api/v1/reports/:code/export?format=csv\|pdf&…` | UC-17 | Exportação (auditada: `REPORT_EXPORTED`) |
| GET / PUT | `/api/v1/settings/billing` | UC-06 | Tabela em vigor, histórico, parâmetros (vencimento, antecipação, periodicidades, métodos, instruções) e contas |
| POST | `/api/v1/settings/billing/fee-tables/preview` · `/fee-tables` · `DELETE /fee-tables/:id` | UC-06 | Impacto, nova tabela de valores (mês corrente ou futuro), eliminar tabela futura |
| POST / PUT | `/api/v1/settings/billing/bank-accounts` · `/:id` | UC-06 | Contas da LADHA (IBAN AO06 com dígito de controlo); desactivar em vez de apagar |
| GET / PUT | `/api/v1/settings/organization` · `POST/DELETE /organization/logo` | UC-19 | Dados da organização e logótipo dos documentos |
| GET / PUT | `/api/v1/settings/system` | UC-19 | Parâmetros do sistema (2FA, segregação, prazos, sessão, comprovativo) |
| GET / POST | `/api/v1/settings/terms` | UC-19 | Termos e Privacidade versionados |
| GET | `/api/v1/settings/reference` · `POST/PUT /reference/municipalities` | UC-19 | Tabelas de referência (municípios editáveis) |
| GET / POST / PUT | `/api/v1/admin-users` · `/:id` · `/:id/role` · `/:id/history` | UC-19 | Contas da administração (convite, editar, perfil, histórico) |
| POST | `/api/v1/admin-users/:id/deactivate\|reactivate\|unlock\|force-logout\|resend-invite` | UC-19 | Acções sobre a conta |
| GET | `/uploads/...` | — | Cartazes das actividades (ficheiros estáticos) |

Todas as respostas de sucesso vêm no envelope `{ data, timestamp, path }`; os erros seguem o
RFC 7807 (`application/problem+json`).

## Associados (UC-01 a UC-03)

- **Regras da ficha no domínio** (`Member`):
  - idade, menor com encarregado e consentimento para dados de saúde;
  - Hemofilia A e B mutuamente exclusivas;
  - telefones em E.164 e transições de estado.
  - Os erros chegam por campo (`errors: { campo: [...] }`, RFC 7807).
- **Nº de associado:** atribuído só depois de a ficha estar validada (sem buracos). A migração aceita o nº da ficha em papel, e a sequência continua a partir do maior.
- **Estados:** o histórico fica em `member_status_changes`. Os meses de suspensão ou inactividade não contam como quotas em atraso. Nos primeiros 30 dias após a admissão nada conta como atraso (UC-07, regra 5).
- **Auditoria (`audit_logs`):** é append-only, e um trigger na BD rejeita `UPDATE`/`DELETE`. Regista criação, edição campo a campo, estado, eliminação, ficheiros, impressão e exportação.
- **Ficheiros:** ficam em `STORAGE_DIR` (fora de `uploads`, que é público) e são servidos só pela API, com `Cache-Control: private, no-store`.
- **PDF com Puppeteer:** a ficha e a lista.
- **Tabelas de referência:** as 21 províncias seguem a Lei n.º 14/24. Os **municípios** são os da divisão anterior, distribuídos pelas novas províncias, e têm de ser **validados** (ver `prisma/reference-data.ts`).

## Pagamentos e recibos (UC-08 a UC-12)

- **Um módulo `payments`** com pagamentos e recibos. A confirmação e a emissão do recibo têm de ficar
  na mesma transacção, por isso o módulo `receipts` sugerido na spec (§8) ficou dentro deste.
- **Cálculo sempre no backend** (`domain/services/dues-quote.ts`):
  - os N meses em aberto mais antigos (RN-04), saltando os pagos, os pendentes e os de suspensão;
  - o valor de cada mês vem da tabela em vigor nesse mês (`fee_tables`) e da situação profissional;
  - o desconto da periodicidade aplica-se só às quotas; a antecipação máxima é de 12 meses.
  - Se o total mostrado ao utilizador mudou entretanto, a API devolve 409 `PAYMENT_QUOTE_CHANGED`.
- **RN-03 (jóia ou mês em dois pagamentos):** `create` bloqueia a ficha do associado (`SELECT … FOR UPDATE`) e volta a verificar
  os meses na mesma transacção.
- **Concorrência (UC-10 A4):** as transições só gravam se o estado ainda for o esperado; quem chega
  em segundo recebe 409 "já foi confirmado por <nome> em … às HH:MM".
- **Recibos:**
  - `RC AAAA/NNNNNN`, com sequência por ano em `receipt_sequences` (`INSERT … ON CONFLICT DO UPDATE`
    com lock de linha), sem lacunas e com rollback se a transacção falhar;
  - o conteúdo fica em snapshot JSON (com o valor por extenso), e um trigger impede que se altere;
  - o PDF é gerado com Puppeteer e QR code e guardado em cache em `STORAGE_DIR/receipts/<id>/<estado>.pdf`;
  - os downloads e as tentativas de acesso negadas (404) ficam na auditoria.
- **RN-07:** triggers na BD rejeitam `DELETE` em `payments` e `receipts`.
- **Configuração de cobrança (UC-06):**
  - os parâmetros por omissão (periodicidades sem desconto, 12 meses, todos os métodos) estão em
    `infrastructure/config/billing-settings.provider.ts`;
  - a segregação de funções (RN-12) liga-se com `PAYMENTS_SEGREGATION_OF_DUTIES=true`;
  - as tabelas de valores e as contas bancárias vêm do seed e são **valores de demonstração**
    (jóia 5 000 Kz; quota 2 000 Kz, ou 1 000 Kz para estudantes).

## Actividades e ingressos (UC-13 a UC-16)

- **Módulos:** `activities` (UC-13: dados, tipos de ingresso, regras de edição, cartaz) e `tickets`
  (UC-14, UC-15, UC-16: venda, portal, expiração, cancelamento, reembolsos, PDF dos ingressos). O
  `tickets` usa os pagamentos (`payments`) e as actividades; os ingressos são emitidos pelo
  repositório de pagamentos na confirmação, na mesma transacção do recibo.
- **Estado da actividade:** guarda-se só `DRAFT / PUBLISHED / CANCELLED`; "Vendas encerradas" e
  "Realizada" derivam das datas e da lotação (sem job). "Encerrar vendas" põe o fim das vendas em
  "agora"; "Reabrir" põe-no no início da actividade. Esgotada conta como vendas encerradas mas
  continua editável como "publicada com vendas" (pode aumentar a lotação).
- **Regras de edição** em `Activity.update()` (UC-13): campos fora da lista do estado dão erro de
  campo, em vez de serem ignorados. Tipos com vendas: nome, preço e condições fixos; quantidade e
  "activo" mudam. Os rascunhos só exigem título e categoria; datas nulas só em rascunho (duplicar).
- **Sem overbooking (UC-14 critério 1):** a venda/reserva bloqueia a linha da actividade
  (`SELECT … FOR UPDATE`) e recalcula os lugares ocupados (pendentes + confirmados, menos os
  convertidos em donativo) dentro da transacção — senão 409 `TICKETS_UNAVAILABLE`. A edição e o
  cancelamento usam o mesmo lock.
- **Ingressos:** `ING AAAA/NNNNNN`, um por unidade, com sequência por ano em `ticket_sequences`.
  Triggers impedem apagar ingressos ou alterar o conteúdo (só o estado muda: anulado/reembolsado).
- **Portal (UC-15):** "Comprar" cria um pagamento `Pendente` sem método (reserva) com prazo
  `TICKET_RESERVATION_HOURS` (48 h). O comprovativo tira o prazo. Um job (`ReservationExpiryJob`,
  a cada `RESERVATION_EXPIRY_INTERVAL_MINUTES`, 5 min) expira as reservas sem comprovativo. As
  reservas sem comprovativo não aparecem na fila "Por confirmar" nem no contador.
  Gratuitos: pedido sem pagamento, confirmado pelo Administrador (ou automaticamente com
  `TICKETS_AUTO_CONFIRM_FREE=true`), sem recibo.
- **Cancelamento (UC-16):** numa só transacção, a actividade passa a `Cancelada`, os pendentes são
  rejeitados ("Actividade cancelada: …") e os confirmados passam a `A reembolsar`. Se uma venda ou
  confirmação se cruzar, o use case recomeça.
- **Reembolso:** sempre do valor total; recibo com "REEMBOLSADO em DD/MM/AAAA" e ingressos
  `Reembolsado`. Reembolso individual (desistência) a partir de um confirmado, com motivo.
  **Donativo:** o pagamento mantém-se confirmado, os ingressos são anulados e o recibo ganha a
  menção "Valor convertido em donativo".

## Relatórios (UC-17, R-01 a R-08)

- **Módulo `reports`, só de leitura.** Cada relatório é construído em `ReportBuilders` num formato
  genérico (secções com colunas tipadas, totais, filtros aplicados, indicadores e notas); o mesmo
  resultado serve a pré-visualização, o CSV (";" e BOM) e o PDF (Puppeteer: cabeçalho LADHA,
  data de geração, filtros e "Página N de M").
- **Reutiliza as regras do domínio:** situação de quotas e meses em atraso da entidade
  `Member`, valores da tabela em vigor em cada mês (`FeeSchedule`), resumo financeiro e lista de
  compradores do UC-13/UC-16.
- **Critério 1 (reconciliação):** o R-04 usa o mesmo critério da "Receita confirmada" do dashboard
  (estado Confirmado e data de confirmação no período); há um teste e2e que compara os dois.
- **R-01** nunca inclui dados de saúde (RN-09). **R-02** mostra os meses regularizados na
  migração como pagos, sem valor. **R-03** soma a jóia em falta ao valor em dívida.
- Os relatórios com período usam, por omissão, o mês corrente (Luanda).
- **Critério 2 (dashboard < 2 s com 10 000 associados, cache/views materializadas):** não está
  feito; os relatórios e o dashboard calculam a situação de quotas em memória a partir de todas as
  fichas. Para o volume da LADHA é suficiente; para 10 000 associados é preciso materializar.

## Configurações e administradores (UC-06, UC-19)

- **`SettingsStore`** (`shared/infrastructure/settings`): as configurações (`system_settings`, chaves
  `billing`, `organization`, `system`) ficam em memória — lidas no arranque, actualizadas ao gravar e
  relidas a cada 30 s (várias instâncias). Os use cases continuam a ler valores simples:
  `BILLING_SETTINGS`, `DUES_POLICY` (dia de vencimento) e `TICKET_SETTINGS` lêem o valor em vigor em
  cada acesso, por isso uma alteração no ecrã aplica-se logo, sem reiniciar.
- As variáveis `DUES_DUE_DAY`, `PAYMENTS_SEGREGATION_OF_DUTIES`, `TICKET_RESERVATION_HOURS` e
  `TICKETS_AUTO_CONFIRM_FREE` passam a ser só os **valores iniciais** (antes da primeira gravação).
- **Tabelas de valores:** a vigência começa no mês corrente ou num futuro; só as futuras se eliminam.
  Não há "recálculo": o valor de cada mês em aberto é sempre calculado com a tabela em vigor nesse
  mês, e os pagamentos guardam o valor de cada linha — por isso as quotas pagas ou pendentes nunca
  mudam (regra 1). A pré-visualização conta os associados com meses em aberto abrangidos.
- **IBAN:** `AO06` + 21 dígitos e mod 97 = 1. Os IBAN de demonstração do seed são gerados válidos.
- **Organização:** os documentos novos (recibos, ingressos, fichas, relatórios) usam os dados e o
  logótipo em vigor; os recibos já emitidos mantêm o snapshot (critério 2).
- **Auditoria:** cada alteração guarda os campos com antes/depois; 2FA, sessão e segregação geram
  também `SECURITY_SETTINGS_CHANGED`.
- **Administradores:** convite com token aleatório (só o SHA-256 fica na BD; o link nunca vai para
  os logs); "pelo menos um Super Admin activo" garantido na BD com lock dos Super Admins; contas e
  termos publicados não se apagam (triggers).

## Pendente

- **Sem autenticação (UC-A01 a UC-A05).** O RBAC da matriz do UC-19 (o Administrador só consulta a
  Jóia e Quotas; configurações e utilizadores só para o Super Admin) e a regra "não alterar o próprio
  perfil" precisam da sessão; a activação da conta, o 2FA, o timeout da sessão, o forçar logout e os
  lembretes de quotas ficam guardados mas só terão efeito com o login e o UC-18. "Cobrar jóia na
  readmissão" está guardado mas ainda não é aplicado no cálculo da jóia.
- **Sem autenticação (pormenor).** Os controllers têm `TODO(UC-A01)` para o `JwtAuthGuard` e o `RolesGuard`. As regras "só Super Admin" (eliminar, alterar a data de admissão) aplicam já as condições de negócio, mas não o perfil.
- Isentar quotas ao inactivar (UC-07), notificações por email (UC-18) e acesso ao portal (UC-04) estão marcados com `TODO`.
- **Pagamentos sem autenticação:**
  - RN-11 (o administrador não trata os seus próprios pagamentos) já está no domínio, mas só é aplicada quando a conta estiver
    ligada à ficha de associado (UC-A01/UC-19);
  - a password pedida para anular (UC-11) e para cancelar uma actividade (UC-16) ainda não é verificada;
  - a venda à porta com as vendas encerradas (UC-14 passo 2) devia ser só do Super Admin;
  - o portal identifica o associado por um cabeçalho de demonstração, recusado com `NODE_ENV=production`.
- **Ainda não implementado:** URLs assinados de 5 minutos (UC-12 critério 5; hoje os ficheiros passam pelo proxy do frontend);
  isenções de meses (UC-07) e configuração de jóia/quotas no ecrã (UC-06); envio real de emails (UC-18,
  `LoggingNotifier`, incluindo os avisos de alteração/cancelamento de actividades e de reserva expirada);
  categorias de actividade configuráveis (UC-13 diz "lista configurável"; hoje é um enum);
  ingressos A6 (um por página) — o PDF tem só o formato A4 com vários ingressos.
- O job de expiração corre dentro da API; com várias instâncias funciona (a transição é condicional),
  mas o ideal é um scheduler único.
- O adaptador `pg` do Prisma 7 mostra um aviso de depreciação ("client.query() when the client is already
  executing a query"). Vem do interpretador do Prisma dentro das transacções, não do código da aplicação.
- A pesquisa de pagamentos não diferencia maiúsculas, mas diferencia acentos ("joao" não
  encontra "João"). Para resolver: extensão `unaccent` do PostgreSQL.
- Os valores de jóia e quota do seed são provisórios, até existir o UC-06.

## Testes

```bash
npm test             # unitários (domínio e use cases, sem BD)
npm run test:e2e     # e2e (em série) numa BD própria (<nome>_test ou TEST_DATABASE_URL): criada, migrada e semeada automaticamente
npm run lint
```

O `test:e2e` corre o Jest com `--experimental-vm-modules`, porque o runtime do Prisma 7 usa
`import()` dinâmico.
