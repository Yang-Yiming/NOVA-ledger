import type { D1Database, D1QueryExecutor } from './types'

export const BOOKMARK_HEADER = 'X-D1-Bookmark'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isValidISODate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export interface DbRow {
  id: string
  type: string
  amount_cents: number
  category: string
  note: string | null
  occurred_at: string
  metadata: string
  created_at: string
}

export interface ApiTx {
  id: string
  type: 'income' | 'expense'
  amountCents: number
  category: string
  note: string | null
  occurredAt: string
  metadata: Record<string, unknown>
  createdAt: string
}

export function rowToTx(row: DbRow): ApiTx {
  let metadata: Record<string, unknown> = {}
  if (typeof row.metadata === 'string' && row.metadata.trim()) {
    try {
      const parsed = JSON.parse(row.metadata) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        metadata = parsed as Record<string, unknown>
      }
    } catch {
      metadata = {}
    }
  }
  return {
    id: row.id,
    type: row.type === 'income' ? 'income' : 'expense',
    amountCents: Number(row.amount_cents),
    category: row.category,
    note: row.note ?? null,
    occurredAt: row.occurred_at,
    metadata,
    createdAt: row.created_at,
  }
}

export interface ValidatedTxInput {
  type: 'income' | 'expense'
  amountCents: number
  category: string
  note: string | null
  occurredAt: string
  metadata: Record<string, unknown>
}

export function validateTxInput(
  raw: unknown,
  fallbackDate: string,
): { value: ValidatedTxInput } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: '请求体必须为 JSON 对象' }
  }
  const r = raw as Record<string, unknown>
  if (r.type !== 'income' && r.type !== 'expense') {
    return { error: 'type 必须为 income 或 expense' }
  }
  if (typeof r.amountCents !== 'number' || !Number.isInteger(r.amountCents) || r.amountCents <= 0) {
    return { error: 'amountCents 必须为正整数(分)' }
  }
  if (typeof r.category !== 'string' || !r.category.trim()) {
    return { error: 'category 不能为空' }
  }
  if (r.note !== undefined && r.note !== null && typeof r.note !== 'string') {
    return { error: 'note 必须为字符串或 null' }
  }
  const note = r.note ?? null
  const occurredAt =
    typeof r.occurredAt === 'string' && r.occurredAt.trim() ? r.occurredAt.trim() : fallbackDate
  if (!isValidISODate(occurredAt)) {
    return { error: 'occurredAt 必须为合法日期 YYYY-MM-DD' }
  }
  let metadata: Record<string, unknown> = {}
  if (r.metadata !== undefined) {
    if (!r.metadata || typeof r.metadata !== 'object' || Array.isArray(r.metadata)) {
      return { error: 'metadata 必须为对象' }
    }
    metadata = r.metadata as Record<string, unknown>
  }
  return {
    value: {
      type: r.type,
      amountCents: r.amountCents,
      category: r.category.trim(),
      note,
      occurredAt,
      metadata,
    },
  }
}

export interface ValidatedTxPatch {
  type?: 'income' | 'expense'
  amountCents?: number
  category?: string
  note?: string | null
  occurredAt?: string
  metadata?: Record<string, unknown>
}

export function validateTxPatch(raw: unknown): { value: ValidatedTxPatch } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: '请求体必须为 JSON 对象' }
  }
  const r = raw as Record<string, unknown>
  const patch: ValidatedTxPatch = {}

  if (r.type !== undefined) {
    if (r.type !== 'income' && r.type !== 'expense') return { error: 'type 非法' }
    patch.type = r.type
  }
  if (r.amountCents !== undefined) {
    if (typeof r.amountCents !== 'number' || !Number.isInteger(r.amountCents) || r.amountCents <= 0) {
      return { error: 'amountCents 必须为正整数(分)' }
    }
    patch.amountCents = r.amountCents
  }
  if (r.category !== undefined) {
    if (typeof r.category !== 'string' || !r.category.trim()) return { error: 'category 不能为空' }
    patch.category = r.category.trim()
  }
  if (r.note !== undefined) {
    if (r.note !== null && typeof r.note !== 'string') return { error: 'note 必须为字符串或 null' }
    patch.note = r.note
  }
  if (r.occurredAt !== undefined) {
    if (typeof r.occurredAt !== 'string' || !isValidISODate(r.occurredAt.trim())) {
      return { error: 'occurredAt 必须为合法日期 YYYY-MM-DD' }
    }
    patch.occurredAt = r.occurredAt.trim()
  }
  if (r.metadata !== undefined) {
    if (!r.metadata || typeof r.metadata !== 'object' || Array.isArray(r.metadata)) {
      return { error: 'metadata 必须为对象' }
    }
    patch.metadata = r.metadata as Record<string, unknown>
  }

  return { value: patch }
}

function isBookmarkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /bookmark|session/i.test(msg)
}

/**
 * 封装 D1 Sessions API(Global Read Replication):
 * - 读请求默认 first-unconstrained(或沿用客户端上次的 bookmark),让加州/香港就近读副本;
 * - 写请求默认 first-primary(或沿用 bookmark),并在响应头回传最新 bookmark 保证读写因果一致;
 * - 若客户端携带的 bookmark 已失效(如重建库),自动降级为新 session 重试一次;
 * - 若运行环境未提供 withSession(如旧版本地模拟),自动降级直连 DB。
 */
export async function withDbSession<T>(
  db: D1Database,
  request: Request,
  mode: 'read' | 'write',
  fn: (executor: D1QueryExecutor) => Promise<T>,
): Promise<{ result: T; bookmark: string | null }> {
  if (typeof db.withSession !== 'function') {
    return { result: await fn(db), bookmark: null }
  }

  const defaultConstraint = mode === 'write' ? 'first-primary' : 'first-unconstrained'
  const incoming = request.headers.get(BOOKMARK_HEADER)?.trim()

  if (incoming) {
    try {
      const session = db.withSession(incoming)
      const result = await fn(session)
      return { result, bookmark: session.getBookmark() }
    } catch (err) {
      if (!isBookmarkError(err)) throw err
    }
  }

  const fresh = db.withSession(defaultConstraint)
  const result = await fn(fresh)
  return { result, bookmark: fresh.getBookmark() }
}
