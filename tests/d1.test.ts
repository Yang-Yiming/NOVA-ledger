import { describe, expect, it } from 'bun:test'
import { onRequestGet as authGet, onRequestPost as authPost } from '../functions/api/auth'
import { onRequest as txHandler } from '../functions/api/tx/[[path]]'
import { authorizeRequest, verifySecret } from '../functions/api/_lib/auth'
import { BOOKMARK_HEADER, validateTxInput, type DbRow } from '../functions/api/_lib/d1'
import type { D1Database, D1Env, D1PreparedStatement, D1Result } from '../functions/api/_lib/types'
import { buildD1MigrationSql, normalizeMigrationRow } from '../scripts/migrate-supabase-to-d1'
import { createD1Store } from '../src/stores/d1'

/** 轻量内存 D1 Mock,支持 Sessions API (withSession / getBookmark) 与失效 bookmark 模拟 */
function createMockD1(options?: { failBookmark?: string }): {
  db: D1Database
  rows: Map<string, DbRow>
  seenConstraints: string[]
} {
  const rows = new Map<string, DbRow>()
  const seenConstraints: string[] = []
  let seq = 0

  const makeExecutor = (bookmarkRef: { value: string }, brokenBookmark = false) => ({
    prepare(query: string): D1PreparedStatement {
      let args: unknown[] = []
      const stmt: D1PreparedStatement = {
        bind(...values: unknown[]) {
          args = values
          return stmt
        },
        async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
          if (brokenBookmark) throw new Error('D1 session bookmark is invalid or expired')
          const sorted = [...rows.values()].sort(
            (a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.created_at.localeCompare(a.created_at),
          )
          return { results: sorted as unknown as T[], success: true }
        },
        async first<T = Record<string, unknown>>(): Promise<T | null> {
          return null
        },
        async run(): Promise<D1Result> {
          if (brokenBookmark) throw new Error('D1 session bookmark is invalid or expired')
          if (query.startsWith('INSERT INTO transactions')) {
            const [id, type, amount_cents, category, note, occurred_at, metadata, created_at] = args
            rows.set(String(id), {
              id: String(id),
              type: String(type),
              amount_cents: Number(amount_cents),
              category: String(category),
              note: note === null ? null : String(note),
              occurred_at: String(occurred_at),
              metadata: String(metadata),
              created_at: String(created_at),
            })
            bookmarkRef.value = `bm-${++seq}`
            return { results: [], success: true, meta: { changes: 1 } }
          }
          if (query.startsWith('UPDATE transactions SET')) {
            const id = String(args[args.length - 1])
            const existing = rows.get(id)
            if (!existing) return { results: [], success: true, meta: { changes: 0 } }
            const setClause = query.slice('UPDATE transactions SET '.length, query.indexOf(' WHERE id = ?'))
            const cols = setClause.split(',').map((s) => s.trim().split('=')[0].trim())
            cols.forEach((col, i) => {
              ;(existing as unknown as Record<string, unknown>)[col] = args[i]
            })
            bookmarkRef.value = `bm-${++seq}`
            return { results: [], success: true, meta: { changes: 1 } }
          }
          if (query.startsWith('DELETE FROM transactions')) {
            const id = String(args[0])
            const deleted = rows.delete(id) ? 1 : 0
            bookmarkRef.value = `bm-${++seq}`
            return { results: [], success: true, meta: { changes: deleted } }
          }
          throw new Error(`Unexpected SQL: ${query}`)
        },
      }
      return stmt
    },
  })

  const db: D1Database = {
    prepare: (q) => makeExecutor({ value: 'bm-0' }).prepare(q),
    withSession(constraintOrBookmark?: string) {
      seenConstraints.push(constraintOrBookmark ?? '')
      const broken = Boolean(options?.failBookmark && constraintOrBookmark === options.failBookmark)
      const bookmarkRef = {
        value:
          !broken && constraintOrBookmark && constraintOrBookmark.startsWith('bm-')
            ? constraintOrBookmark
            : `bm-${seq}`,
      }
      const exec = makeExecutor(bookmarkRef, broken)
      return {
        prepare: exec.prepare,
        getBookmark: () => bookmarkRef.value,
      }
    },
  }

  return { db, rows, seenConstraints }
}

