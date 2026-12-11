import { describe, expect, it } from 'bun:test'
import {
  exportScheduleConfig,
  importScheduleConfig,
  matchCourseSuggestions,
  type ClassScheduleSlot,
} from '../src/core/schedule'
import type { Tx } from '../src/core/types'

const SLOTS: ClassScheduleSlot[] = [
  { id: 's1', dance: 'locking', weekday: 4, startTime: '19:30', enabled: true },
  { id: 's2', dance: 'jazz', weekday: 4, startTime: '20:30', enabled: true },
  { id: 's3', dance: 'locking', weekday: 1, startTime: '19:00', enabled: true },
  { id: 's4', dance: 'hiphop', weekday: 4, startTime: '18:00', enabled: false },
]

describe('matchCourseSuggestions', () => {
  it('does not match before class start time', () => {
    // 2026-12-10 is Thursday
    const before = new Date(2026, 11, 10, 19, 0)
    expect(matchCourseSuggestions(SLOTS, [], before, new Set())).toEqual([])
  })

  it('matches same-day classes after start time and ignores disabled slots', () => {
    const thursdayNight = new Date(2026, 11, 10, 21, 0)
    const res = matchCourseSuggestions(SLOTS, [], thursdayNight, new Set())
    expect(res.map((s) => s.dance)).toEqual(['jazz', 'locking'])
    expect(res[0].classDate).toBe('2026-12-10')
    expect(res[0].isCrossMidnight).toBe(false)
    expect(res[1].label).toBe('周四晚 Locking 课')
  })

  it('backfills classDate to previous day across midnight before 05:00', () => {
    // 2026-12-11 01:30 is Friday early morning -> Thursday 2026-12-10
    const fridayEarly = new Date(2026, 11, 11, 1, 30)
    const res = matchCourseSuggestions(SLOTS, [], fridayEarly, new Set())
    expect(res.length).toBe(2)
    expect(res[0].classDate).toBe('2026-12-10')
    expect(res[0].isCrossMidnight).toBe(true)
    expect(res[1].key).toBe('2026-12-10:locking')
  })

  it('stops recommending after 05:00 next morning', () => {
    const fridayMorning = new Date(2026, 11, 11, 5, 0)
    expect(matchCourseSuggestions(SLOTS, [], fridayMorning, new Set())).toEqual([])
  })

  it('deduplicates already recorded course-expense and dismissed keys', () => {
    const fridayEarly = new Date(2026, 11, 11, 1, 30)
    const existingTx: Tx = {
      id: 't1',
      type: 'expense',
      amountCents: 45000,
      category: '课程费用',
      note: null,
      occurredAt: '2026-12-10',
      metadata: { kind: 'course-expense', dance: 'locking' },
      createdAt: '2026-12-10T22:00:00Z',
    }
    const res = matchCourseSuggestions(SLOTS, [existingTx], fridayEarly, new Set(['2026-12-10:jazz']))
    expect(res).toEqual([])
  })

  it('supports same dance multiple days per week', () => {
    // 2026-12-07 is Monday
    const mondayNight = new Date(2026, 11, 7, 20, 0)
    const res = matchCourseSuggestions(SLOTS, [], mondayNight, new Set())
    expect(res.map((s) => s.key)).toEqual(['2026-12-07:locking'])
  })
})

describe('schedule config export/import', () => {
  it('round-trips schedule slots cleanly', () => {
    const json = exportScheduleConfig(SLOTS)
    const imported = importScheduleConfig(json)
    expect(imported.error).toBeNull()
    expect(imported.slots.length).toBe(SLOTS.length)
    expect(imported.slots.map(({ dance, weekday, startTime, enabled }) => ({ dance, weekday, startTime, enabled }))).toEqual(
      SLOTS.map(({ dance, weekday, startTime, enabled }) => ({ dance, weekday, startTime, enabled })),
    )
  })

  it('rejects malformed config payloads', () => {
    expect(importScheduleConfig('not-json').error).not.toBeNull()
    expect(importScheduleConfig('{"v":1,"slots":[{"dance":"ballet","weekday":1,"startTime":"19:00"}]}').error).not.toBeNull()
    expect(importScheduleConfig('{"v":1,"slots":[{"dance":"locking","weekday":9,"startTime":"19:00"}]}').error).not.toBeNull()
    expect(importScheduleConfig('{"v":1,"slots":[{"dance":"locking","weekday":1,"startTime":"25:99"}]}').error).not.toBeNull()
  })
})
