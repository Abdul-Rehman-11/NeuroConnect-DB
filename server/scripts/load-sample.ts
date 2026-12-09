// Loads database/sample_data.sql into an EMPTY, migrated database.
//   npx prisma migrate reset --force --skip-seed   (wipes the database and applies all migrations)
//   npm run db:sample
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

async function main() {
  const file = path.resolve(__dirname, '../../database/sample_data.sql');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("SET TIME ZONE 'UTC'");
    await client.query(fs.readFileSync(file, 'utf8'));
    const { rows } = await client.query('SELECT * FROM v_platform_stats');
    console.log('Sample data loaded:', rows[0]);
    console.log('Log in with any sample account, password: Password123!');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Could not load sample data:', err.message);
  console.error('Run it on an empty database: npx prisma migrate reset --force --skip-seed');
  process.exit(1);
});
