import { COURSE_EXPENSE_CENTS, DANCE_LABEL, DANCES } from './fees'
import type { Tx } from './types'

export type ScheduleDance = (typeof DANCES)[number]
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

/** 单条上课时间配置;用数组存储以原生支持同一舞种每周多节与同一晚多舞种 */
export interface ClassScheduleSlot {
  id: string
  dance: ScheduleDance
  /** 0=周日, 1=周一, ..., 6=周六 (与 Date.prototype.getDay 一致) */
  weekday: Weekday
  /** 本地 24 小时制 HH:MM,如 "19:30" */
  startTime: string
  enabled: boolean
}

export interface CourseSuggestion {
  /** 课次去重键:`${classDate}:${dance}`(如 2026-12-10:locking) */
  key: string
  slotId: string
  dance: ScheduleDance
  weekday: Weekday
  startTime: string
  /** 归属课程日期 YYYY-MM-DD(次日凌晨 05:00 前自动回填为前一天) */
  classDate: string
  amountCents: number
  isCrossMidnight: boolean
  /** 如 "周四晚 Locking 课" */
  label: string
}

export const WEEKDAY_LABELS: readonly string[] = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/** 下拉框按周一到周日展示 */
export const WEEKDAY_ORDER: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0]

/** 跨零点归属窗口截止时间:次日凌晨 05:00 */
export const CROSS_MIDNIGHT_CUTOFF_MINUTES = 5 * 60

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/
const SCHEDULE_KEY = 'nova.class-schedule.v1'
const DISMISSED_KEY = 'nova.class-suggest-dismissed.v1'
const DISMISS_TTL_MS = 30 * 24 * 60 * 60 * 1000

export function isScheduleDance(v: unknown): v is ScheduleDance {
  return typeof v === 'string' && (DANCES as readonly string[]).includes(v)
}

export function isWeekday(v: unknown): v is Weekday {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6
}

