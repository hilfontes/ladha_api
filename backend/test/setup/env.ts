import { testDatabaseUrl } from './test-database';

// Antes de carregar a app: o ConfigModule não sobrepõe variáveis já definidas.
const url = testDatabaseUrl();
process.env.TEST_DATABASE_URL = url;
process.env.DATABASE_URL = url;
process.env.STORAGE_DIR = 'storage-test';
// O job de expiração corre à mão nos testes (sem temporizadores pendentes).
process.env.RESERVATION_EXPIRY_INTERVAL_MINUTES = '0';
