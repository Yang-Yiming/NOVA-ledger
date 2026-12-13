import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { centsToYuan, formatDate, monthLabel, shiftMonth, signedYuan } from '../core/format'
import { groupByDate, summarize, txDigest } from '../core/stats'
import { TYPE_LABEL } from '../core/categories'
import type { Tx } from '../core/types'
import { useLedger } from '../state/ledger'

const now = new Date()
const THIS_MONTH = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

export function LedgerPage() {
  const { txs, deleteTx } = useLedger()
  const navigate = useNavigate()
  const [month, setMonth] = useState(THIS_MONTH)
  const [selected, setSelected] = useState<Tx | null>(null)
  /** 详情 sheet 的删除二次确认:进入确认态才允许真删 */
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deletingRef = useRef(false)

  function openTx(tx: Tx) {
    setSelected(tx)
    setConfirming(false)
    setDeleteError(null)
  }

  function closeSheet() {
    if (deletingRef.current) return
    setSelected(null)
    setConfirming(false)
    setDeleteError(null)
  }

  async function confirmDelete() {
    if (!selected || deletingRef.current) return
    deletingRef.current = true
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteTx(selected.id)
      deletingRef.current = false
      setDeleting(false)
      closeSheet()
    } catch (err) {
      deletingRef.current = false
      setDeleting(false)
      setDeleteError(err instanceof Error ? err.message : String(err))
    }
  }

  /**
   * sheet 打开期间锁住背景滚动。只写 `overflow: hidden` 挡不住 iOS 的橡皮筋,
   * 所以连带固定 body 并记住原滚动位置,关闭时还原。
   */
  useEffect(() => {
    if (!selected) return
    const { body } = document
    const scrollY = window.scrollY
    const prev = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      paddingRight: body.style.paddingRight,
    }
    // 滚动条消失会让内容横向跳动,按差值补回来
    const gap = window.innerWidth - document.documentElement.clientWidth
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'
    if (gap > 0) body.style.paddingRight = `${gap}px`
    return () => {
      body.style.overflow = prev.overflow
      body.style.position = prev.position
      body.style.top = prev.top
      body.style.width = prev.width
      body.style.paddingRight = prev.paddingRight
      window.scrollTo(0, scrollY)
    }
  }, [selected])

  useEffect(() => {
    if (!selected) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingRef.current) closeSheet()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selected])

  if (!txs)
    return (
      <div className="space-y-5" aria-busy="true" aria-label="流水加载中">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">流水</h1>
          <div className="h-9 w-40 animate-pulse rounded-full bg-slate-200/70 dark:bg-slate-800" />
        </div>

        <div className="relative overflow-hidden rounded-3xl bg-slate-900 p-6 text-white dark:ring-1 dark:ring-slate-800">
          <p className="text-xs text-white/50">总结余</p>
          <div className="mt-2 h-9 w-36 animate-pulse rounded-lg bg-white/10" />
          <div className="mt-5 grid grid-cols-3 gap-3">
            <div>
              <p className="text-xs text-white/40">本月收入</p>
              <div className="mt-1.5 h-5 w-16 animate-pulse rounded bg-white/10" />
            </div>
            <div>
              <p className="text-xs text-white/40">本月支出</p>
              <div className="mt-1.5 h-5 w-16 animate-pulse rounded bg-white/10" />
            </div>
            <div>
              <p className="text-xs text-white/40">本月结余</p>
              <div className="mt-1.5 h-5 w-16 animate-pulse rounded bg-white/10" />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="h-3.5 w-20 animate-pulse rounded bg-slate-200/70 dark:bg-slate-800" />
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3">
                <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-24 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="h-3 w-36 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                </div>
                <div className="h-4 w-14 shrink-0 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        </div>
      </div>
    )

  const monthTxs = txs.filter((t) => t.occurredAt.startsWith(month))
  const s = summarize(monthTxs)
  /** 本月结余 = 收入 − 支出;与卡片「收入 + / 支出 -」同一套符号,正为净进账、负为净花钱 */
  const monthNetCents = s.incomeCents - s.expenseCents
  const all = summarize(txs)
  const groups = groupByDate(monthTxs)

  return (
    <div className="page-enter space-y-5">
      {/* 月份切换 */}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">流水</h1>
        <div className="flex items-center gap-0.5 rounded-full bg-white shadow-xs ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
          <button
            type="button"
            aria-label="上个月"
            onClick={() => setMonth(shiftMonth(month, -1))}
            className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <span className="min-w-24 text-center text-sm font-medium text-slate-700 tabular-nums dark:text-slate-200">
            {monthLabel(month)}
          </span>
          <button
            type="button"
            aria-label="下个月"
            onClick={() => setMonth(shiftMonth(month, 1))}
            className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        </div>
      </div>

      {/* 总结余 hero */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-900 p-6 text-white dark:ring-1 dark:ring-slate-800">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-indigo-500/20 blur-[80px]"
        />
        <p className="relative text-xs text-white/50">总结余</p>
        <p
          className={`relative mt-1 text-3xl font-semibold tracking-tight tabular-nums ${
            all.balanceCents < 0 ? 'text-rose-400' : 'text-white'
          }`}
        >
          {centsToYuan(all.balanceCents)}
        </p>
        <div className="relative mt-5 grid grid-cols-3 gap-3 text-sm">
          <div>
            <p className="text-xs text-white/40">本月收入</p>
            <p className="mt-0.5 font-medium text-emerald-400 tabular-nums">
              +{centsToYuan(s.incomeCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-white/40">本月支出</p>
            <p className="mt-0.5 font-medium text-rose-400 tabular-nums">
              -{centsToYuan(s.expenseCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-white/40">本月结余</p>
            <p
              className={`mt-0.5 font-medium tabular-nums ${
                monthNetCents > 0
                  ? 'text-emerald-400'
                  : monthNetCents < 0
                    ? 'text-rose-400'
                    : 'text-white/60'
              }`}
            >
              {signedYuan(monthNetCents)}
            </p>
          </div>
        </div>
      </div>

      {/* 按日分组流水 */}
      {groups.length === 0 ? (
        <div className="py-16 text-center">
          <p className="text-sm text-slate-400 dark:text-slate-500">本月暂无记录</p>
          <p className="mt-1 text-xs text-slate-400/80 dark:text-slate-600">去「记账」添加第一笔吧</p>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.date}>
            <div className="flex items-baseline justify-between px-1 pb-1.5">
              <h2 className="text-xs font-medium text-slate-400 dark:text-slate-500">{formatDate(g.date)}</h2>
              <span className="text-xs text-slate-400 tabular-nums dark:text-slate-500">{centsToYuan(g.netCents)}</span>
            </div>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
              {g.txs.map((t) => {
                const digest = txDigest(t)
                return (
                  <button
                    key={t.id}
                    onClick={() => openTx(t)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm text-slate-700 ring-1 ring-slate-200/70 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700">
                      {t.category.slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                        {t.category}
                      </span>
                      {digest.subtitle && (
                        <span className="mt-0.5 block truncate text-xs text-slate-400 dark:text-slate-500">
                          {digest.subtitle}
                        </span>
                      )}
                    </span>
                    {digest.badge && (
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {digest.badge}
                      </span>
                    )}
                    <span className="shrink-0 text-right">
                      <span
                        className={`block text-sm font-semibold tabular-nums ${
                          t.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {t.type === 'income' ? '+' : '-'}
                        {centsToYuan(t.amountCents)}
                      </span>
                      {digest.time && (
                        <span className="block text-xs tabular-nums text-slate-400 dark:text-slate-500">
                          {digest.time}
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        ))
      )}

      {/*
        详情 sheet 走 portal:它挂在 .page-enter 内部时,入场动画残留的单位矩阵 transform
        会把 fixed 的 containing block 劫持成页面盒子,流水越长 sheet 沉得越低。
      */}
      {selected &&
        createPortal(
          <div
            className="animate-fade fixed inset-0 z-40 flex items-end justify-center bg-slate-950/50 backdrop-blur-sm dark:bg-black/70 md:items-center"
            onClick={closeSheet}
          >
            <div
              className="animate-sheet flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 dark:ring-1 dark:ring-slate-800 md:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-slate-200 dark:bg-slate-700 md:hidden" />
              <div className="shrink-0 px-6 pt-4 md:pt-6">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">{selected.category}</p>
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      {formatDate(selected.occurredAt)} · {TYPE_LABEL[selected.type]}
                    </p>
                  </div>
                  <p
                    className={`text-2xl font-bold tabular-nums ${
                      selected.type === 'income'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {selected.type === 'income' ? '+' : '-'}
                    {centsToYuan(selected.amountCents)}
                  </p>
                </div>
              </div>

              {/* 成员多、备注长时只滚这一段,标题与操作按钮始终留在原位 */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-4 pt-3">
                {selected.note && <p className="text-sm text-slate-600 dark:text-slate-300">{selected.note}</p>}
                {(() => {
                  const meta = selected.metadata as {
                    kind?: string
                    dance?: string
                    members?: { name: string; sid: string; dance: string }[]
                  }
                  if (meta?.kind === 'course-expense' && typeof meta.dance === 'string') {
                    return <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">舞种:{meta.dance}</p>
                  }
                  if (meta?.kind !== 'course-fee' || !Array.isArray(meta.members)) return null
                  return (
                    <div className="mt-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100 dark:bg-slate-800/60 dark:ring-slate-800">
                      <p className="text-xs font-medium text-slate-400 dark:text-slate-500">
                        缴费人 · {meta.members.length}
                      </p>
                      <ul className="mt-2 space-y-1.5">
                        {meta.members.map((m, i) => (
                          <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="text-slate-800 dark:text-slate-200">
                              {m.name}
                              <span className="ml-2 text-xs tabular-nums text-slate-400 dark:text-slate-500">
                                {m.sid}
                              </span>
                            </span>
                            <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{m.dance}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })()}
                <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
                  记录于 {new Date(selected.createdAt).toLocaleString('zh-CN')}
                </p>
              </div>

              <div className="shrink-0 border-t border-slate-100 px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-3 dark:border-slate-800">
                {confirming ? (
                  <div className="rounded-xl bg-rose-50 p-3 ring-1 ring-rose-100 dark:bg-rose-950/40 dark:ring-rose-900/60">
                    <p className="text-xs text-rose-700 dark:text-rose-300">删除后不可恢复,确定删除这条记录?</p>
                    {deleteError && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{deleteError}</p>}
                    <div className="mt-3 flex gap-2">
                      <button
                        disabled={deleting}
                        onClick={() => {
                          setConfirming(false)
                          setDeleteError(null)
                        }}
                        className="flex-1 rounded-lg bg-white py-2 text-sm text-slate-600 ring-1 ring-slate-200 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
                      >
                        取消
                      </button>
                      <button
                        disabled={deleting}
                        aria-busy={deleting}
                        onClick={confirmDelete}
                        className="flex-1 rounded-lg bg-rose-600 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-700 disabled:cursor-wait disabled:opacity-70 dark:bg-rose-500 dark:hover:bg-rose-400"
                      >
                        {deleting ? '删除中…' : '确认删除'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => setConfirming(true)}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                    >
                      删除这条记录
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => navigate(`/entry/${selected.id}`)}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                      >
                        编辑
                      </button>
                      <button
                        onClick={closeSheet}
                        className="rounded-lg px-3 py-1.5 text-sm text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        关闭
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
