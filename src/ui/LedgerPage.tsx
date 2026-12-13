import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { TYPE_LABEL } from '../core/categories'
import { DANCE_LABEL, DANCES, type Dance } from '../core/fees'
import {
  buildLedgerSearchParams,
  collectCategories,
  filterTxs,
  hasActiveFilter,
  parseLedgerSearchParams,
  type TimeScope,
} from '../core/filter'
import { centsToYuan, formatDate, monthLabel, shiftMonth, signedYuan } from '../core/format'
import { groupByDate, summarize, txDigest } from '../core/stats'
import type { Tx, TxType } from '../core/types'
import { useLedger } from '../state/ledger'

function currentMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

const DANCE_OPTIONS: readonly Dance[] = [...DANCES, 'all']

const TYPE_CHIPS: readonly { value: TxType | 'all'; label: string; active: string }[] = [
  { value: 'all', label: '全部', active: 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' },
  { value: 'income', label: '收入', active: 'bg-emerald-600 text-white dark:bg-emerald-500' },
  { value: 'expense', label: '支出', active: 'bg-rose-600 text-white dark:bg-rose-500' },
]

export function LedgerPage() {
  const { txs, deleteTx } = useLedger()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [month, setMonth] = useState(currentMonth)
  const [selected, setSelected] = useState<Tx | null>(null)
  /** 详情 sheet 的删除二次确认:进入确认态才允许真删 */
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deletingRef = useRef(false)
  /** 展开的筛选抽屉:分类或舞种 */
  const [openTray, setOpenTray] = useState<'category' | 'dance' | null>(null)

  const urlState = useMemo(() => parseLedgerSearchParams(searchParams), [searchParams])
  const keyword = urlState.keyword
  const typeFilter = urlState.type
  const categoryFilter = urlState.category
  const danceFilter = urlState.dance
  const fromDate = urlState.from
  const toDate = urlState.to
  const scopeOverride = urlState.scope

  function syncParams(
    patch: Partial<{
      keyword: string
      type: TxType | 'all'
      category: string | null
      dance: Dance | null
      from: string | null
      to: string | null
      scope: TimeScope | null
    }>,
  ) {
    const next = buildLedgerSearchParams({
      keyword: patch.keyword ?? keyword,
      type: patch.type ?? typeFilter,
      category: patch.category !== undefined ? patch.category : categoryFilter,
      dance: patch.dance !== undefined ? patch.dance : danceFilter,
      from: patch.from !== undefined ? patch.from : fromDate,
      to: patch.to !== undefined ? patch.to : toDate,
      scope: patch.scope !== undefined ? patch.scope : scopeOverride,
    })
    setSearchParams(next, { replace: true })
  }

  function onKeywordChange(value: string) {
    syncParams({ keyword: value })
  }

  function resetFilters() {
    setOpenTray(null)
    setSearchParams(new URLSearchParams(), { replace: true })
  }

  const hasRange = Boolean(fromDate || toDate)
  const filtering = hasActiveFilter({
    keyword,
    type: typeFilter,
    category: categoryFilter,
    dance: danceFilter,
    from: fromDate,
    to: toDate,
  })
  /** 筛选或搜索时默认切到「全部时间」,除非用户显式选了「仅看本月」 */
  const effectiveScope: TimeScope = scopeOverride ?? (filtering ? 'all' : 'month')
  const showFilteredStats = filtering || effectiveScope === 'all'

  const all = useMemo(() => (txs ? summarize(txs) : null), [txs])
  const categories = useMemo(
    () => (txs ? collectCategories(txs, typeFilter) : []),
    [txs, typeFilter],
  )
  const filteredTxs = useMemo(() => {
    if (!txs) return []
    return filterTxs(txs, {
      keyword,
      type: typeFilter,
      category: categoryFilter,
      dance: danceFilter,
      from: fromDate,
      to: toDate,
      month: !hasRange && effectiveScope === 'month' ? month : null,
    })
  }, [txs, keyword, typeFilter, categoryFilter, danceFilter, fromDate, toDate, hasRange, effectiveScope, month])

  const summary = useMemo(() => summarize(filteredTxs), [filteredTxs])
  const groups = useMemo(() => groupByDate(filteredTxs), [filteredTxs])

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

  if (!txs || !all)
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

  /** 当前视图净额 = 收入 − 支出;与卡片「收入 + / 支出 -」同一套符号,正为净进账、负为净花钱 */
  const periodNetCents = summary.incomeCents - summary.expenseCents

  return (
    <div className="page-enter space-y-4">
      {/* 标题 + 月份切换 / 时间区间 */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">流水</h1>
        {hasRange ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium tabular-nums text-indigo-700 ring-1 ring-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800/60">
            {fromDate ?? '起'} ~ {toDate ?? '今'}
            <button
              type="button"
              aria-label="清除日期区间"
              onClick={() => syncParams({ from: null, to: null })}
              className="ml-0.5 rounded-full px-1 text-indigo-400 transition-colors hover:bg-indigo-100 hover:text-indigo-700 dark:hover:bg-indigo-900/60 dark:hover:text-indigo-200"
            >
              ×
            </button>
          </span>
        ) : (
          <div
            className={`flex items-center gap-0.5 rounded-full bg-white shadow-xs ring-1 ring-slate-200 transition-opacity dark:bg-slate-900 dark:ring-slate-800 ${
              effectiveScope === 'all' ? 'opacity-50 hover:opacity-100' : ''
            }`}
          >
            <button
              type="button"
              aria-label="上个月"
              onClick={() => {
                setMonth(shiftMonth(month, -1))
                if (effectiveScope === 'all') syncParams({ scope: 'month' })
              }}
              className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
            <button
              type="button"
              title="点击切回按月查看"
              onClick={() => {
                if (effectiveScope === 'all') syncParams({ scope: 'month' })
              }}
              className="min-w-24 text-center text-sm font-medium text-slate-700 tabular-nums dark:text-slate-200"
            >
              {monthLabel(month)}
            </button>
            <button
              type="button"
              aria-label="下个月"
              onClick={() => {
                setMonth(shiftMonth(month, 1))
                if (effectiveScope === 'all') syncParams({ scope: 'month' })
              }}
              className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>
        )}
      </div>

      {/* 关键词搜索与多维筛选 */}
      <div className="space-y-2.5">
        <div className="relative">
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            placeholder="搜索备注、分类、成员姓名、学号、舞种…"
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-9 text-sm text-slate-800 shadow-xs outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/15"
          />
          {keyword && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => onKeywordChange('')}
              className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
            >
              ×
            </button>
          )}
        </div>

        {/* 快捷筛选芯片 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {TYPE_CHIPS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => {
                const nextType = c.value
                // 切换收支类型时,如果已选分类不属于新类型,一并清空避免无结果困惑
                const nextCats = collectCategories(txs, nextType)
                const keepCategory =
                  categoryFilter && (nextType === 'all' || nextCats.includes(categoryFilter))
                    ? categoryFilter
                    : null
                syncParams({ type: nextType, category: keepCategory })
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                typeFilter === c.value
                  ? c.active
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800 dark:hover:bg-slate-800'
              }`}
            >
              {c.label}
            </button>
          ))}

          <span className="mx-0.5 h-3.5 w-px bg-slate-200 dark:bg-slate-800" aria-hidden />

          <button
            type="button"
            onClick={() => setOpenTray((prev) => (prev === 'category' ? null : 'category'))}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              categoryFilter
                ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                : openTray === 'category'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800 dark:hover:bg-slate-800'
            }`}
          >
            {categoryFilter ? `分类 · ${categoryFilter}` : '分类'}
          </button>

          <button
            type="button"
            onClick={() => setOpenTray((prev) => (prev === 'dance' ? null : 'dance'))}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              danceFilter
                ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                : openTray === 'dance'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800 dark:hover:bg-slate-800'
            }`}
          >
            {danceFilter ? `舞种 · ${DANCE_LABEL[danceFilter]}` : '舞种'}
          </button>

          {(filtering || scopeOverride !== null) && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto rounded-full px-2.5 py-1 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              重置
            </button>
          )}
        </div>

        {/* 分类筛选抽屉 */}
        {openTray === 'category' && (
          <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
            <button
              type="button"
              onClick={() => {
                syncParams({ category: null })
                setOpenTray(null)
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                categoryFilter === null
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              全部分类
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  syncParams({ category: categoryFilter === cat ? null : cat })
                  setOpenTray(null)
                }}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  categoryFilter === cat
                    ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* 舞种筛选抽屉 */}
        {openTray === 'dance' && (
          <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
            <button
              type="button"
              onClick={() => {
                syncParams({ dance: null })
                setOpenTray(null)
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                danceFilter === null
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              不限舞种
            </button>
            {DANCE_OPTIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  syncParams({ dance: danceFilter === d ? null : d })
                  setOpenTray(null)
                }}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  danceFilter === d
                    ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {DANCE_LABEL[d]}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 总结余 hero */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-900 p-6 text-white dark:ring-1 dark:ring-slate-800">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-indigo-500/20 blur-[80px]"
        />
        <div className="relative flex items-center justify-between gap-2">
          <p className="text-xs text-white/50">总结余</p>
          {!hasRange && (filtering || scopeOverride !== null) && (
            <div className="inline-flex rounded-full bg-white/10 p-0.5 text-[11px] font-medium">
              {([['month', '仅看本月'], ['all', '全部']] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => syncParams({ scope: key })}
                  className={`rounded-full px-2.5 py-0.5 transition-colors ${
                    effectiveScope === key
                      ? 'bg-white text-slate-900'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <p
          className={`relative mt-1 text-3xl font-semibold tracking-tight tabular-nums ${
            all.balanceCents < 0 ? 'text-rose-400' : 'text-white'
          }`}
        >
          {centsToYuan(all.balanceCents)}
        </p>
        <div className="relative mt-5 flex flex-wrap items-end gap-x-6 gap-y-2 text-sm">
          <div>
            <p className="text-xs text-white/40">{showFilteredStats ? '筛选收入' : '本月收入'}</p>
            <p className="mt-0.5 font-medium text-emerald-400 tabular-nums">
              +{centsToYuan(summary.incomeCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-white/40">{showFilteredStats ? '筛选支出' : '本月支出'}</p>
            <p className="mt-0.5 font-medium text-rose-400 tabular-nums">
              -{centsToYuan(summary.expenseCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-white/40">{showFilteredStats ? '筛选净额' : '本月结余'}</p>
            <p
              className={`mt-0.5 font-medium tabular-nums ${
                periodNetCents > 0
                  ? 'text-emerald-400'
                  : periodNetCents < 0
                    ? 'text-rose-400'
                    : 'text-white/60'
              }`}
            >
              {signedYuan(periodNetCents)}
            </p>
          </div>
          {showFilteredStats && (
            <span className="ml-auto text-xs tabular-nums text-white/45">
              共 {filteredTxs.length} 笔
            </span>
          )}
        </div>
      </div>

      {/* 按日分组流水 */}
      {groups.length === 0 ? (
        <div className="py-16 text-center">
          {filtering ? (
            <>
              <p className="text-sm text-slate-400 dark:text-slate-500">没有符合条件的流水记录</p>
              <button
                type="button"
                onClick={resetFilters}
                className="mt-2 text-xs font-medium text-indigo-600 transition-colors hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                清空筛选条件
              </button>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-400 dark:text-slate-500">
                {effectiveScope === 'all' ? '暂无记录' : '本月暂无记录'}
              </p>
              <p className="mt-1 text-xs text-slate-400/80 dark:text-slate-600">去「记账」添加第一笔吧</p>
            </>
          )}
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
                    sessions?: number
                    members?: { name: string; sid: string; dance: string }[]
                  }
                  if (meta?.kind === 'course-expense' && typeof meta.dance === 'string') {
                    const extra =
                      typeof meta.sessions === 'number' && Number.isInteger(meta.sessions) && meta.sessions > 1
                        ? ` · ${meta.sessions} 节`
                        : ''
                    return (
                      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
                        舞种:{meta.dance}
                        {extra}
                      </p>
                    )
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
