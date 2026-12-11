import { DANCES } from './fees'
import { buildRoster } from './roster'
import { stripInvisible } from './text'
import type { Tx } from './types'

export type SingleDance = (typeof DANCES)[number]

export function isSingleDance(v: unknown): v is SingleDance {
  return typeof v === 'string' && (DANCES as readonly string[]).includes(v)
}

/** 读取一条课程费用流水的课次数:支持可选 metadata.sessions(合记多节),缺省或非法值按 1 节计 */
export function courseExpenseSessions(tx: Tx): number {
  const raw = (tx.metadata as { sessions?: unknown }).sessions
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1) return raw
  return 1
}

export interface DanceClassStat {
  dance: SingleDance
  /** 已上课次(含多节合记) */
  sessions: number
  /** 课程费用记录条数 */
  txCount: number
  /** 累计课费支出(分) */
  expenseCents: number
  /** 最近一次上课日期 YYYY-MM-DD,无记录时为 null */
  lastDate: string | null
  /** 报名总人数(单报该舞种 + 全舞种) */
  enrolledCount: number
  /** 单报该舞种人数 */
  directEnrolledCount: number
  /** 全舞种报名人数 */
  allDanceEnrolledCount: number
}

export interface DanceClassReport {
  stats: DanceClassStat[]
  totalSessions: number
  totalExpenseCents: number
  /** 区间内分类为「课程费用」但缺少有效 metadata.dance 的支出条数 */
  missingDanceCount: number
}

/**
 * 汇总 [start, end] 内各舞种已上课次、累计课费支出与报名人数。
 * 课次严格依据 metadata: { kind: 'course-expense', dance } 统计,不做模糊备注猜词;
 * 历史漏填 dance 的「课程费用」单独计入 missingDanceCount,由数据体检提示补齐。
 */
export function buildDanceClassReport(txs: readonly Tx[], start: string, end: string): DanceClassReport {
  const roster = buildRoster([...txs], start, end)
  const directCount = new Map<SingleDance, number>()
  let allDanceEnrolledCount = 0

  for (const person of roster) {
    if (person.dances.includes('all')) {
      allDanceEnrolledCount += 1
      continue
    }
    for (const d of person.dances) {
      if (isSingleDance(d)) directCount.set(d, (directCount.get(d) ?? 0) + 1)
    }
  }

  const byDance = new Map<SingleDance, DanceClassStat>()
  for (const dance of DANCES) {
    const direct = directCount.get(dance) ?? 0
    byDance.set(dance, {
      dance,
      sessions: 0,
      txCount: 0,
      expenseCents: 0,
      lastDate: null,
      enrolledCount: direct + allDanceEnrolledCount,
      directEnrolledCount: direct,
      allDanceEnrolledCount,
    })
  }

  let totalSessions = 0
  let totalExpenseCents = 0
  let missingDanceCount = 0

  for (const tx of txs) {
    if (tx.type !== 'expense') continue
    if (tx.occurredAt < start || tx.occurredAt > end) continue

    const meta = tx.metadata as { kind?: unknown; dance?: unknown }
    const cleanedDance = typeof meta.dance === 'string' ? stripInvisible(meta.dance).trim() : ''

    if (meta.kind === 'course-expense' && isSingleDance(cleanedDance)) {
      const stat = byDance.get(cleanedDance)!
      const sessions = courseExpenseSessions(tx)
      stat.sessions += sessions
      stat.txCount += 1
      stat.expenseCents += tx.amountCents
      if (!stat.lastDate || tx.occurredAt > stat.lastDate) stat.lastDate = tx.occurredAt
      totalSessions += sessions
      totalExpenseCents += tx.amountCents
    } else if (stripInvisible(tx.category).trim() === '课程费用') {
      missingDanceCount += 1
    }
  }

  return {
    stats: DANCES.map((d) => byDance.get(d)!),
    totalSessions,
    totalExpenseCents,
    missingDanceCount,
  }
}

export type DanceSessionTargets = Partial<Record<SingleDance, number>>

const TARGETS_KEY = 'nova.dance-target-sessions'

/** 读取各舞种学期目标课次配置(可选,保存在 localStorage) */
export function loadDanceTargets(): DanceSessionTargets {
  try {
    const raw = localStorage.getItem(TARGETS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return {}
    const out: DanceSessionTargets = {}
    for (const d of DANCES) {
      const v = parsed[d]
      if (typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 99) out[d] = v
    }
    return out
  } catch {
    return {}
  }
}

export function saveDanceTargets(targets: DanceSessionTargets): void {
  try {
    localStorage.setItem(TARGETS_KEY, JSON.stringify(targets))
  } catch {
    // 隐私模式或配额受限时静默忽略
  }
}
