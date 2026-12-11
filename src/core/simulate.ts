import { DANCES } from './fees'
import { stripInvisible } from './text'
import type { TxInput, TxType } from './types'

export type SimDance = (typeof DANCES)[number]

/** 一条结余推演模拟项(持久化在 localStorage,不触碰真实账本) */
export interface SimItem {
  id: string
  type: TxType
  category: string
  /** 课程费用项记录舞种,转正时自动带入 metadata */
  dance?: SimDance
  /** 单笔金额(分),正整数 */
  unitAmountCents: number
  /** 数量(正整数,如 Jazz × 9) */
  quantity: number
  note: string
  createdAt: string
}

export interface SimulationSummary {
  realBalanceCents: number
  simIncomeCents: number
  simExpenseCents: number
  deltaCents: number
  projectedBalanceCents: number
  totalUnits: number
}

export function simItemTotalCents(item: SimItem): number {
  return item.unitAmountCents * item.quantity
}

/** 以真实结余为基准,汇总所有模拟项带来的变动与预计期末结余 */
export function summarizeSimulation(
  realBalanceCents: number,
  items: readonly SimItem[],
): SimulationSummary {
  let simIncomeCents = 0
  let simExpenseCents = 0
  let totalUnits = 0

  for (const item of items) {
    const total = simItemTotalCents(item)
    totalUnits += item.quantity
    if (item.type === 'income') simIncomeCents += total
    else simExpenseCents += total
  }

  const deltaCents = simIncomeCents - simExpenseCents
  return {
    realBalanceCents,
    simIncomeCents,
    simExpenseCents,
    deltaCents,
    projectedBalanceCents: realBalanceCents + deltaCents,
    totalUnits,
  }
}

export type PromoteMode = 'one' | 'all'

/** 将一条模拟项转为可写入真实账本的 TxInput(支持转正 1 笔或整项转正) */
export function simItemToTxInput(
  item: SimItem,
  mode: PromoteMode,
  occurredAt: string,
  noteOverride?: string,
): TxInput {
  const qty = mode === 'one' ? 1 : item.quantity
  const amountCents = item.unitAmountCents * qty
  const cleanedNote = stripInvisible(noteOverride ?? item.note).trim()
  let metadata: Record<string, unknown> = {}

  if (item.type === 'expense' && item.dance) {
    metadata =
      qty > 1
        ? { kind: 'course-expense', dance: item.dance, sessions: qty }
        : { kind: 'course-expense', dance: item.dance }
  }

  return {
    type: item.type,
    amountCents,
    category: stripInvisible(item.category).trim() || '其他',
    note: cleanedNote || null,
    occurredAt,
    metadata,
  }
}

export interface ConsumedSimResult {
  next: SimItem[]
  /** 转正前的完整快照,供 Undo 无损还原 */
  snapshot: SimItem
  /** 原列表位置 */
  index: number
}

/** 核销模拟项:mode === 'one' 且数量 > 1 时仅数量 -1;否则移出推演清单 */
export function consumeSimItem(
  items: readonly SimItem[],
  id: string,
  mode: PromoteMode,
): ConsumedSimResult | null {
  const index = items.findIndex((i) => i.id === id)
  if (index < 0) return null
  const target = items[index]
  const snapshot: SimItem = { ...target }

  if (mode === 'one' && target.quantity > 1) {
    const next = items.map((item, i) =>
      i === index ? { ...item, quantity: item.quantity - 1 } : item,
    )
    return { next, snapshot, index }
  }

  const next = items.filter((_, i) => i !== index)
  return { next, snapshot, index }
}

/** 撤销转正:把刚核销的模拟项按原数量与原位置还原回推演清单 */
export function restoreSimItem(
  items: readonly SimItem[],
  snapshot: SimItem,
  index: number,
): SimItem[] {
  const existingIndex = items.findIndex((i) => i.id === snapshot.id)
  if (existingIndex >= 0) {
    return items.map((item, i) => (i === existingIndex ? { ...snapshot } : item))
  }
  const next = [...items]
  const pos = Math.max(0, Math.min(index, next.length))
  next.splice(pos, 0, { ...snapshot })
  return next
}

const STORAGE_KEY = 'nova.simulation-draft.v1'

function isSimDance(v: unknown): v is SimDance {
  return typeof v === 'string' && (DANCES as readonly string[]).includes(v)
}

export function loadSimItems(): SimItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: SimItem[] = []
    for (const row of parsed) {
      if (!row || typeof row !== 'object') continue
      const r = row as Record<string, unknown>
      if (
        typeof r.id !== 'string' ||
        (r.type !== 'income' && r.type !== 'expense') ||
        typeof r.category !== 'string' ||
        typeof r.unitAmountCents !== 'number' ||
        !Number.isInteger(r.unitAmountCents) ||
        r.unitAmountCents <= 0 ||
        typeof r.quantity !== 'number' ||
        !Number.isInteger(r.quantity) ||
        r.quantity <= 0
      ) {
        continue
      }
      out.push({
        id: r.id,
        type: r.type,
        category: r.category,
        ...(isSimDance(r.dance) ? { dance: r.dance } : {}),
        unitAmountCents: r.unitAmountCents,
        quantity: r.quantity,
        note: typeof r.note === 'string' ? r.note : '',
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
      })
    }
    return out
  } catch {
    return []
  }
}

export function saveSimItems(items: readonly SimItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
  } catch {
    // 隐私模式或存储受限时静默忽略
  }
}
