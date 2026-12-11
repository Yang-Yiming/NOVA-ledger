import { CATEGORIES } from './categories'
import { DANCE_LABEL, FEE_GROUP_LABEL, feeMembers, isCourseFeeGroup, isDance, type Dance } from './fees'
import { stripInvisible } from './text'
import type { Tx, TxType } from './types'

export type TimeScope = 'month' | 'all'

export interface TxFilterQuery {
  keyword?: string
  type?: TxType | 'all'
  category?: string | null
  dance?: Dance | null
  /** 起始日期 YYYY-MM-DD(含) */
  from?: string | null
  /** 结束日期 YYYY-MM-DD(含) */
  to?: string | null
  /** 月份 YYYY-MM;仅当未设置 from/to 且按月浏览时生效 */
  month?: string | null
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** 是否有任意检索/多维筛选条件生效(不含单月切换) */
export function hasActiveFilter(query: Omit<TxFilterQuery, 'month'>): boolean {
  return Boolean(
    query.keyword?.trim() ||
      (query.type && query.type !== 'all') ||
      query.category ||
      query.dance ||
      query.from ||
      query.to,
  )
}

/** 一条流水是否关联指定舞种:覆盖课程费用 metadata.dance 与缴费收入成员列表 */
export function txMatchesDance(tx: Tx, dance: Dance): boolean {
  const meta = tx.metadata as { dance?: unknown }
  if (typeof meta.dance === 'string' && meta.dance === dance) return true
  const members = feeMembers(tx)
  return members.some((m) => m.dance === dance)
}

/** 构造一条流水的可检索文本(小写),统一覆盖备注、分类、舞种、缴费档位及成员姓名/学号 */
function buildSearchHaystack(tx: Tx): string {
  const parts: string[] = [tx.category]
  if (tx.note) parts.push(tx.note)

  const meta = tx.metadata as { dance?: unknown; group?: unknown }
  if (typeof meta.dance === 'string' && isDance(meta.dance)) {
    parts.push(meta.dance, DANCE_LABEL[meta.dance])
  }
  if (isCourseFeeGroup(meta.group)) {
    parts.push(meta.group, FEE_GROUP_LABEL[meta.group])
  }

  for (const m of feeMembers(tx)) {
    parts.push(m.name, m.sid, m.dance, DANCE_LABEL[m.dance])
  }

  return stripInvisible(parts.join(' ')).toLowerCase()
}

/** 关键词匹配:支持空格分词 AND 检索,忽略大小写与不可见字符 */
export function txMatchesKeyword(tx: Tx, keyword: string): boolean {
  const tokens = stripInvisible(keyword)
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (tokens.length === 0) return true
  const haystack = buildSearchHaystack(tx)
  return tokens.every((tok) => haystack.includes(tok))
}

/** 按关键词、收支类型、分类、舞种与时间范围筛选流水 */
export function filterTxs(txs: readonly Tx[], query: TxFilterQuery): Tx[] {
  const type = query.type && query.type !== 'all' ? query.type : null
  const category = query.category?.trim() || null
  const dance = query.dance ?? null
  const from = query.from && ISO_DATE_RE.test(query.from) ? query.from : null
  const to = query.to && ISO_DATE_RE.test(query.to) ? query.to : null
  const month = !from && !to && query.month ? query.month : null
  const keyword = query.keyword?.trim() ?? ''

  return txs.filter((tx) => {
    if (month && !tx.occurredAt.startsWith(month)) return false
    if (from && tx.occurredAt < from) return false
    if (to && tx.occurredAt > to) return false
    if (type && tx.type !== type) return false
    if (category && tx.category !== category) return false
    if (dance && !txMatchesDance(tx, dance)) return false
    if (keyword && !txMatchesKeyword(tx, keyword)) return false
    return true
  })
}

/** 汇总可选分类:预设分类 ∪ 实际流水里的自定义分类(去重保序) */
export function collectCategories(txs: readonly Tx[], type: TxType | 'all' = 'all'): string[] {
  const seen = new Set<string>()
  const presets =
    type === 'all'
      ? [...CATEGORIES.expense, ...CATEGORIES.income]
      : CATEGORIES[type]
  for (const c of presets) seen.add(c)
  for (const tx of txs) {
    if (type !== 'all' && tx.type !== type) continue
    if (tx.category) seen.add(tx.category)
  }
  return [...seen]
}

export interface ParsedLedgerParams {
  keyword: string
  type: TxType | 'all'
  category: string | null
  dance: Dance | null
  from: string | null
  to: string | null
  /** 显式指定的 scope;未指定时由调用方决定(有筛选默认 all,无筛选默认 month) */
  scope: TimeScope | null
}

/** 从 URLSearchParams 解析流水页筛选态,兼容跨页下钻(如 /ledger?category=课程费用&dance=locking&from=...&to=...) */
export function parseLedgerSearchParams(params: URLSearchParams): ParsedLedgerParams {
  const keyword = params.get('q') ?? ''
  const rawType = params.get('type')
  const type: TxType | 'all' = rawType === 'income' || rawType === 'expense' ? rawType : 'all'
  const category = params.get('category')?.trim() || null
  const rawDance = params.get('dance')?.trim() ?? ''
  const dance: Dance | null = rawDance && isDance(rawDance) ? rawDance : null
  const rawFrom = params.get('from')?.trim() ?? ''
  const from = ISO_DATE_RE.test(rawFrom) ? rawFrom : null
  const rawTo = params.get('to')?.trim() ?? ''
  const to = ISO_DATE_RE.test(rawTo) ? rawTo : null
  const rawScope = params.get('scope')
  const scope: TimeScope | null = rawScope === 'month' || rawScope === 'all' ? rawScope : null

  return { keyword, type, category, dance, from, to, scope }
}

/** 将筛选态序列化回 URLSearchParams,省略空值与默认值保持 URL 整洁 */
export function buildLedgerSearchParams(state: {
  keyword: string
  type: TxType | 'all'
  category: string | null
  dance: Dance | null
  from: string | null
  to: string | null
  scope: TimeScope | null
}): URLSearchParams {
  const next = new URLSearchParams()
  if (state.keyword) next.set('q', state.keyword)
  if (state.type !== 'all') next.set('type', state.type)
  if (state.category) next.set('category', state.category)
  if (state.dance) next.set('dance', state.dance)
  if (state.from) next.set('from', state.from)
  if (state.to) next.set('to', state.to)
  if (state.scope) next.set('scope', state.scope)
  return next
}
