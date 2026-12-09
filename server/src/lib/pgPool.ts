import pg from 'pg';

// TIMESTAMP columns hold UTC wall-clock time (that is how Prisma writes them),
// so read them back as UTC instead of the computer's local time zone.
pg.types.setTypeParser(1114, (value: string) => new Date(value.replace(' ', 'T') + 'Z'));

// Single shared pool: used by the session store, session invalidation and the plain-SQL
// queries in lib/db.ts (stored procedures, views, resource library).
// (pg.Pool connects lazily, so creating it at import time is safe.)
export const pgPool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});
// now() inside procedures and triggers must also be UTC (the migration sets this for the
// database; this covers databases where that was not allowed).
pgPool.on('connect', (client) => {
  client.query("SET TIME ZONE 'UTC'").catch(() => {});
});
