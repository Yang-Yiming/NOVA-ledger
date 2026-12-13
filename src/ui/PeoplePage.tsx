import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  buildDanceClassReport,
  loadDanceTargets,
  saveDanceTargets,
  type DanceSessionTargets,
  type SingleDance,
} from '../core/classes'
import { DANCE_LABEL, DANCES, FEE_GROUP_LABEL } from '../core/fees'
import type { Dance } from '../core/fees'
import { centsToYuan, formatDate } from '../core/format'
import {
  buildPaymentGroups,
  buildRoster,
  currentSemester,
  semesterOptions,
  semesterRange,
} from '../core/roster'
import type { RosterEntry, Semester } from '../core/roster'
import { useLedger } from '../state/ledger'

type SemPick = Semester | 'custom'

/** 名单 = 按人归并;按缴费 = 按流水里缴费的顺序;课次 = 7 个舞种已上课次与课费进度 */
type View = 'roster' | 'payments' | 'classes'

const VIEW_KEY = 'nova.people-view'

const VIEWS: readonly View[] = ['roster', 'payments', 'classes']
const VIEW_LABEL: Record<View, string> = { roster: '名单', payments: '按缴费', classes: '课次' }

function loadSavedView(): View {
  const saved = localStorage.getItem(VIEW_KEY)
  if (saved === 'payments' || saved === 'classes') return saved
  return 'roster'
}

interface PersonRowProps {
  name: string
  sid: string
  dances: readonly Dance[]
  selecting: boolean
  picked: boolean
  onToggle: () => void
}

