import type { Response } from 'express';
import { pgPool } from './pgPool.js';

/**
 * Plain SQL against PostgreSQL (no ORM). Used for the stored procedures, views and the
 * resource library, so every query the database course asks about is visible in the code.
 */
export async function sql<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await pgPool.query(text, params);
  return result.rows as T[];
}

export async function sqlOne<T = any>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await sql<T>(text, params);
  return rows[0] ?? null;
}

// The stored procedures raise errors with our own SQLSTATE codes (see the migration).
const STATUS_BY_CODE: Record<string, number> = {
  NC400: 400,
  NC403: 403,
  NC404: 404,
  NC409: 409,
  '23505': 409, // unique violation
  '23514': 400, // check constraint violation
};

/** If `err` came from one of our procedures / constraints, answer the request and return true. */
export function sendDbError(res: Response, err: any): boolean {
  const status = err && typeof err.code === 'string' ? STATUS_BY_CODE[err.code] : undefined;
  if (!status) return false;
  const message =
    err.code === '23505' ? 'That already exists' : err.code === '23514' ? 'Some values are not allowed' : err.message;
  res.status(status).json({ error: message });
  return true;
}