describe('D1 shared secret auth helpers', () => {
  it('verifies shared secret with NFKC normalization and rejects mismatches', async () => {
    expect(await verifySecret('nova-secret-2026', 'nova-secret-2026')).toBe(true)
    expect(await verifySecret('ｎｏｖａ-secret-2026', 'nova-secret-2026')).toBe(true)
    expect(await verifySecret('wrong-password', 'nova-secret-2026')).toBe(false)
  })

  it('returns 500 when LEDGER_SECRET is not configured and 401 when bearer is invalid', async () => {
    const mock = createMockD1()
    const unconfiguredEnv: D1Env = { DB: mock.db }
    const res500 = await authorizeRequest(new Request('https://ledger.example/api/tx'), unconfiguredEnv)
    expect(res500?.status).toBe(500)

    const env: D1Env = { DB: mock.db, LEDGER_SECRET: 'super-pass' }
    const res401 = await authorizeRequest(
      new Request('https://ledger.example/api/tx', { headers: { Authorization: 'Bearer nope' } }),
      env,
    )
    expect(res401?.status).toBe(401)
    const ok = await authorizeRequest(
      new Request('https://ledger.example/api/tx', { headers: { Authorization: 'Bearer super-pass' } }),
      env,
    )
    expect(ok).toBeNull()
  })
})