export function parseStartTimeMinutes(startTime: string): number | null {
  const m = TIME_RE.exec(startTime.trim())
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

export function toLocalISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function suggestionKey(classDate: string, dance: ScheduleDance): string {
  return `${classDate}:${dance}`
}

function timeOfDayLabel(startTime: string): string {
  const hour = Number(startTime.slice(0, 2))
  if (hour >= 18) return '晚'
  if (hour >= 12) return '下午'
  return '上午'
}

/** 判定账本中该课程日期是否已存在对应舞种的课程费用支出 */
export function hasCourseExpenseForDate(
  txs: readonly Tx[],
  classDate: string,
  dance: ScheduleDance,
): boolean {
  return txs.some((tx) => {
    if (tx.type !== 'expense' || tx.occurredAt !== classDate) return false
    const meta = tx.metadata as { kind?: unknown; dance?: unknown }
    return meta?.kind === 'course-expense' && meta?.dance === dance
  })
}

/**
 * 依据当前本地时间、课表配置、已有账本记录与已跳过记录,计算当前命中的课费记账推荐。
 * 窗口:课程开课时间之后 → 次日凌晨 05:00 之前(跨零点时自动将 classDate 回填为前一天)。
 */
export function matchCourseSuggestions(
  slots: readonly ClassScheduleSlot[],
  txs: readonly Tx[],
  now: Date,
  dismissedKeys: ReadonlySet<string>,
): CourseSuggestion[] {
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const todayWeekday = now.getDay()
  const todayDate = toLocalISODate(now)

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const yesterdayWeekday = yesterday.getDay()
  const yesterdayDate = toLocalISODate(yesterday)

  const candidates: { suggestion: CourseSuggestion; elapsedMinutes: number }[] = []
  const seenKeys = new Set<string>()

  for (const slot of slots) {
    if (!slot.enabled) continue
    const startMinutes = parseStartTimeMinutes(slot.startTime)
    if (startMinutes === null) continue

    let classDate: string | null = null
    let isCrossMidnight = false
    let elapsedMinutes = 0

    if (slot.weekday === todayWeekday && nowMinutes >= startMinutes) {
      classDate = todayDate
      isCrossMidnight = false
      elapsedMinutes = nowMinutes - startMinutes
    } else if (nowMinutes < CROSS_MIDNIGHT_CUTOFF_MINUTES && slot.weekday === yesterdayWeekday) {
      classDate = yesterdayDate
      isCrossMidnight = true
      elapsedMinutes = 24 * 60 - startMinutes + nowMinutes
    }

    if (!classDate) continue
    const key = suggestionKey(classDate, slot.dance)
    if (seenKeys.has(key)) continue
    if (dismissedKeys.has(key)) continue
    if (hasCourseExpenseForDate(txs, classDate, slot.dance)) continue

    seenKeys.add(key)
    candidates.push({
      elapsedMinutes,
      suggestion: {
        key,
        slotId: slot.id,
        dance: slot.dance,
        weekday: slot.weekday,
        startTime: slot.startTime,
        classDate,
        amountCents: COURSE_EXPENSE_CENTS[slot.dance],
        isCrossMidnight,
        label: `${WEEKDAY_LABELS[slot.weekday]}${timeOfDayLabel(slot.startTime)} ${DANCE_LABEL[slot.dance]} 课`,
      },
    })
  }

  candidates.sort((a, b) => a.elapsedMinutes - b.elapsedMinutes)
  return candidates.map((c) => c.suggestion)
}

export function loadScheduleSlots(): ClassScheduleSlot[] {
  try {
    const raw = localStorage.getItem(SCHEDULE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return validateSlotArray(parsed) ?? []
  } catch {
    return []
  }
}

export function saveScheduleSlots(slots: readonly ClassScheduleSlot[]): void {
  try {
    localStorage.setItem(SCHEDULE_KEY, JSON.stringify(slots))
  } catch {
    // 隐私模式或配额受限时静默忽略
  }
}

function validateSlotArray(list: unknown[]): ClassScheduleSlot[] | null {
  const out: ClassScheduleSlot[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') return null
    const r = item as Record<string, unknown>
    if (
      !isScheduleDance(r.dance) ||
      !isWeekday(r.weekday) ||
      typeof r.startTime !== 'string' ||
      parseStartTimeMinutes(r.startTime) === null
    ) {
      return null
    }
    out.push({
      id: typeof r.id === 'string' && r.id.trim() ? r.id : crypto.randomUUID(),
      dance: r.dance,
      weekday: r.weekday,
      startTime: r.startTime.trim(),
      enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    })
  }
  return out
}

/** 导出课表配置 JSON(供干事发群里一键复用,不含无意义的本地 id) */
export function exportScheduleConfig(slots: readonly ClassScheduleSlot[]): string {
  return JSON.stringify({
    v: 1,
    slots: slots.map(({ dance, weekday, startTime, enabled }) => ({
      dance,
      weekday,
      startTime,
      enabled,
    })),
  })
}

/** 导入课表配置 JSON,严格校验每一项字段 */
export function importScheduleConfig(raw: string): {
  slots: ClassScheduleSlot[]
  error: string | null
} {
  try {
    const parsed = JSON.parse(raw.trim()) as unknown
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { slots?: unknown }).slots)
        ? (parsed as { slots: unknown[] }).slots
        : null
    if (!list) return { slots: [], error: '配置格式无效,请粘贴从「复制配置」导出的内容' }
    const validated = validateSlotArray(list)
    if (!validated) return { slots: [], error: '部分课表项格式不合法(舞种、星期或时间有误)' }
    return {
      slots: validated.map((s) => ({ ...s, id: crypto.randomUUID() })),
      error: null,
    }
  } catch {
    return { slots: [], error: 'JSON 解析失败,请检查粘贴内容是否完整' }
  }
}

export function loadDismissedSuggestions(now = new Date()): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY)
    if (!raw) return new Set()
    const map = JSON.parse(raw) as Record<string, unknown>
    if (!map || typeof map !== 'object') return new Set()
    const cutoff = now.getTime() - DISMISS_TTL_MS
    const out = new Set<string>()
    for (const [key, ts] of Object.entries(map)) {
      if (typeof ts === 'number' && ts >= cutoff) out.add(key)
    }
    return out
  } catch {
    return new Set()
  }
}

export function dismissSuggestion(key: string, now = new Date()): Set<string> {
  const cutoff = now.getTime() - DISMISS_TTL_MS
  const nextMap: Record<string, number> = {}
  try {
    const raw = localStorage.getItem(DISMISSED_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (parsed && typeof parsed === 'object') {
        for (const [k, ts] of Object.entries(parsed)) {
          if (typeof ts === 'number' && ts >= cutoff) nextMap[k] = ts
        }
      }
    }
    nextMap[key] = now.getTime()
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(nextMap))
  } catch {
    nextMap[key] = now.getTime()
  }
  return new Set(Object.keys(nextMap))
}
