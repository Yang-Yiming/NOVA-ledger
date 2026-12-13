import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { CATEGORIES, TYPE_LABEL } from '../core/categories'
import { COURSE_EXPENSE_CENTS, DANCE_LABEL, DANCES, feeYuan } from '../core/fees'
import { centsToYuan, signedYuan, todayISO, yuanToCents } from '../core/format'
import {
  consumeSimItem,
  loadSimItems,
  restoreSimItem,
  saveSimItems,
  simItemToTxInput,
  simItemTotalCents,
  summarizeSimulation,
  type PromoteMode,
  type SimDance,
  type SimItem,
} from '../core/simulate'
import { summarize } from '../core/stats'
import { stripInvisible } from '../core/text'
import type { TxType } from '../core/types'
import { useLedger } from '../state/ledger'

const QUICK_QTYS = [1, 2, 4, 8, 9] as const

interface PromoteModalState {
  item: SimItem
  mode: PromoteMode
  date: string
  note: string
}

interface UndoToastState {
  txId: string
  snapshot: SimItem
  index: number
  label: string
}

export function SimulatePage() {
  const { txs, addTx, deleteTx } = useLedger()
  const navigate = useNavigate()

  const [items, setItems] = useState<SimItem[]>(loadSimItems)
  const [addTab, setAddTab] = useState<'course' | 'custom'>('course')

  // 批量课费表单
  const [courseDance, setCourseDance] = useState<SimDance>('jazz')
  const [courseQty, setCourseQty] = useState(4)
  const [courseAmount, setCourseAmount] = useState(() => feeYuan(COURSE_EXPENSE_CENTS.jazz))
  const [courseNote, setCourseNote] = useState('')

  // 自定义虚拟收支表单
  const [customType, setCustomType] = useState<TxType>('expense')
  const [customCategory, setCustomCategory] = useState<string>('物料')
  const [customCategoryInput, setCustomCategoryInput] = useState('')
  const [customAmount, setCustomAmount] = useState('')
  const [customQty, setCustomQty] = useState(1)
  const [customNote, setCustomNote] = useState('')

  // 清空二次确认
  const [confirmClear, setConfirmClear] = useState(false)

  // 转正二次确认弹窗
  const [promoting, setPromoting] = useState<PromoteModalState | null>(null)
  const [promoteBusy, setPromoteBusy] = useState(false)
  const [promoteError, setPromoteError] = useState<string | null>(null)
  const promoteBusyRef = useRef(false)

  // 转正成功后的撤销提示条
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null)
  const [undoBusy, setUndoBusy] = useState(false)
  const [flashMessage, setFlashMessage] = useState<string | null>(null)

  function updateItems(updater: (prev: SimItem[]) => SimItem[]) {
    setItems((prev) => {
      const next = updater(prev)
      saveSimItems(next)
      return next
    })
  }

  useEffect(() => {
    if (!undoToast) return
    const timer = window.setTimeout(() => setUndoToast(null), 10000)
    return () => window.clearTimeout(timer)
  }, [undoToast])

  useEffect(() => {
    if (!flashMessage) return
    const timer = window.setTimeout(() => setFlashMessage(null), 2600)
    return () => window.clearTimeout(timer)
  }, [flashMessage])

  // 弹窗打开时锁住背景滚动
  useEffect(() => {
    if (!promoting) return
    const { body } = document
    const scrollY = window.scrollY
    const prev = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
    }
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'
    return () => {
      body.style.overflow = prev.overflow
      body.style.position = prev.position
      body.style.top = prev.top
      body.style.width = prev.width
      window.scrollTo(0, scrollY)
    }
  }, [promoting])

  const realBalanceCents = useMemo(() => (txs ? summarize(txs).balanceCents : null), [txs])
  const simSummary = useMemo(
    () => (realBalanceCents !== null ? summarizeSimulation(realBalanceCents, items) : null),
    [realBalanceCents, items],
  )

  const courseUnitCents = yuanToCents(courseAmount)
  const courseCanAdd = courseUnitCents !== null && courseUnitCents > 0 && courseQty >= 1

  const customUnitCents = yuanToCents(customAmount)
  const finalCustomCategory = stripInvisible(customCategoryInput).trim() || customCategory
  const customCanAdd =
    customUnitCents !== null && customUnitCents > 0 && customQty >= 1 && finalCustomCategory !== ''

  function selectCourseDance(d: SimDance) {
    setCourseDance(d)
    setCourseAmount(feeYuan(COURSE_EXPENSE_CENTS[d]))
  }

  function addCourseSimItem() {
    if (!courseCanAdd || courseUnitCents === null) return
    const item: SimItem = {
      id: crypto.randomUUID(),
      type: 'expense',
      category: '课程费用',
      dance: courseDance,
      unitAmountCents: courseUnitCents,
      quantity: courseQty,
      note: stripInvisible(courseNote).trim(),
      createdAt: new Date().toISOString(),
    }
    updateItems((prev) => [item, ...prev])
    setCourseNote('')
  }

  function addCustomSimItem() {
    if (!customCanAdd || customUnitCents === null) return
    const item: SimItem = {
      id: crypto.randomUUID(),
      type: customType,
      category: finalCustomCategory,
      unitAmountCents: customUnitCents,
      quantity: customQty,
      note: stripInvisible(customNote).trim(),
      createdAt: new Date().toISOString(),
    }
    updateItems((prev) => [item, ...prev])
    setCustomAmount('')
    setCustomQty(1)
    setCustomNote('')
    setCustomCategoryInput('')
  }

  function adjustQty(id: string, delta: number) {
    updateItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, quantity: Math.max(1, Math.min(99, item.quantity + delta)) } : item,
      ),
    )
  }

  function removeItem(id: string) {
    updateItems((prev) => prev.filter((item) => item.id !== id))
  }

  function clearAll() {
    updateItems(() => [])
    setConfirmClear(false)
  }

  function openPromote(item: SimItem, mode: PromoteMode) {
    setPromoting({
      item,
      mode,
      date: todayISO(),
      note: item.note,
    })
    setPromoteError(null)
  }

  function closePromote() {
    if (promoteBusyRef.current) return
    setPromoting(null)
    setPromoteError(null)
  }

  async function confirmPromote() {
    if (!promoting || promoteBusyRef.current) return
    const { item, mode, date, note } = promoting
    const txInput = simItemToTxInput(item, mode, date || todayISO(), note)
    promoteBusyRef.current = true
    setPromoteBusy(true)
    setPromoteError(null)
    try {
      const created = await addTx(txInput)
      const consumed = consumeSimItem(items, item.id, mode)
      if (consumed) {
        saveSimItems(consumed.next)
        setItems(consumed.next)
        const title = item.dance ? `${DANCE_LABEL[item.dance]} 课程费用` : item.category
        const sign = txInput.type === 'income' ? '+' : '-'
        setUndoToast({
          txId: created.id,
          snapshot: consumed.snapshot,
          index: consumed.index,
          label: `已入账:${title} ${sign}¥${centsToYuan(txInput.amountCents)}`,
        })
      }
      promoteBusyRef.current = false
      setPromoteBusy(false)
      setPromoting(null)
    } catch (err) {
      promoteBusyRef.current = false
      setPromoteBusy(false)
      setPromoteError(err instanceof Error ? err.message : String(err))
    }
  }

  async function handleUndo() {
    if (!undoToast || undoBusy) return
    setUndoBusy(true)
    try {
      await deleteTx(undoToast.txId)
      updateItems((prev) => restoreSimItem(prev, undoToast.snapshot, undoToast.index))
      setUndoToast(null)
      setFlashMessage('已撤回真实记录并还原回推演清单')
    } catch (err) {
      setFlashMessage(`撤销失败:${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setUndoBusy(false)
    }
  }

  return (
    <div className="page-enter space-y-5">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate('/more')}
          className="text-sm text-slate-400 transition-colors hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
        >
          ‹ 更多
        </button>
        <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-600 ring-1 ring-indigo-200/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800/60">
          草稿仅存本机 · 不影响账本
        </span>
      </div>

      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">结余推演</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          以当前真实结余为基准,模拟添加后续课费与收支预算,实时测算期末结余。
        </p>
      </div>

      {/* 基准与预计结余 Hero 卡 */}
      <section className="relative overflow-hidden rounded-3xl bg-slate-900 p-6 text-white dark:ring-1 dark:ring-slate-800">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-indigo-500/20 blur-[80px]"
        />
        <div className="relative flex items-baseline justify-between gap-2">
          <p className="text-xs text-white/50">预计期末结余</p>
          <p className="text-xs tabular-nums text-white/55">
            真实结余{' '}
            <span className="font-medium text-white/90">
              {realBalanceCents !== null ? `¥${centsToYuan(realBalanceCents)}` : '…'}
            </span>
          </p>
        </div>

        {simSummary === null ? (
          <div className="relative mt-2 h-9 w-40 animate-pulse rounded-lg bg-white/10" />
        ) : (
          <>
            <p
              className={`relative mt-1 text-3xl font-semibold tracking-tight tabular-nums ${
                simSummary.projectedBalanceCents < 0 ? 'text-rose-400' : 'text-white'
              }`}
            >
              ¥{centsToYuan(simSummary.projectedBalanceCents)}
            </p>
            <div className="relative mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <div>
                <p className="text-xs text-white/40">模拟收入</p>
                <p className="mt-0.5 font-medium text-emerald-400 tabular-nums">
                  +{centsToYuan(simSummary.simIncomeCents)}
                </p>
              </div>
              <div>
                <p className="text-xs text-white/40">模拟支出</p>
                <p className="mt-0.5 font-medium text-rose-400 tabular-nums">
                  -{centsToYuan(simSummary.simExpenseCents)}
                </p>
              </div>
              <div>
                <p className="text-xs text-white/40">总变动</p>
                <p
                  className={`mt-0.5 font-medium tabular-nums ${
                    simSummary.deltaCents > 0
                      ? 'text-emerald-400'
                      : simSummary.deltaCents < 0
                        ? 'text-rose-400'
                        : 'text-white/60'
                  }`}
                >
                  {signedYuan(simSummary.deltaCents)}
                </p>
              </div>
            </div>
          </>
        )}
      </section>

      {/* 快速添加模拟项 */}
      <section className="space-y-4 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium text-slate-400 dark:text-slate-500">添加模拟项</h2>
          <div className="inline-flex rounded-full bg-slate-100 p-0.5 text-xs font-medium dark:bg-slate-800">
            {([['course', '批量课费'], ['custom', '自定义收支']] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setAddTab(key)}
                className={`rounded-full px-3 py-1 transition-all ${
                  addTab === key
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {addTab === 'course' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {DANCES.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => selectCourseDance(d)}
                  className={`rounded-xl px-3 py-2 text-xs transition-all ${
                    courseDance === d
                      ? 'bg-rose-50 font-semibold text-rose-700 ring-2 ring-rose-500 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-400'
                      : 'bg-slate-50 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-800/60 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-800'
                  }`}
                >
                  {DANCE_LABEL[d]} · ¥{feeYuan(COURSE_EXPENSE_CENTS[d])}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-xs text-slate-400 dark:text-slate-500">单节课时费(元)</span>
                <input
                  value={courseAmount}
                  onChange={(e) => setCourseAmount(e.target.value)}
                  inputMode="decimal"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:border-indigo-400"
                />
              </label>
              <div className="space-y-1">
                <span className="text-xs text-slate-400 dark:text-slate-500">模拟节数</span>
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800/70">
                  <button
                    type="button"
                    disabled={courseQty <= 1}
                    onClick={() => setCourseQty((q) => Math.max(1, q - 1))}
                    className="rounded-lg px-2.5 py-0.5 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    −
                  </button>
                  <span className="text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                    {courseQty} 节
                  </span>
                  <button
                    type="button"
                    disabled={courseQty >= 99}
                    onClick={() => setCourseQty((q) => Math.min(99, q + 1))}
                    className="rounded-lg px-2.5 py-0.5 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-400 dark:text-slate-500">快捷数量:</span>
              {QUICK_QTYS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setCourseQty(q)}
                  className={`rounded-full px-2.5 py-0.5 text-xs tabular-nums transition-colors ${
                    courseQty === q
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  ×{q}
                </button>
              ))}
            </div>

            <input
              value={courseNote}
              onChange={(e) => setCourseNote(stripInvisible(e.target.value))}
              placeholder="备注(可选,如 剩余常规课)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
            />

            <button
              type="button"
              disabled={!courseCanAdd}
              onClick={addCourseSimItem}
              className="w-full rounded-2xl bg-slate-900 py-3 text-sm font-semibold text-white transition-all hover:bg-slate-800 active:scale-[0.99] disabled:opacity-30 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              加入推演 · {DANCE_LABEL[courseDance]} × {courseQty}
              {courseCanAdd && courseUnitCents !== null
                ? `（-¥${centsToYuan(courseUnitCents * courseQty)}）`
                : ''}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {(['expense', 'income'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setCustomType(t)
                    setCustomCategory(CATEGORIES[t][0])
                  }}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-all ${
                    customType === t
                      ? t === 'expense'
                        ? 'bg-rose-600 text-white shadow-xs dark:bg-rose-500'
                        : 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-500'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES[customType].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setCustomCategory(c)
                    setCustomCategoryInput('')
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    !customCategoryInput.trim() && customCategory === c
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>

            <input
              value={customCategoryInput}
              onChange={(e) => setCustomCategoryInput(stripInvisible(e.target.value))}
              placeholder="自定义分类(可选)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
            />

            <div className="grid grid-cols-[1fr_7.5rem] gap-2.5">
              <input
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                inputMode="decimal"
                placeholder="单笔金额(元)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
              />
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-800/70">
                <button
                  type="button"
                  disabled={customQty <= 1}
                  onClick={() => setCustomQty((q) => Math.max(1, q - 1))}
                  className="px-1.5 py-1 text-sm text-slate-500 disabled:opacity-30 dark:text-slate-400"
                >
                  −
                </button>
                <span className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">×{customQty}</span>
                <button
                  type="button"
                  disabled={customQty >= 99}
                  onClick={() => setCustomQty((q) => Math.min(99, q + 1))}
                  className="px-1.5 py-1 text-sm text-slate-500 disabled:opacity-30 dark:text-slate-400"
                >
                  +
                </button>
              </div>
            </div>

            <input
              value={customNote}
              onChange={(e) => setCustomNote(stripInvisible(e.target.value))}
              placeholder="备注(可选,如 演出场地押金 / 专场赞助)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
            />

            <button
              type="button"
              disabled={!customCanAdd}
              onClick={addCustomSimItem}
              className="w-full rounded-2xl bg-slate-900 py-3 text-sm font-semibold text-white transition-all hover:bg-slate-800 active:scale-[0.99] disabled:opacity-30 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              加入推演
              {customCanAdd && customUnitCents !== null
                ? `（${customType === 'income' ? '+' : '-'}¥${centsToYuan(customUnitCents * customQty)}）`
                : ''}
            </button>
          </div>
        )}
      </section>

      {/* 模拟清单 */}
      <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 pb-2.5 pt-4 dark:border-slate-800">
          <h2 className="text-xs font-medium text-slate-400 dark:text-slate-500">
            推演清单 · {items.length} 项
          </h2>
          {items.length > 0 &&
            (confirmClear ? (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={clearAll}
                  className="font-medium text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300"
                >
                  确认清空
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-xs font-medium text-slate-400 transition-colors hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400"
              >
                清空草稿
              </button>
            ))}
        </div>

        {items.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-slate-400 dark:text-slate-500">还没有模拟条目</p>
            <p className="mt-1 text-xs text-slate-400/80 dark:text-slate-600">
              从上方添加剩余课费或活动预算,随时测算期末余额
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((item) => {
              const total = simItemTotalCents(item)
              return (
                <li key={item.id} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{item.category}</span>
                        {item.dance && (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                            {DANCE_LABEL[item.dance]}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs tabular-nums text-slate-400 dark:text-slate-500">
                        ¥{centsToYuan(item.unitAmountCents)} × {item.quantity}
                        {item.note ? ` · ${item.note}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-sm font-semibold tabular-nums ${
                        item.type === 'income'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {item.type === 'income' ? '+' : '-'}¥{centsToYuan(total)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center rounded-full bg-slate-100 text-xs dark:bg-slate-800">
                        <button
                          type="button"
                          disabled={item.quantity <= 1}
                          onClick={() => adjustQty(item.id, -1)}
                          className="rounded-full px-2 py-0.5 text-slate-600 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          −
                        </button>
                        <span className="min-w-7 text-center font-medium tabular-nums text-slate-700 dark:text-slate-200">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={item.quantity >= 99}
                          onClick={() => adjustQty(item.id, 1)}
                          className="rounded-full px-2 py-0.5 text-slate-600 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        className="text-xs text-slate-400 transition-colors hover:text-rose-500 dark:text-slate-500 dark:hover:text-rose-400"
                      >
                        移除
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {item.quantity > 1 ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openPromote(item, 'one')}
                            className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                          >
                            转正 1 笔
                          </button>
                          <button
                            type="button"
                            onClick={() => openPromote(item, 'all')}
                            className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200 transition-colors hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
                          >
                            全部转正
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openPromote(item, 'all')}
                          className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                        >
                          转正入账
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* 转正二次确认弹窗 */}
      {promoting &&
        createPortal(
          <div
            className="animate-fade fixed inset-0 z-40 flex items-end justify-center bg-slate-950/50 backdrop-blur-sm dark:bg-black/70 md:items-center"
            onClick={closePromote}
          >
            <div
              className="animate-sheet w-full max-w-md rounded-t-3xl bg-white p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl dark:bg-slate-900 dark:ring-1 dark:ring-slate-800 md:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">确认转为真实记录</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                核对信息无误后将写入真实账本;若误操作可在提交后通过提示条一键撤销。
              </p>

              <div className="mt-4 space-y-2 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100 dark:bg-slate-800/60 dark:ring-slate-800">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-slate-400 dark:text-slate-500">收支类型</span>
                  <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    {TYPE_LABEL[promoting.item.type]}
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-slate-400 dark:text-slate-500">分类 / 舞种</span>
                  <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    {promoting.item.category}
                    {promoting.item.dance ? ` · ${DANCE_LABEL[promoting.item.dance]}` : ''}
                    {promoting.mode === 'all' && promoting.item.quantity > 1
                      ? ` (${promoting.item.quantity} 笔)`
                      : ''}
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-slate-400 dark:text-slate-500">入账金额</span>
                  <span
                    className={`text-lg font-bold tabular-nums ${
                      promoting.item.type === 'income'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {promoting.item.type === 'income' ? '+' : '-'}¥
                    {centsToYuan(
                      promoting.item.unitAmountCents *
                        (promoting.mode === 'one' ? 1 : promoting.item.quantity),
                    )}
                  </span>
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                <label className="block space-y-1">
                  <span className="text-xs text-slate-400 dark:text-slate-500">业务日期</span>
                  <input
                    type="date"
                    value={promoting.date}
                    onChange={(e) =>
                      setPromoting((p) => (p ? { ...p, date: e.target.value } : null))
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:border-indigo-400"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-slate-400 dark:text-slate-500">备注</span>
                  <input
                    value={promoting.note}
                    onChange={(e) =>
                      setPromoting((p) =>
                        p ? { ...p, note: stripInvisible(e.target.value) } : null,
                      )
                    }
                    placeholder="备注(可选)"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
                  />
                </label>
              </div>

              {promoteError && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{promoteError}</p>}

              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  disabled={promoteBusy}
                  onClick={closePromote}
                  className="flex-1 rounded-xl bg-slate-100 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-200/70 disabled:opacity-40 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={promoteBusy}
                  aria-busy={promoteBusy}
                  onClick={confirmPromote}
                  className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-indigo-500 disabled:cursor-wait disabled:opacity-70 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                >
                  {promoteBusy ? '写入中…' : '确认写入账本'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* 转正撤销 Toast */}
      {undoToast &&
        createPortal(
          <div className="fixed bottom-20 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-xs text-white shadow-xl md:bottom-8">
            <span className="min-w-0 truncate">{undoToast.label}</span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={undoBusy}
                onClick={handleUndo}
                className="rounded-full bg-indigo-500 px-3 py-1 font-semibold text-white transition-colors hover:bg-indigo-400 disabled:opacity-50"
              >
                {undoBusy ? '撤销中…' : '撤销'}
              </button>
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => setUndoToast(null)}
                className="text-white/50 hover:text-white"
              >
                ×
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* 普通操作反馈 Toast */}
      {flashMessage &&
        !undoToast &&
        createPortal(
          <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs text-white shadow-lg md:bottom-8">
            {flashMessage}
          </div>,
          document.body,
        )}
    </div>
  )
}