describe('Cloudflare Pages Functions /api/auth and /api/tx', () => {
  it('runs full auth -> CRUD -> D1 bookmark session lifecycle', async () => {
    const mock = createMockD1()
    const env: D1Env = {
      DB: mock.db,
      LEDGER_SECRET: 'super-pass',
    }

    // 1. Wrong password -> 401
    const badLogin = await authPost({
      request: new Request('https://ledger.example/api/auth', {
        method: 'POST',
        body: JSON.stringify({ password: 'nope' }),
      }),
      env,
      params: {},
    })
    expect(badLogin.status).toBe(401)

    // 2. Correct password -> 200
    const loginRes = await authPost({
      request: new Request('https://ledger.example/api/auth', {
        method: 'POST',
        body: JSON.stringify({ password: 'super-pass' }),
      }),
      env,
      params: {},
    })
    expect(loginRes.status).toBe(200)

    // Verify GET /api/auth
    const checkRes = await authGet({
      request: new Request('https://ledger.example/api/auth', {
        headers: { Authorization: 'Bearer super-pass' },
      }),
      env,
      params: {},
    })
    expect(checkRes.status).toBe(200)

    // 3. Unauthenticated GET /api/tx -> 401
    const unauth = await txHandler({
      request: new Request('https://ledger.example/api/tx'),
      env,
      params: {},
    })
    expect(unauth.status).toBe(401)

    // 4. POST /api/tx -> 201 + bookmark
    const createRes = await txHandler({
      request: new Request('https://ledger.example/api/tx', {
        method: 'POST',
        headers: { Authorization: 'Bearer super-pass' },
        body: JSON.stringify({
          type: 'expense',
          amountCents: 45000,
          category: '课程费用',
          note: 'Locking 常规课',
          occurredAt: '2026-12-10',
          metadata: { kind: 'course-expense', dance: 'locking' },
        }),
      }),
      env,
      params: {},
    })
    expect(createRes.status).toBe(201)
    const bookmark1 = createRes.headers.get(BOOKMARK_HEADER)
    expect(bookmark1).toBe('bm-1')
    const created = (await createRes.json()) as { id: string; amountCents: number; metadata: { dance: string } }
    expect(created.amountCents).toBe(45000)
    expect(created.metadata.dance).toBe('locking')

    // 5. GET /api/tx passes bookmark for causal read consistency
    const listRes = await txHandler({
      request: new Request('https://ledger.example/api/tx', {
        headers: { Authorization: 'Bearer super-pass', [BOOKMARK_HEADER]: bookmark1! },
      }),
      env,
      params: {},
    })
    expect(listRes.status).toBe(200)
    const list = (await listRes.json()) as { id: string }[]
    expect(list.length).toBe(1)
    expect(mock.seenConstraints).toContain('first-primary')
    expect(mock.seenConstraints).toContain('bm-1')

    // 6. PATCH /api/tx/:id
    const patchRes = await txHandler({
      request: new Request(`https://ledger.example/api/tx/${created.id}`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer super-pass' },
        body: JSON.stringify({ amountCents: 90000, note: '合记两节' }),
      }),
      env,
      params: { path: [created.id] },
    })
    expect(patchRes.status).toBe(200)
    expect(mock.rows.get(created.id)?.amount_cents).toBe(90000)

    // 7. DELETE /api/tx/:id
    const delRes = await txHandler({
      request: new Request(`https://ledger.example/api/tx/${created.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer super-pass' },
      }),
      env,
      params: { path: [created.id] },
    })
    expect(delRes.status).toBe(204)
    expect(mock.rows.size).toBe(0)
  })

  it('recovers automatically when client sends a stale/invalid D1 bookmark', async () => {
    const mock = createMockD1({ failBookmark: 'bm-stale' })
    const env: D1Env = { DB: mock.db, LEDGER_SECRET: 'super-pass' }

    const res = await txHandler({
      request: new Request('https://ledger.example/api/tx', {
        headers: { Authorization: 'Bearer super-pass', [BOOKMARK_HEADER]: 'bm-stale' },
      }),
      env,
      params: {},
    })
    expect(res.status).toBe(200)
    expect(mock.seenConstraints).toEqual(['bm-stale', 'first-unconstrained'])
  })

  it('rejects invalid calendar dates and non-string notes in validateTxInput', () => {
    expect('error' in validateTxInput({ type: 'expense', amountCents: 100, category: '餐饮', occurredAt: '2026-02-30' }, '2026-12-10')).toBe(true)
    expect('error' in validateTxInput({ type: 'expense', amountCents: 100, category: '餐饮', note: 123 }, '2026-12-10')).toBe(true)
  })
})

describe('Supabase -> D1 migration SQL builder', () => {
  it('normalizes Supabase rows and generates properly escaped SQL', () => {
    const tx = normalizeMigrationRow({
      id: 'tx-1',
      type: 'expense',
      amount_cents: 45000,
      category: '课程费用',
      note: "O'Connor's class",
      occurred_at: '2026-10-10',
      metadata: { kind: 'course-expense', dance: 'locking' },
      created_at: '2026-10-10T12:00:00Z',
    })
    const sql = buildD1MigrationSql([tx])
    expect(sql).toContain('INSERT OR REPLACE INTO transactions')
    expect(sql).toContain("'O''Connor''s class'")
    expect(sql).toContain('45000')
  })

  it('rejects empty category or array metadata during migration normalization', () => {
    expect(() =>
      normalizeMigrationRow({
        id: 'tx-bad-cat',
        type: 'expense',
        amount_cents: 100,
        category: '   ',
        occurred_at: '2026-10-10',
      }),
    ).toThrow()
    expect(() =>
      normalizeMigrationRow({
        id: 'tx-bad-meta',
        type: 'expense',
        amount_cents: 100,
        category: '餐饮',
        occurred_at: '2026-10-10',
        metadata: '[]',
      }),
    ).toThrow()
  })
})

describe('createD1Store client adapter', () => {
  it('authenticates, caches secret/bookmark, performs CRUD, and clears cache on 401', async () => {
    const mock = createMockD1()
    const env: D1Env = {
      DB: mock.db,
      LEDGER_SECRET: 'client-pass',
    }

    const storage = new Map<string, string>()
    const prevStorage = globalThis.localStorage
    const prevFetch = globalThis.fetch
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storage.set(k, v)
        },
        removeItem: (k: string) => {
          storage.delete(k)
        },
      },
    })
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? `https://ledger.example${input}` : input.toString())
      const req = new Request(url.toString(), init)
      if (url.pathname === '/api/auth') {
        return req.method === 'POST'
          ? authPost({ request: req, env, params: {} })
          : authGet({ request: req, env, params: {} })
      }
      const rest = url.pathname.replace(/^\/api\/tx\/?/, '')
      return txHandler({ request: req, env, params: rest ? { path: [rest] } : {} })
    }) as typeof fetch

    try {
      const store = createD1Store('/api')
      expect(await store.isUnlocked()).toBe(false)
      await store.authenticate('client-pass')
      expect(await store.isUnlocked()).toBe(true)

      const added = await store.addTx({
        type: 'income',
        amountCents: 39800,
        category: '缴费收入',
        occurredAt: '2026-10-01',
      })
      expect(storage.get('nova-ledger.d1.bookmark')).toBe('bm-1')

      const listed = await store.listTx()
      expect(listed.length).toBe(1)
      expect(listed[0].id).toBe(added.id)

      await store.updateTx(added.id, { note: '已核对' })
      await store.deleteTx(added.id)
      expect((await store.listTx()).length).toBe(0)

      // 模拟服务端更换口令导致 401:应自动清理本地缓存避免死锁
      env.LEDGER_SECRET = 'rotated-pass'
      await expect(store.listTx()).rejects.toThrow('口令已失效')
      expect(await store.isUnlocked()).toBe(false)
      expect(storage.get('nova-ledger.d1.bookmark')).toBeUndefined()

      store.lock()
      expect(await store.isUnlocked()).toBe(false)
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage })
      globalThis.fetch = prevFetch
    }
  })
})
