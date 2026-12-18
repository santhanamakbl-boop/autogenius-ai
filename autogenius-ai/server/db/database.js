import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

function resolveDefaultDbPath() {
  if (process.env.DB_PATH) return process.env.DB_PATH;
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return '/tmp/autogenius.db';
  }
  return path.join(process.cwd(), 'data', 'autogenius.db');
}

export function createDatabase(dbPath = resolveDefaultDbPath()) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schema);
  return db;
}

let sharedDb = null;

export function getDatabase(dbPath) {
  if (!sharedDb || dbPath) {
    const instance = createDatabase(dbPath);
    if (!dbPath) sharedDb = instance;
    return instance;
  }
  return sharedDb;
}
