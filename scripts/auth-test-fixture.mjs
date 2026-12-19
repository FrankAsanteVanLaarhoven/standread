import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { Pool } from 'pg'
import { getMigrations } from 'better-auth/db/migration'

export const FIXTURE_PASSWORD = 'public_local_fixture_password_not_for_hosting'
export const PREVIEW_HOST = 'preview.example.test'
export const PRODUCTION_HOST = 'production.example.test'
export const DATABASE_HOSTS = ['preview-db.example.test', 'production-db.example.test', 'wrong-host.example.test']

export function localProcessEnv(overrides = {}) {
  const allowed = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'SHELL', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY']
  return { ...Object.fromEntries(allowed.filter(key => process.env[key]).map(key => [key, process.env[key]])), NEXT_TELEMETRY_DISABLED: '1', ...overrides }
}

export async function freePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}

function command(binary, args) {
  const result = spawnSync(binary, args, { encoding: 'utf8', timeout: 30000 })
  if (result.error || result.status !== 0) throw new Error(`Local fixture command failed: ${path.basename(binary)} (${result.status ?? result.error?.code})`)
}

export async function postgresBin() {
  const candidates = [process.env.STANDREAD_TEST_PG_BIN, '/opt/homebrew/opt/postgresql@16/bin']
  try { for (const version of await readdir('/usr/lib/postgresql')) candidates.push(`/usr/lib/postgresql/${version}/bin`) } catch { /* macOS has no distro PostgreSQL directory. */ }
  const configured = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' })
  if (configured.status === 0) candidates.unshift(configured.stdout.trim())
  const bin = candidates.find(candidate => candidate && existsSync(path.join(candidate, 'initdb')))
  if (!bin) throw new Error('BLOCKED: local PostgreSQL binaries unavailable; set STANDREAD_TEST_PG_BIN')
  return bin
}

/** DNS mapping only for the two reserved test hosts; TLS still verifies their SANs. */
class FixtureSocket extends net.Socket {
  connect(port, host) {
    assert.ok(DATABASE_HOSTS.includes(host), 'Fixture transport must never connect to an external database')
    return super.connect({ port, host, lookup: (_hostname, options, callback) => {
      if (options.all) callback(null, [{ address: '127.0.0.1', family: 4 }])
      else callback(null, '127.0.0.1', 4)
    } })
  }
}

export async function createDatabaseFixture() {
  const bin = await postgresBin()
  const directory = await mkdtemp(path.join(os.tmpdir(), 'standread-auth-fixture-'))
  const data = path.join(directory, 'postgres')
  const port = await freePort()
  let started = false
  const pools = []
  const pool = (options, mapDNS = true) => {
    const instance = new Pool({ ...options, ...(mapDNS ? { stream: () => new FixtureSocket() } : {}), connectionTimeoutMillis: 3000 })
    pools.push(instance)
    return instance
  }
  const close = async () => {
    await Promise.allSettled(pools.map(instance => instance.end()))
    if (started) command(path.join(bin, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'])
    await rm(directory, { recursive: true, force: true })
  }
  try {
    command('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Standread Local Test CA', '-keyout', path.join(directory, 'ca.key'), '-out', path.join(directory, 'ca.crt')])
    command('openssl', ['req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=preview-db.example.test', '-keyout', path.join(directory, 'server.key'), '-out', path.join(directory, 'server.csr')])
    await writeFile(path.join(directory, 'server.ext'), 'subjectAltName=DNS:preview-db.example.test,DNS:production-db.example.test,IP:127.0.0.1\n')
    command('openssl', ['x509', '-req', '-in', path.join(directory, 'server.csr'), '-CA', path.join(directory, 'ca.crt'), '-CAkey', path.join(directory, 'ca.key'), '-CAcreateserial', '-days', '1', '-extfile', path.join(directory, 'server.ext'), '-out', path.join(directory, 'server.crt')])
    await chmod(path.join(directory, 'server.key'), 0o600)
    command(path.join(bin, 'initdb'), ['-D', data, '--no-locale', '--encoding=UTF8', '--username=standread_fixture_admin', '--auth-local=trust', '--auth-host=trust'])
    await writeFile(path.join(data, 'pg_hba.conf'), 'local all all trust\nhost all standread_fixture_admin 127.0.0.1/32 trust\nhostssl all all 127.0.0.1/32 scram-sha-256\nhost all all 127.0.0.1/32 reject\n')
    await writeFile(path.join(data, 'postgresql.auto.conf'), `listen_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = '${directory}'\nssl = on\nssl_cert_file = '${path.join(directory, 'server.crt')}'\nssl_key_file = '${path.join(directory, 'server.key')}'\n`)
    command(path.join(bin, 'pg_ctl'), ['-D', data, '-l', path.join(directory, 'postgres.log'), '-w', 'start'])
    started = true
    const admin = pool({ host: '127.0.0.1', port, user: 'standread_fixture_admin', database: 'postgres', ssl: false }, false)
    for (const side of ['preview', 'production']) {
      // All identifiers/passwords below are fixed, public synthetic fixture data.
      await admin.query(`CREATE ROLE standread_${side}_fixture LOGIN PASSWORD '${FIXTURE_PASSWORD}'`)
      await admin.query(`CREATE DATABASE standread_${side}_fixture`)
      await admin.query(`REVOKE CONNECT ON DATABASE standread_${side}_fixture FROM PUBLIC`)
      await admin.query(`GRANT CONNECT ON DATABASE standread_${side}_fixture TO standread_${side}_fixture`)
      const migrationPool = pool({ host: '127.0.0.1', port, user: 'standread_fixture_admin', database: `standread_${side}_fixture`, ssl: false }, false)
      const migration = await getMigrations({ database: migrationPool })
      await migration.runMigrations()
      await migrationPool.query(`
        CREATE TABLE profile (id text PRIMARY KEY, "userId" text NOT NULL, tier text NOT NULL DEFAULT 'free', role text NOT NULL DEFAULT 'fan', "orgName" text, purpose text, "useCases" text, "onboardingComplete" boolean NOT NULL DEFAULT false, "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now());
        CREATE TABLE standread_seat (id text PRIMARY KEY, "userId" text NOT NULL UNIQUE, tier text NOT NULL DEFAULT 'free', "updatedAt" timestamp NOT NULL DEFAULT now());
        GRANT USAGE ON SCHEMA public TO standread_${side}_fixture;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO standread_${side}_fixture;
      `)
    }
    const ca = await readFile(path.join(directory, 'ca.crt'), 'utf8')
    const connectionString = side => `postgresql://standread_${side}_fixture:${FIXTURE_PASSWORD}@${side}-db.example.test:${port}/standread_${side}_fixture`
    return { directory, port, ca, connectionString, pool, close }
  } catch (error) { await close(); throw error }
}
