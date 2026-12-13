import { describe, expect, it } from 'bun:test'
import { buildDanceClassReport, courseExpenseSessions } from '../src/core/classes'
import { scanLedger } from '../src/core/doctor'
import { txToDraft } from '../src/core/draft'
import { txDigest } from '../src/core/stats'
import type { Tx } from '../src/core/types'

const SAMPLE_TXS: Tx[] = [
  {
    id: 'c1',
    type: 'expense',
    amountCents: 45000,
    category: '课程费用',
    note: null,
    occurredAt: '2026-09-10',
    metadata: { kind: 'course-expense', dance: 'locking' },
    createdAt: '2026-09-10T14:00:00Z',
  },
  {
    id: 'c2',
    type: 'expense',
    amountCents: 90000,
    category: '课程费用',
    note: '含补课共两节',
    occurredAt: '2026-09-24',
    metadata: { kind: 'course-expense', dance: 'locking', sessions: 2 },
    createdAt: '2026-09-24T14:00:00Z',
  },
  {
    id: 'c3',
    type: 'expense',
    amountCents: 45000,
    category: '课程费用',
    note: '手录漏选舞种',
    occurredAt: '2026-10-01',
    metadata: {},
    createdAt: '2026-10-01T14:00:00Z',
  },
  {
    id: 'c4',
    type: 'expense',
    amountCents: 40000,
    category: '课程费用',
    note: '上学期记录',
    occurredAt: '2026-05-01',
    metadata: { kind: 'course-expense', dance: 'popping' },
    createdAt: '2026-05-01T14:00:00Z',
  },
  {
    id: 'f1',
    type: 'income',
    amountCents: 45600,
    category: '缴费收入',
    note: null,
    occurredAt: '2026-09-02',
    metadata: {
      kind: 'course-fee',
      group: 'hypernova',
      members: [{ name: '全舞种同学', sid: '20240001', dance: 'all' }],
    },
    createdAt: '2026-09-02T10:00:00Z',
  },
  {
    id: 'f2',
    type: 'income',
    amountCents: 39800,
    category: '缴费收入',
    note: null,
    occurredAt: '2026-09-03',
    metadata: {
      kind: 'course-fee',
      group: 'single',
      members: [{ name: '单报同学', sid: '20240002', dance: 'locking' }],
    },
    createdAt: '2026-09-03T10:00:00Z',
  },
]

describe('buildDanceClassReport', () => {
  it('aggregates sessions (including multi-session), expenses, lastDate, enrolled counts, and missingDanceCount', () => {
    const report = buildDanceClassReport(SAMPLE_TXS, '2026-08-01', '2026-12-31')
    expect(report.totalSessions).toBe(3)
    expect(report.totalExpenseCents).toBe(135000)
    expect(report.missingDanceCount).toBe(1)

    const locking = report.stats.find((s) => s.dance === 'locking')!
    expect(locking.sessions).toBe(3)
    expect(locking.txCount).toBe(2)
    expect(locking.expenseCents).toBe(135000)
    expect(locking.lastDate).toBe('2026-09-24')
    expect(locking.directEnrolledCount).toBe(1)
    expect(locking.allDanceEnrolledCount).toBe(1)
    expect(locking.enrolledCount).toBe(2)

    const popping = report.stats.find((s) => s.dance === 'popping')!
    expect(popping.sessions).toBe(0)
    expect(popping.lastDate).toBeNull()
    expect(popping.enrolledCount).toBe(1)
  })

  it('defaults sessions to 1 when metadata.sessions is absent or invalid', () => {
    expect(courseExpenseSessions(SAMPLE_TXS[0])).toBe(1)
    expect(courseExpenseSessions(SAMPLE_TXS[1])).toBe(2)
  })
})

describe('doctor missing-dance & draft/digest sessions', () => {
  it('flags course expense missing dance in scanLedger', () => {
    const report = scanLedger(SAMPLE_TXS)
    const missing = report.issues.filter((i) => i.kind === 'missing-dance')
    expect(missing.length).toBe(1)
    expect(missing[0].txId).toBe('c3')
    expect(missing[0].severity).toBe('warn')
  })

  it('preserves sessions in txToDraft and formats it in txDigest', () => {
    const draft = txToDraft(SAMPLE_TXS[1])
    expect(draft.expenseMode).toBe('course')
    expect(draft.expenseDance).toBe('locking')
    expect(draft.expenseSessions).toBe(2)

    const digest = txDigest(SAMPLE_TXS[1])
    expect(digest.subtitle).toContain('Locking')
    expect(digest.subtitle).toContain('2 节')
  })
})