/** 一个人一行:名单/按缴费视图共用,勾选态一律按学号 */
function PersonRow({ name, sid, dances, selecting, picked, onToggle }: PersonRowProps) {
  return (
    <button
      type="button"
      disabled={!selecting}
      onClick={onToggle}
      className={`flex w-full items-center gap-3 px-4 py-3 text-left ${
        selecting ? 'transition-colors active:bg-slate-100 dark:active:bg-slate-800' : 'cursor-default'
      }`}
    >
      {selecting && (
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
            picked
              ? 'border-slate-900 bg-slate-900 dark:border-slate-100 dark:bg-slate-100'
              : 'border-slate-300 dark:border-slate-600'
          }`}
        >
          {picked && <span className="text-[10px] leading-none text-white dark:text-slate-900">✓</span>}
        </span>
      )}
      <span className="flex-1 text-sm text-slate-800 dark:text-slate-100">
        {name}
        <span className="ml-2 text-xs tabular-nums text-slate-400 dark:text-slate-500">{sid}</span>
      </span>
      <span className="flex shrink-0 flex-wrap justify-end gap-1">
        {dances.map((d) => (
          <span
            key={d}
            className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400"
          >
            {DANCE_LABEL[d]}
          </span>
        ))}
      </span>
    </button>
  )
}

export function PeoplePage() {
  const { txs } = useLedger()
  const navigate = useNavigate()
  const [sem, setSem] = useState<SemPick>(currentSemester())
  const [range, setRange] = useState<[string, string]>(() => semesterRange(currentSemester()))
  const [view, setView] = useState<View>(loadSavedView)
  const options = useMemo(() => (txs ? semesterOptions(txs) : []), [txs])
  const [start, end] = range
  const roster = useMemo(
    () => (txs ? buildRoster(txs, start, end) : null),
    [txs, start, end],
  )
  const payments = useMemo(
    () => (txs ? buildPaymentGroups(txs, start, end) : null),
    [txs, start, end],
  )
  const classReport = useMemo(
    () => (txs ? buildDanceClassReport(txs, start, end) : null),
    [txs, start, end],
  )
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  const [copied, setCopied] = useState(false)
  /** 各舞种目标课次(可选,持久化在 localStorage) */
  const [targets, setTargets] = useState<DanceSessionTargets>(loadDanceTargets)
  const [editingTargets, setEditingTargets] = useState(false)
  const [bulkTarget, setBulkTarget] = useState('')

  function togglePick(sid: string) {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(sid)) next.delete(sid)
      else next.add(sid)
      return next
    })
  }

  function exitSelecting() {
    setSelecting(false)
    setPicked(new Set())
  }

  /** 选中学生 → `学号, 舞种` 每行一条(多舞种各占一行,与录入格式一致) */
  function pickedText(entries: RosterEntry[]): string {
    return entries.flatMap((p) => p.dances.map((d) => `${p.sid}, ${d}`)).join('\n')
  }

  async function copyPicked() {
    const entries = roster?.filter((p) => picked.has(p.sid)) ?? []
    if (entries.length === 0) return
    try {
      await navigator.clipboard.writeText(pickedText(entries))
    } catch {
      window.alert('复制失败,请重试')
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
    exitSelecting()
  }

  function chooseSemester(s: SemPick) {
    setSem(s)
    setPicked(new Set())
    if (s !== 'custom') setRange(semesterRange(s))
  }

  /** 切换视图:勾选按学号,跨视图保留 */
  function chooseView(v: View) {
    setView(v)
    if (v === 'classes') setSelecting(false)
    localStorage.setItem(VIEW_KEY, v)
  }

  function updateDanceTarget(dance: SingleDance, raw: string) {
    const n = Number.parseInt(raw, 10)
    setTargets((prev) => {
      const next: DanceSessionTargets = { ...prev }
      if (Number.isInteger(n) && n > 0 && n <= 99) next[dance] = n
      else delete next[dance]
      saveDanceTargets(next)
      return next
    })
  }

  function applyBulkTarget() {
    const trimmed = bulkTarget.trim()
    if (trimmed === '') {
      setTargets({})
      saveDanceTargets({})
      return
    }
    const n = Number.parseInt(trimmed, 10)
    if (!Number.isInteger(n) || n <= 0 || n > 99) return
    const next: DanceSessionTargets = {}
    for (const d of DANCES) next[d] = n
    setTargets(next)
    saveDanceTargets(next)
  }

  function drillDownDance(dance: SingleDance) {
    const params = new URLSearchParams({
      category: '课程费用',
      dance,
      from: start,
      to: end,
    })
    navigate(`/ledger?${params.toString()}`)
  }

  const maxSessions = useMemo(
    () => (classReport ? Math.max(1, ...classReport.stats.map((s) => s.sessions)) : 1),
    [classReport],
  )

  return (
    <div className="page-enter space-y-5">
      {/* toast 挂在 .page-enter 外:入场动画残留的 transform 会把 fixed 锚到页面盒子,名单长了就飘到视口外 */}
      {copied &&
        createPortal(
          <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
            已复制到剪切板
          </div>,
          document.body,
        )}
      <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">人员</h1>

      {/* 学期快捷键 + 自定义区间 */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {options.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => chooseSemester(s)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                sem === s
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800 dark:hover:bg-slate-800'
              }`}
            >
              {s}
            </button>
          ))}
          <button
            type="button"
            onClick={() => chooseSemester('custom')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              sem === 'custom'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800 dark:hover:bg-slate-800'
            }`}
          >
            自定义
          </button>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <input
            type="date"
            value={range[0]}
            onChange={(e) => {
              setSem('custom')
              setPicked(new Set())
              setRange(([, endVal]) => [e.target.value, endVal])
            }}
            className="w-full min-w-0 rounded-xl bg-white px-3 py-2 text-sm tabular-nums text-slate-700 ring-1 ring-slate-200 outline-none focus:ring-indigo-500 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-800 dark:focus:ring-indigo-400"
          />
          <span className="text-slate-300 dark:text-slate-600">→</span>
          <input
            type="date"
            value={range[1]}
            onChange={(e) => {
              setSem('custom')
              setPicked(new Set())
              setRange(([startVal]) => [startVal, e.target.value])
            }}
            className="w-full min-w-0 rounded-xl bg-white px-3 py-2 text-sm tabular-nums text-slate-700 ring-1 ring-slate-200 outline-none focus:ring-indigo-500 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-800 dark:focus:ring-indigo-400"
          />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-400 dark:text-slate-500">查看视图</span>
          <div className="flex items-center gap-0.5 rounded-full bg-white p-0.5 shadow-xs ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
            {VIEWS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => chooseView(key)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  view === key
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {VIEW_LABEL[key]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {roster === null || payments === null || classReport === null ? (
        <p className="text-center text-sm text-slate-400 dark:text-slate-500">加载中…</p>
      ) : view === 'classes' ? (
        <div className="space-y-4">
          {/* 课次汇总 + 目标配置 */}
          <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 pb-3 pt-4 dark:border-slate-800">
              <div>
                <h2 className="text-xs font-medium text-slate-400 dark:text-slate-500">
                  {range[0]} ~ {range[1]}
                </h2>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  共 {classReport.totalSessions} 节
                  <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                    累计课费 ¥{centsToYuan(classReport.totalExpenseCents)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTargets((v) => !v)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  editingTargets
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {editingTargets ? '完成目标设置' : '设置目标课次'}
              </button>
            </div>

            {editingTargets && (
              <div className="space-y-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400">统一目标</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={bulkTarget}
                    onChange={(e) => setBulkTarget(e.target.value)}
                    placeholder="如 9"
                    className="w-20 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs tabular-nums text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:border-indigo-400"
                  />
                  <button
                    type="button"
                    onClick={applyBulkTarget}
                    className="rounded-xl bg-slate-900 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                  >
                    应用全部
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkTarget('')
                      setTargets({})
                      saveDanceTargets({})
                    }}
                    className="ml-auto text-xs text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                  >
                    清空目标
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {DANCES.map((d) => (
                    <label
                      key={d}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-700"
                    >
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{DANCE_LABEL[d]}</span>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={targets[d] ?? ''}
                        onChange={(e) => updateDanceTarget(d, e.target.value)}
                        placeholder="—"
                        className="w-12 bg-transparent text-right text-xs tabular-nums text-slate-800 outline-none dark:text-slate-100"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* 7 个舞种进度卡片:点击下钻到流水页对应舞种课程费用 */}
            <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2">
              {classReport.stats.map((stat) => {
                const target = targets[stat.dance]
                const ratio = target
                  ? Math.min(100, Math.round((stat.sessions / target) * 100))
                  : stat.sessions > 0
                    ? Math.round((stat.sessions / maxSessions) * 100)
                    : 0
                const reached = Boolean(target && stat.sessions >= target)

                return (
                  <button
                    key={stat.dance}
                    type="button"
                    onClick={() => drillDownDance(stat.dance)}
                    className="group rounded-2xl bg-slate-50/70 p-3.5 text-left ring-1 ring-slate-200/70 transition-all hover:bg-white hover:shadow-sm hover:ring-indigo-300/80 active:scale-[0.99] dark:bg-slate-800/40 dark:ring-slate-800 dark:hover:bg-slate-800/80 dark:hover:ring-indigo-500/50"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {DANCE_LABEL[stat.dance]}
                      </span>
                      <span className="flex items-center gap-1">
                        <span
                          className={`text-sm font-semibold tabular-nums ${
                            reached
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : stat.sessions > 0
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {target ? `${stat.sessions} / ${target} 节` : `${stat.sessions} 节`}
                        </span>
                        <span className="text-xs text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-400 dark:text-slate-600">
                          ›
                        </span>
                      </span>
                    </div>

                    {/* 进度条 */}
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-700/70">
                      <div
                        className={`h-full rounded-full transition-all ${
                          reached ? 'bg-emerald-500' : 'bg-indigo-500'
                        }`}
                        style={{ width: `${ratio}%` }}
                      />
                    </div>

                    {/* 报名人数 · 累计课费 · 最近一次 */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="tabular-nums">
                        报名 {stat.enrolledCount} 人
                        {stat.allDanceEnrolledCount > 0 && (
                          <span className="text-slate-400 dark:text-slate-500">
                            （含全舞种 {stat.allDanceEnrolledCount}）
                          </span>
                        )}
                      </span>
                      <span className="font-medium tabular-nums text-slate-700 dark:text-slate-200">
                        ¥{centsToYuan(stat.expenseCents)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                      {stat.lastDate ? `最近 ${formatDate(stat.lastDate)}` : '本区间暂无课次'}
                    </p>
                  </button>
                )
              })}
            </div>
          </section>

          {classReport.missingDanceCount > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-xs text-amber-800 ring-1 ring-amber-200/80 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800/60">
              <span>
                另有 {classReport.missingDanceCount} 笔「课程费用」缺少舞种标记,未计入上方统计
              </span>
              <button
                type="button"
                onClick={() => navigate('/more/doctor')}
                className="shrink-0 font-medium text-amber-900 underline-offset-2 hover:underline dark:text-amber-300"
              >
                去数据体检 ›
              </button>
            </div>
          )}
        </div>
      ) : roster.length === 0 ? (
        <div className="py-16 text-center">
          <p className="text-sm text-slate-400 dark:text-slate-500">该区间暂无课程缴费记录</p>
        </div>
      ) : (
        <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 pb-2.5 pt-4 dark:border-slate-800">
            <h2 className="text-xs font-medium text-slate-400 dark:text-slate-500">
              {range[0]} ~ {range[1]} ·{' '}
              {view === 'roster'
                ? `共 ${roster.length} 人`
                : `共 ${payments.length} 笔 · ${roster.length} 人`}
            </h2>
            {selecting ? (
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setPicked(new Set(roster.map((p) => p.sid)))}
                  className="font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                >
                  全选
                </button>
                <button
                  type="button"
                  onClick={exitSelecting}
                  className="font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={copyPicked}
                  disabled={picked.size === 0}
                  className="rounded-full bg-slate-900 px-3 py-1 font-medium text-white transition-opacity disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
                >
                  复制 {picked.size}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSelecting(true)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                选择复制
              </button>
            )}
          </div>
          {view === 'roster' ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {roster.map((p) => (
                <li key={p.sid}>
                  <PersonRow
                    name={p.name}
                    sid={p.sid}
                    dances={p.dances}
                    selecting={selecting}
                    picked={picked.has(p.sid)}
                    onToggle={() => togglePick(p.sid)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <ul className="space-y-3 p-3">
              {payments.map((g) => (
                <li key={g.txId} className="overflow-hidden rounded-2xl ring-1 ring-slate-200/70 dark:ring-slate-800">
                  <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2 dark:border-slate-800 dark:bg-slate-800/60">
                    <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {formatDate(g.occurredAt)}
                    </span>
                    {g.group && (
                      <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs text-slate-500 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                        {FEE_GROUP_LABEL[g.group]}
                      </span>
                    )}
                    {g.note && <span className="min-w-0 truncate text-xs text-slate-400 dark:text-slate-500">{g.note}</span>}
                    <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      +{centsToYuan(g.amountCents)}
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {g.members.map((m) => (
                      <li key={`${g.txId}:${m.sid}`}>
                        <PersonRow
                          name={m.name}
                          sid={m.sid}
                          dances={[m.dance]}
                          selecting={selecting}
                          picked={picked.has(m.sid)}
                          onToggle={() => togglePick(m.sid)}
                        />
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
