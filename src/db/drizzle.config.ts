import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const sqlHost = process.env.SQL_HOST || '127.0.0.1';
const sqlDbName = process.env.SQL_DB_NAME;
// Si no defines un usuario administrador aparte, se usa el mismo usuario de la app
// (en la VM la base de datos pertenece a ese usuario, así que puede crear tablas).
const user = process.env.SQL_ADMIN_USER || process.env.SQL_USER;
const password = process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD;

if (!sqlDbName) {
  throw new Error('SQL_DB_NAME must be set in environment variables.');
}
if (!user) {
  throw new Error('SQL_ADMIN_USER (o SQL_USER) must be set in environment variables.');
}
if (!password) {
  throw new Error('SQL_ADMIN_PASSWORD (o SQL_PASSWORD) must be set in environment variables.');
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: {
    host: sqlHost,
    port: Number(process.env.SQL_PORT) || 5432,
    user,
    password,
    database: sqlDbName,
    ssl: process.env.SQL_SSL === 'true',
  },
  verbose: true,
});
