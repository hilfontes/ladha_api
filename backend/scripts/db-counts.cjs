// Diagnóstico: contagem de registos por tabela (não altera dados).
require('dotenv').config();
const { Client } = require('pg');
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  for (const t of ['members', 'payments', 'payment_lines', 'activities', 'ticket_types']) {
    const r = await c.query(`SELECT count(*)::int AS n FROM ${t}`);
    console.log(t.padEnd(14), r.rows[0].n);
  }
  const m = await c.query(`SELECT count(*)::int n FROM members WHERE email NOT LIKE 'associado%@exemplo.ao'`);
  console.log('members fora do seed:', m.rows[0].n);
  await c.end();
})();
