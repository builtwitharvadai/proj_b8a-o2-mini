'use strict';

const { Client } = require('pg');
const fs = require('fs');
const path = require('path');

const REQUIRED_VARS = [
  'APP_POSTGRES_SERVER',
  'APP_POSTGRES_PORT',
  'APP_POSTGRES_USER',
  'APP_POSTGRES_PASSWORD',
  'APP_POSTGRES_DB',
];

/**
 * Build a pg connection config from environment variables.
 * Throws an Error listing only the names of missing variables.
 * @param {Object<string, string|undefined>} env - Environment map (e.g. process.env).
 * @returns {{host: string, port: number, user: string, password: string, database: string}}
 */
function readConfig(env) {
  const missing = REQUIRED_VARS.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  const port = Number(env.APP_POSTGRES_PORT);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error('APP_POSTGRES_PORT must be a positive integer');
  }
  return {
    host: env.APP_POSTGRES_SERVER,
    port,
    user: env.APP_POSTGRES_USER,
    password: env.APP_POSTGRES_PASSWORD,
    database: env.APP_POSTGRES_DB,
  };
}

/**
 * Fetch column metadata for the "user" table.
 * @param {import('pg').Client} client - Connected pg client.
 * @returns {Promise<Array<{column_name: string, data_type: string, is_nullable: string}>>}
 */
async function fetchColumns(client) {
  const { rows } = await client.query(
    "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'user' ORDER BY ordinal_position"
  );
  return rows;
}

/**
 * Fetch up to 20 users ordered by creation time.
 * @param {import('pg').Client} client - Connected pg client.
 * @returns {Promise<Array<object>>}
 */
async function fetchUsers(client) {
  const { rows } = await client.query(
    'SELECT id, email, is_system_admin, created_at FROM "user" ORDER BY created_at LIMIT 20'
  );
  return rows;
}

/**
 * Fetch the total number of users.
 * @param {import('pg').Client} client - Connected pg client.
 * @returns {Promise<number>}
 */
async function fetchTotalUsers(client) {
  const { rows } = await client.query('SELECT count(*) AS total_users FROM "user"');
  return Number(rows[0].total_users);
}

/**
 * Assemble the report object. Contains no configuration or credentials.
 * @param {{columns: Array<object>, users: Array<object>, totalUsers: number}} data
 * @returns {{columns: Array<object>, users: Array<object>, total_users: number}}
 */
function buildReport({ columns, users, totalUsers }) {
  return { columns, users, total_users: totalUsers };
}

/**
 * Write the report as pretty-printed JSON.
 * @param {object} report - Report object to serialize.
 * @param {string} [filePath] - Destination path; defaults to db-user-report.json at the repo root.
 * @returns {string} The path written.
 */
function writeReport(report, filePath = path.join(__dirname, '..', 'db-user-report.json')) {
  fs.writeFileSync(filePath, JSON.stringify(report, null, 2));
  return filePath;
}

/**
 * Entry point: connect, run queries sequentially, write the report, and always close the client.
 * Only row counts are logged; errors print err.message only.
 * @returns {Promise<void>}
 */
async function main() {
  let client;
  try {
    const config = readConfig(process.env);
    client = new Client(config);
    await client.connect();
    const columns = await fetchColumns(client);
    const users = await fetchUsers(client);
    const totalUsers = await fetchTotalUsers(client);
    const report = buildReport({ columns, users, totalUsers });
    writeReport(report, path.join(__dirname, '..', 'db-user-report.json'));
    console.log(
      `Report written: ${columns.length} columns, ${users.length} users, ${totalUsers} total users`
    );
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    if (client) {
      try {
        await client.end();
      } catch (endErr) {
        // Ignore close errors (e.g. connection never established).
      }
    }
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  readConfig,
  fetchColumns,
  fetchUsers,
  fetchTotalUsers,
  buildReport,
  writeReport,
};
