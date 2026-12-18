import { getDatabase } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';
import { handleApiRequest } from '../server/routes/api.js';

let initialized = false;

function ensureDb() {
  const db = getDatabase();
  if (!initialized) {
    seedDatabase(db);
    initialized = true;
  }
  return db;
}

export default async function handler(req, res) {
  const db = ensureDb();
  return handleApiRequest(req, res, db);
}
