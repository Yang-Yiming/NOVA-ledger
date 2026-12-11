import { describe, expect, it } from 'bun:test'
import {
  buildLedgerSearchParams,
  collectCategories,
  filterTxs,
  hasActiveFilter,
  parseLedgerSearchParams,
} from '../src/core/filter'
import type { Tx } from '../src/core/types'

const SAMPLE_TXS: Tx[] = [
  {
    id: '1',
    type: 'expense',
    amountCents: 45000,
    category: '课程费用',
    note: '周四常规课',
    occurredAt: '2026-10-15',
    metadata: { kind: 'course-expense', dance: 'locking' },
    createdAt: '2026-10-15T12:00:00Z',
  },
  {
    id: '2',
    type: 'income',
    amountCents: 45600,
    category: '缴费收入',
    note: null,
    occurredAt: '2026-09-20',
    metadata: {
      kind: 'course-fee',
      group: 'hypernova',
      members: [{ name: '林小舞', sid: '20240001', dance: 'all' }],
    },
    createdAt: '2026-09-20T09:00:00Z',
  },
  {
    id: '3',
    type: 'income',
    amountCents: 99900,
    category: '缴费收入',
    note: '秋季报名',
    occurredAt: '2026-10-02',
    metadata: {
      kind: 'course-fee',
      group: 'trio',
      members: [
        { name: '张三', sid: '20241001', dance: 'jazz' },
        { name: '李四', sid: '20241002', dance: 'locking' },
        { name: '王五', sid: '20241003', dance: 'popping' },
      ],
    },
    createdAt: '2026-10-02T10:00:00Z',
  },
  {
    id: '4',
    type: 'expense',
    amountCents: 12000,
    category: '定制周边',
    note: '迎新海报印刷',
    occurredAt: '2026-10-18',
    metadata: {},
    createdAt: '2026-10-18T14:00:00Z',
  },
]

describe('filterTxs', () => {
  it('filters by month when no date range is specified', () => {
    const res = filterTxs(SAMPLE_TXS, { month: '2026-10' })
    expect(res.map((t) => t.id)).toEqual(['1', '3', '4'])
  })

  it('matches keyword across note, category, dance label, fee group, member name and sid', () => {
    expect(filterTxs(SAMPLE_TXS, { keyword: '海报' }).map((t) => t.id)).toEqual(['4'])
    expect(filterTxs(SAMPLE_TXS, { keyword: '定制周边' }).map((t) => t.id)).toEqual(['4'])
    expect(filterTxs(SAMPLE_TXS, { keyword: 'Locking' }).map((t) => t.id)).toEqual(['1', '3'])
    expect(filterTxs(SAMPLE_TXS, { keyword: 'HyperNova' }).map((t) => t.id)).toEqual(['2'])
    expect(filterTxs(SAMPLE_TXS, { keyword: '三人抱团' }).map((t) => t.id)).toEqual(['3'])
    expect(filterTxs(SAMPLE_TXS, { keyword: '20240001' }).map((t) => t.id)).toEqual(['2'])
    expect(filterTxs(SAMPLE_TXS, { keyword: '李四 locking' }).map((t) => t.id)).toEqual(['3'])
    expect(filterTxs(SAMPLE_TXS, { keyword: '\u200b张三' }).map((t) => t.id)).toEqual(['3'])
  })

  it('filters by type, category, dance, and date range together', () => {
    const res = filterTxs(SAMPLE_TXS, {
      type: 'expense',
      category: '课程费用',
      dance: 'locking',
      from: '2026-08-01',
      to: '2026-12-31',
    })
    expect(res.map((t) => t.id)).toEqual(['1'])
  })

  it('matches dance filter across both course-expense and course-fee members', () => {
    expect(filterTxs(SAMPLE_TXS, { dance: 'locking' }).map((t) => t.id)).toEqual(['1', '3'])
    expect(filterTxs(SAMPLE_TXS, { dance: 'all' }).map((t) => t.id)).toEqual(['2'])
  })

  it('prefers from/to date range over month filter', () => {
    const res = filterTxs(SAMPLE_TXS, {
      month: '2026-10',
      from: '2026-09-01',
      to: '2026-09-30',
    })
    expect(res.map((t) => t.id)).toEqual(['2'])
  })
})

describe('URL search params & helpers', () => {
  it('parses valid drill-down URL params and ignores invalid values', () => {
    const parsed = parseLedgerSearchParams(
      new URLSearchParams('category=课程费用&dance=locking&from=2026-08-01&to=2026-12-31&type=expense'),
    )
    expect(parsed).toEqual({
      keyword: '',
      type: 'expense',
      category: '课程费用',
      dance: 'locking',
      from: '2026-08-01',
      to: '2026-12-31',
      scope: null,
    })

    const bad = parseLedgerSearchParams(new URLSearchParams('dance=ballet&from=bad&type=other&scope=year'))
    expect(bad).toEqual({
      keyword: '',
      type: 'all',
      category: null,
      dance: null,
      from: null,
      to: null,
      scope: null,
    })
  })

  it('round-trips non-empty search params cleanly', () => {
    const sp = buildLedgerSearchParams({
      keyword: '海报',
      type: 'expense',
      category: '定制周边',
      dance: null,
      from: null,
      to: null,
      scope: 'month',
    })
    expect(sp.get('q')).toBe('海报')
    expect(sp.get('type')).toBe('expense')
    expect(sp.get('category')).toBe('定制周边')
    expect(sp.get('scope')).toBe('month')
  })

  it('collects preset and custom categories deduplicated', () => {
    const cats = collectCategories(SAMPLE_TXS, 'expense')
    expect(cats).toContain('课程费用')
    expect(cats).toContain('定制周边')
    expect(cats).not.toContain('缴费收入')
  })

  it('detects active filters properly', () => {
    expect(hasActiveFilter({})).toBe(false)
    expect(hasActiveFilter({ type: 'all', keyword: '   ' })).toBe(false)
    expect(hasActiveFilter({ dance: 'jazz' })).toBe(true)
    expect(hasActiveFilter({ from: '2026-08-01' })).toBe(true)
  })
})
