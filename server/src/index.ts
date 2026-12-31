import { createApp } from './app.js';
import { openDb } from './db.js';
import { seedDemo } from './seed.js';

const port = Number(process.env.PORT || 4000);
const dbPath = process.env.DB_PATH || 'data/aqar.db';
const db = openDb(dbPath);
if (process.env.SEED_DEMO !== '0') {
  if (seedDemo(db)) console.log('Seeded fictional demo «عقار الأفق (تجريبية)» at /listings/aqar-demo (demo@aqar.app / demo1234)');
}
createApp(db).listen(port, () => console.log('Aqar listening on http://localhost:' + port));
