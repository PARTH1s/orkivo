import { getDatabaseUrl } from '../config.js';
import { migrate } from '../migrations.js';
import { createPool } from '../pool.js';

const pool = createPool({ connectionString: getDatabaseUrl(), applicationName: 'orkivo-migrate' });
try {
  const { applied } = await migrate(pool, { log: console.log });
  console.log(applied.length ? `Done, ${applied.length} applied` : 'Already up to date');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
