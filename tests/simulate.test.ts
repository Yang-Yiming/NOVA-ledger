import { describe, expect, it } from 'bun:test'
import {
  consumeSimItem,
  restoreSimItem,
  simItemToTxInput,
  summarizeSimulation,
  type SimItem,
} from '../src/core/simulate'

const JAZZ_ITEM: SimItem = {
  id: 'sim-jazz',
  type: 'expense',
  category: '课程费用',
  dance: 'jazz',
  unitAmountCents: 45000,
  quantity: 9,
  note: '剩余常规课',
  createdAt: '2026-10-01T10:00:00Z',
}

const SPONSOR_ITEM: SimItem = {
  id: 'sim-sponsor',
  type: 'income',
  category: '活动收入',
  unitAmountCents: 100000,
  quantity: 1,
  note: '专场赞助',
  createdAt: '2026-10-01T11:00:00Z',
}

describe('summarizeSimulation', () => {
  it('computes projected balance and delta from real balance and simulation items', () => {
    const res = summarizeSimulation(500000, [JAZZ_ITEM, SPONSOR_ITEM])
    expect(res.simIncomeCents).toBe(100000)
    expect(res.simExpenseCents).toBe(405000)
    expect(res.deltaCents).toBe(-305000)
    expect(res.projectedBalanceCents).toBe(195000)
    expect(res.totalUnits).toBe(10)
  })
})

describe('simItemToTxInput', () => {
  it('converts a single session from a batch course item without sessions field', () => {
    const tx = simItemToTxInput(JAZZ_ITEM, 'one', '2026-10-12')
    expect(tx).toEqual({
      type: 'expense',
      amountCents: 45000,
      category: '课程费用',
      note: '剩余常规课',
      occurredAt: '2026-10-12',
      metadata: { kind: 'course-expense', dance: 'jazz' },
    })
  })

  it('converts full batch course item with sessions count in metadata', () => {
    const tx = simItemToTxInput(JAZZ_ITEM, 'all', '2026-10-12', '整学期打包')
    expect(tx).toEqual({
      type: 'expense',
      amountCents: 405000,
      category: '课程费用',
      note: '整学期打包',
      occurredAt: '2026-10-12',
      metadata: { kind: 'course-expense', dance: 'jazz', sessions: 9 },
    })
  })
})

describe('consumeSimItem & restoreSimItem (Undo)', () => {
  it('decrements quantity by 1 on promote-one and restores exact snapshot on undo', () => {
    const list = [JAZZ_ITEM, SPONSOR_ITEM]
    const consumed = consumeSimItem(list, 'sim-jazz', 'one')!
    expect(consumed.next.length).toBe(2)
    expect(consumed.next[0].quantity).toBe(8)

    const restored = restoreSimItem(consumed.next, consumed.snapshot, consumed.index)
    expect(restored).toEqual(list)
  })

  it('removes item on promote-all and re-inserts at original position on undo', () => {
    const list = [JAZZ_ITEM, SPONSOR_ITEM]
    const consumed = consumeSimItem(list, 'sim-sponsor', 'all')!
    expect(consumed.next.map((i) => i.id)).toEqual(['sim-jazz'])

    const restored = restoreSimItem(consumed.next, consumed.snapshot, consumed.index)
    expect(restored).toEqual(list)
  })
})
