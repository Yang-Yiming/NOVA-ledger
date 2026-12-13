import { todayISO } from '../core/format'
import type { Tx, TxInput } from '../core/types'
import { D1_API_BASE } from '../env'
import { StoreError, type LedgerStore } from './interface'

const KEY_CACHE = 'nova-ledger.d1.key'
const BOOKMARK_CACHE = 'nova-ledger.d1.bookmark'
const BOOKMARK_HEADER = 'X-D1-Bookmark'

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown }
    if (typeof data?.error === 'string' && data.error.trim()) return data.error
  } catch {
    // 非 JSON 错误体直接用兜底文案
  }
  return fallback
}

/**
 * Cloudflare Pages Functions + D1 存储适配器。
 * 与前端同源部署(/api/auth, /api/tx),数据库凭据完全留在服务端 Pages Secret,
 * 并自动维护 X-D1-Bookmark 以配合 D1 Global Read Replication 保证读写一致性。
 */
export function createD1Store(apiBase = D1_API_BASE): LedgerStore {
  const base = apiBase.replace(/\/+$/, '')

  function getSecret(): string {
    const key = localStorage.getItem(KEY_CACHE)
    if (!key) throw new StoreError('尚未解锁')
    return key
  }

  function saveBookmark(res: Response): void {
    const bookmark = res.headers.get(BOOKMARK_HEADER)
    if (bookmark) localStorage.setItem(BOOKMARK_CACHE, bookmark)
  }

  function clearSession(): void {
    localStorage.removeItem(KEY_CACHE)
    localStorage.removeItem(BOOKMARK_CACHE)
  }

  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const key = getSecret()
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${key}`)
    const bookmark = localStorage.getItem(BOOKMARK_CACHE)
    if (bookmark) headers.set(BOOKMARK_HEADER, bookmark)
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }

    const res = await fetch(`${base}${path}`, { ...init, headers })
    saveBookmark(res)

    if (res.status === 401) {
      clearSession()
      throw new StoreError('口令已失效,请点击重试重新解锁')
    }
    if (res.status >= 500) {
      localStorage.removeItem(BOOKMARK_CACHE)
    }
    return res
  }

  return {
    kind: 'd1',
    requiresAuth: true,
    async isUnlocked() {
      return localStorage.getItem(KEY_CACHE) !== null
    },
    async authenticate(password) {
      const res = await fetch(`${base}/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (!res.ok) {
        throw new StoreError(await readErrorMessage(res, '密码错误'))
      }
      localStorage.setItem(KEY_CACHE, password)
    },
    lock() {
      clearSession()
    },
    async listTx() {
      const res = await request('/tx', { method: 'GET' })
      if (!res.ok) throw new StoreError(await readErrorMessage(res, '读取失败'))
      return (await res.json()) as Tx[]
    },
    async addTx(input: TxInput) {
      const res = await request('/tx', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          occurredAt: input.occurredAt ?? todayISO(),
          metadata: input.metadata ?? {},
        }),
      })
      if (!res.ok) throw new StoreError(await readErrorMessage(res, '写入失败'))
      return (await res.json()) as Tx
    },
    async updateTx(id, patch) {
      const res = await request(`/tx/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      })
      if (!res.ok) throw new StoreError(await readErrorMessage(res, '更新失败'))
    },
    async deleteTx(id) {
      const res = await request(`/tx/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new StoreError(await readErrorMessage(res, '删除失败'))
    },
  }
}
