import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CATEGORIES, TYPE_LABEL } from '../core/categories'
import { txToDraft, type MemberDraft } from '../core/draft'
import {
  COURSE_EXPENSE_CENTS,
  COURSE_FEE_CENTS,
  DANCE_LABEL,
  DANCES,
  FEE_GROUP_LABEL,
  defaultMemberTemplate,
  feeYuan,
  isDance,
  memberLines,
  parseMemberLines,
  validateMemberTemplate,
  type CourseFeeGroup,
  type CourseFeeMember,
} from '../core/fees'
import { centsToYuan, formatDate, yuanToCents, todayISO } from '../core/format'
import {
  dismissSuggestion,
  loadDismissedSuggestions,
  loadScheduleSlots,
  matchCourseSuggestions,
  type CourseSuggestion,
} from '../core/schedule'
import { stripInvisible } from '../core/text'
import { summarize } from '../core/stats'
import type { Tx, TxType } from '../core/types'
import { useLedger } from '../state/ledger'

const TYPE_STYLE: Record<TxType, { active: string; chip: string }> = {
  expense: {
    active: 'bg-rose-600 text-white shadow-xs dark:bg-rose-500',
    chip: 'bg-rose-600 text-white ring-rose-600 dark:bg-rose-500 dark:ring-rose-500',
  },
  income: {
    active: 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-500',
    chip: 'bg-emerald-600 text-white ring-emerald-600 dark:bg-emerald-500 dark:ring-emerald-500',
  },
}

const CHIP_OFF =
  'bg-white text-slate-600 shadow-xs ring-1 ring-slate-200 hover:ring-slate-300 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700 dark:hover:ring-slate-600'
const INPUT_CLS =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/15'

const FEE_CARDS: { key: CourseFeeGroup; sub: string }[] = [
  { key: 'hypernova', sub: `¥${feeYuan(COURSE_FEE_CENTS.hypernova)} · 全舞种` },
  { key: 'single', sub: `¥${feeYuan(COURSE_FEE_CENTS['single:one'])} 起` },
  { key: 'trio', sub: `¥${feeYuan(COURSE_FEE_CENTS['trio:one'])} 起` },
]

const emptyDraft = (dance: string): MemberDraft => ({ name: '', sid: '', dance })

/**
 * 记账表单本体。`initial` 为空即新建;传一条流水则由 txToDraft 反推全部字段进入编辑态。
 * 编辑态必须按 id 挂载(见文件末 EntryPage 的 key):lazy initializer 只在首帧读一次 initial。
 */
function EntryForm({ initial }: { initial?: Tx }) {
  const { addTx, updateTx, error, txs } = useLedger()
  const navigate = useNavigate()
  /** 编辑态的初始草稿;新建时为 null */
  const draft = initial ? txToDraft(initial) : null

  const [type, setType] = useState<TxType>(() => draft?.type ?? 'expense')
  const [amount, setAmount] = useState(() => draft?.amount ?? '')
  const [category, setCategory] = useState<string | null>(() => draft?.category ?? null)
  const [custom, setCustom] = useState(() => draft?.custom ?? '')
  const [note, setNote] = useState(() => draft?.note ?? '')
  const [date, setDate] = useState(() => draft?.date ?? todayISO())
  const [saved, setSaved] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const submittingRef = useRef(false)

  useEffect(() => {
    if (!saved) return
    const timer = window.setTimeout(() => setSaved(false), 1800)
    return () => window.clearTimeout(timer)
  }, [saved])

  // 课程缴费面板(仅收入态显示):预填金额与分类,所有字段仍可手改
  const [feeGroup, setFeeGroup] = useState<CourseFeeGroup | null>(() => draft?.feeGroup ?? null)
  const [singleDance, setSingleDance] = useState<string | null>(() => draft?.singleDance ?? null)
  const [trioScope, setTrioScope] = useState<'one' | 'all' | null>(() => draft?.trioScope ?? null)
  const [members, setMembers] = useState<MemberDraft[]>(() => draft?.members ?? [])
  const [csvMode, setCsvMode] = useState(false)
  const [csvText, setCsvText] = useState('')
  /** 粘贴格式模板;空串 = 默认格式 {sid},{name}[,{dance}] */
  const [csvTemplate, setCsvTemplate] = useState('')
  /** 收入下的二级模式:课程缴费是主要收入来源,默认展示;其他收入走自由表单 */
  const [incomeMode, setIncomeMode] = useState<'fee' | 'free'>(() => draft?.incomeMode ?? 'fee')
  /** 支出下的二级模式:课程费用是主要支出来源,默认展示;其他支出走自由表单 */
  const [expenseMode, setExpenseMode] = useState<'course' | 'free'>(() => draft?.expenseMode ?? 'course')
  /** 课程费用模式下已选舞种,选中即预填金额 */
  const [expenseDance, setExpenseDance] = useState<(typeof DANCES)[number] | null>(
    () => draft?.expenseDance ?? null,
  )
  /** 基于上课时间配置的智能课费推荐(仅新建态生效) */
  const [scheduleSlots] = useState(loadScheduleSlots)
  const [dismissedKeys, setDismissedKeys] = useState<ReadonlySet<string>>(() =>
    loadDismissedSuggestions(),
  )
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0)
  const [mountTime] = useState(() => new Date())

  const suggestions = useMemo(() => {
    if (initial || !txs) return []
    return matchCourseSuggestions(scheduleSlots, txs, mountTime, dismissedKeys)
  }, [initial, txs, scheduleSlots, mountTime, dismissedKeys])

  /** 仅在新建模式且用户尚未输入金额与备注时展示,避免干扰手动录入 */
  const showSuggestion = !initial && amount.trim() === '' && note.trim() === '' && suggestions.length > 0
  const activeSuggestion: CourseSuggestion | null = showSuggestion
    ? suggestions[Math.min(activeSuggestionIdx, suggestions.length - 1)]
    : null

  function applySuggestion(s: CourseSuggestion) {
    setType('expense')
    setExpenseMode('course')
    setExpenseDance(s.dance)
    setAmount(feeYuan(s.amountCents))
    setDate(s.classDate)
    setSaved(false)
  }

  function skipSuggestion(s: CourseSuggestion) {
    setDismissedKeys(dismissSuggestion(s.key))
    setActiveSuggestionIdx(0)
  }
  /** 合记多节课次,默认 1 节;仅 >1 时写入 metadata.sessions */
  const [expenseSessions, setExpenseSessions] = useState<number>(
    () => draft?.expenseSessions ?? 1,
  )
  const cents = yuanToCents(amount)
  /** 总余额:txs 未就绪时为 null,避免误显示 ¥0.00;记账成功后随 txs 刷新 */
  const balanceCents = txs ? summarize(txs).balanceCents : null
  /** 金额三层排版:¥ 小灰、整数大、小数小灰 */
  const [balanceInt, balanceFrac] =
    balanceCents !== null ? centsToYuan(balanceCents).split('.') : ['', '']
  const customCategory = custom.trim()
  const isFeeMode = type === 'income' && incomeMode === 'fee'
  const isCourseExpense = type === 'expense' && expenseMode === 'course'
  const finalCategory = isFeeMode
    ? '缴费收入'
    : isCourseExpense
      ? '课程费用'
      : customCategory || category

  const withDance = feeGroup === 'trio' && trioScope === 'one'
  const memberTemplate =
    csvTemplate.trim() === '' ? defaultMemberTemplate(withDance) : csvTemplate
  const templateError = isFeeMode && csvMode ? validateMemberTemplate(memberTemplate, withDance) : null
  const csvParsed =
    isFeeMode && feeGroup !== null && csvMode ? parseMemberLines(csvText, withDance, memberTemplate) : null
  /** 粘贴文本可填入表单:模板有效、解析零错误且人数与档位匹配 */
  const csvApplyable =
    templateError === null &&
    csvParsed !== null &&
    csvParsed.errors.length === 0 &&
    csvParsed.members.length === (feeGroup === 'trio' ? 3 : 1)

  const feePanelOpen =
    feeGroup === 'hypernova' ||
    (feeGroup === 'single' && singleDance !== null) ||
    (feeGroup === 'trio' && trioScope !== null)
  const feeReady =
    !isFeeMode ||
    !feeGroup ||
    (feePanelOpen &&
      members.length === (feeGroup === 'trio' ? 3 : 1) &&
      members.every(m => m.name.trim() !== '' && m.sid.trim() !== '' && (!withDance || isDance(m.dance))))

  const valid =
    cents !== null && cents > 0 && finalCategory !== null && feeReady && (!isCourseExpense || expenseDance !== null)
  function chooseFeeGroup(g: CourseFeeGroup | null) {
    setFeeGroup(g)
    setSingleDance(null)
    setTrioScope(null)
    setCsvMode(false)
    setCsvText('')
    setCsvTemplate('')
    setMembers(
      g === null ? [] : g === 'trio' ? [emptyDraft(''), emptyDraft(''), emptyDraft('')] : [emptyDraft('all')],
    )
    if (g === 'hypernova') setAmount(feeYuan(COURSE_FEE_CENTS.hypernova))
    setSaved(false)
  }

  function chooseSingleDance(d: string) {
    setSingleDance(d)
    setAmount(feeYuan(d === 'all' ? COURSE_FEE_CENTS['single:all'] : COURSE_FEE_CENTS['single:one']))
    setSaved(false)
  }

  function chooseTrioScope(s: 'one' | 'all') {
    setTrioScope(s)
    setAmount(feeYuan(s === 'all' ? COURSE_FEE_CENTS['trio:all'] : COURSE_FEE_CENTS['trio:one']))
    setMembers(ms => ms.map(m => ({ ...m, dance: s === 'all' ? 'all' : '' })))
    if (csvMode) {
      setCsvText('')
      setCsvTemplate('')
    }
    setSaved(false)
  }

  function chooseExpenseDance(d: (typeof DANCES)[number]) {
    setExpenseDance(d)
    setAmount(feeYuan(COURSE_EXPENSE_CENTS[d] * expenseSessions))
    setSaved(false)
  }

  function changeExpenseSessions(next: number) {
    const clamped = Math.max(1, Math.min(20, next))
    if (expenseDance) {
      const prevExpected = feeYuan(COURSE_EXPENSE_CENTS[expenseDance] * expenseSessions)
      if (amount === '' || amount === prevExpected) {
        setAmount(feeYuan(COURSE_EXPENSE_CENTS[expenseDance] * clamped))
      }
    }
    setExpenseSessions(clamped)
    setSaved(false)
  }

  function setMember(i: number, patch: Partial<MemberDraft>) {
    setMembers(ms => ms.map((m, j) => (j === i ? { ...m, ...patch } : m)))
  }

  function toggleCsv() {
    if (!csvMode) {
      setCsvText(memberLines(members, withDance, memberTemplate))
      setCsvMode(true)
    } else {
      // 手动退出粘贴 = 取消:未解析的文本不写入,填入只走 applyCsv
      setCsvMode(false)
      setCsvText('')
    }
  }

  /** 粘贴 → 表单:解析结果写入表单字段,核对与修改都在表单里做 */
  function applyCsv() {
    if (!csvApplyable || !csvParsed) return
    setMembers(csvParsed.members)
    setCsvMode(false)
    setCsvText('')
    setSaved(false)
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submittingRef.current || !valid || cents === null || !finalCategory) return
    submittingRef.current = true
    setSubmitting(true)
    setSubmitError(null)
    let metadata: Record<string, unknown> = {}
    if (isFeeMode && feeGroup) {
      const feeMembers: CourseFeeMember[] = members.map(m => ({
        name: stripInvisible(m.name).trim(),
        sid: stripInvisible(m.sid).trim(),
        dance:
          feeGroup === 'hypernova' || (feeGroup === 'trio' && trioScope === 'all')
            ? 'all'
            : feeGroup === 'single'
              ? (singleDance as CourseFeeMember['dance'])
              : (m.dance as CourseFeeMember['dance']),
      }))
      metadata = { kind: 'course-fee', group: feeGroup, members: feeMembers }
    } else if (isCourseExpense && expenseDance) {
      metadata =
        expenseSessions > 1
          ? { kind: 'course-expense', dance: expenseDance, sessions: expenseSessions }
          : { kind: 'course-expense', dance: expenseDance }
    }
    const input = {
      type,
      amountCents: cents,
      category: finalCategory,
      note: stripInvisible(note).trim() || null,
      occurredAt: date,
      metadata,
    }
    try {
      // 编辑态:整条覆盖后回流水页;不做「连续记账」的清空
      if (initial) {
        await updateTx(initial.id, input)
        navigate('/ledger')
        return
      }
      await addTx(input)
      setSaved(true)
      // 保留类型、分类与缴费档,方便连续记账;只清金额与缴费人
      setAmount('')
      setNote('')
      setExpenseSessions(1)
      setMembers(ms => ms.map(m => ({ ...m, name: '', sid: '' })))
      setCsvText('')
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err))
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="page-enter space-y-5">
      {initial && (
        <div className="flex items-baseline justify-between px-1">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">编辑流水</p>
          <p className="text-xs text-slate-400 dark:text-slate-500">
            记录于 {new Date(initial.createdAt).toLocaleString('zh-CN')}
          </p>
        </div>
      )}
      <button
        type="button"
        onClick={() => navigate('/ledger')}
        title="查看流水明细"
        className="relative flex w-full cursor-pointer items-center justify-between overflow-hidden rounded-3xl bg-slate-900 px-5 py-4 text-left text-white ring-1 ring-slate-900/10 transition-colors hover:bg-slate-800/95 dark:bg-slate-900 dark:ring-slate-800 dark:hover:bg-slate-800/80"
      >
        <p className="relative text-sm text-slate-300">NOVA 余额</p>
        {balanceCents === null ? (
          <span
            aria-label="余额加载中"
            className="relative h-8 w-28 animate-pulse rounded-lg bg-white/10"
          />
        ) : (
          <div className="relative flex items-center gap-2">
            <p
              className={`text-2xl font-semibold tracking-tight tabular-nums ${
                balanceCents < 0 ? 'text-rose-400' : 'text-white'
              }`}
            >
              <span
                className={`text-base font-normal ${
                  balanceCents < 0 ? 'text-rose-400/70' : 'text-slate-400'
                }`}
              >
                ¥
              </span>
              {balanceInt}
              <span
                className={`text-base font-normal ${
                  balanceCents < 0 ? 'text-rose-400/70' : 'text-slate-400'
                }`}
              >
                .{balanceFrac}
              </span>
            </p>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-slate-400"
              aria-hidden
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </div>
        )}
      </button>

      {/* 智能课费推荐胶囊:非阻塞、支持跨零点回填、多舞种切换与单次跳过 */}
      {activeSuggestion && (
        <div className="rounded-2xl bg-indigo-50/90 p-3.5 ring-1 ring-indigo-200/80 dark:bg-indigo-950/40 dark:ring-indigo-800/60">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-indigo-950 dark:text-indigo-100">
                {activeSuggestion.label},要记一笔课程费用（¥{feeYuan(activeSuggestion.amountCents)}）吗?
              </p>
              {activeSuggestion.isCrossMidnight && (
                <p className="mt-0.5 text-xs text-indigo-700/80 dark:text-indigo-300/80">
                  已过零点,一键填入后日期将自动回填为 {formatDate(activeSuggestion.classDate)}
                </p>
              )}
            </div>
          </div>

          {suggestions.length > 1 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestions.map((s, idx) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setActiveSuggestionIdx(idx)}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors ${
                    s.key === activeSuggestion.key
                      ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                      : 'bg-white/80 text-indigo-700 ring-1 ring-indigo-200 hover:bg-white dark:bg-slate-900 dark:text-indigo-300 dark:ring-indigo-800 dark:hover:bg-slate-800'
                  }`}
                >
                  {DANCE_LABEL[s.dance]}
                </button>
              ))}
            </div>
          )}

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => applySuggestion(activeSuggestion)}
              className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-500 active:scale-[0.98] dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              一键填入
            </button>
            <button
              type="button"
              onClick={() => skipSuggestion(activeSuggestion)}
              className="rounded-xl px-3 py-1.5 text-xs font-medium text-indigo-700/80 transition-colors hover:bg-indigo-100/80 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
            >
              跳过本次
            </button>
          </div>
        </div>
      )}

      {/* 类型切换 + 二级模式 */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100/90 p-1 dark:bg-slate-900 dark:ring-1 dark:ring-slate-800">
          {(['expense', 'income'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setType(t)
                setSaved(false)
              }}
              className={`rounded-xl py-2.5 text-sm font-medium transition-all ${
                type === t
                  ? TYPE_STYLE[t].active
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {TYPE_LABEL[t]}
            </button>
          ))}
        </div>

        {/* 二级模式:收入 课程缴费(默认) | 其他收入;支出 课程费用(默认) | 其他支出 */}
        {(() => {
          const chips =
            type === 'income'
              ? ([['fee', '课程缴费'], ['free', '其他收入']] as const)
              : ([['course', '课程费用'], ['free', '其他支出']] as const)
          const mode = type === 'income' ? incomeMode : expenseMode
          return (
            <div className="flex justify-center">
              <div className="inline-flex rounded-full bg-slate-100/90 p-0.5 text-xs font-medium dark:bg-slate-900 dark:ring-1 dark:ring-slate-800">
                {chips.map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      if (type === 'income') setIncomeMode(m as 'fee' | 'free')
                      else setExpenseMode(m as 'course' | 'free')
                      setSaved(false)
                    }}
                    className={`rounded-full px-3.5 py-1.5 transition-all ${
                      mode === m
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )
        })()}
      </div>

      {/* 课程费用(支出默认模式):卡片选舞种,选中即预填课时费,分类固定为课程费用 */}
      {isCourseExpense && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DANCES.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => chooseExpenseDance(d)}
                className={`rounded-2xl px-3 py-2.5 text-left transition-all active:scale-[0.98] ${
                  expenseDance === d
                    ? 'bg-rose-50 ring-2 ring-rose-500 dark:bg-rose-950/50 dark:ring-rose-400'
                    : 'bg-white ring-1 ring-slate-200 hover:ring-slate-300 dark:bg-slate-900 dark:ring-slate-800 dark:hover:ring-slate-700'
                }`}
              >
                <p
                  className={`text-sm font-semibold ${
                    expenseDance === d
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {DANCE_LABEL[d]}
                </p>
                <p className="mt-0.5 text-xs tabular-nums text-slate-400 dark:text-slate-500">
                  ¥{feeYuan(COURSE_EXPENSE_CENTS[d])}
                </p>
              </button>
            ))}
          </div>
          {expenseDance && (
            <div className="flex items-center justify-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>合记课次</span>
              <div className="inline-flex items-center rounded-full bg-white shadow-xs ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
                <button
                  type="button"
                  disabled={expenseSessions <= 1}
                  onClick={() => changeExpenseSessions(expenseSessions - 1)}
                  className="rounded-full px-2.5 py-1 text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  −
                </button>
                <span className="min-w-12 text-center font-medium tabular-nums text-slate-700 dark:text-slate-200">
                  {expenseSessions} 节
                </span>
                <button
                  type="button"
                  disabled={expenseSessions >= 20}
                  onClick={() => changeExpenseSessions(expenseSessions + 1)}
                  className="rounded-full px-2.5 py-1 text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  +
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 金额 */}
      <div className="flex items-baseline justify-center gap-2 py-2">
        <span className="text-2xl font-medium text-slate-300 dark:text-slate-600">¥</span>
        <input
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value)
            setSaved(false)
          }}
          inputMode="decimal"
          placeholder="0.00"
          autoFocus
          className="w-48 border-none bg-transparent text-center text-5xl! font-semibold tracking-tight text-slate-900 outline-none placeholder:text-slate-200 dark:text-slate-100 dark:placeholder:text-slate-700"
        />
      </div>
      {amount !== '' && cents === null && (
        <p className="text-center text-sm text-red-600 dark:text-red-400">
          金额格式:最多两位小数,如 45.5
        </p>
      )}

      {/* 课程缴费(收入默认模式):卡片选档,预填金额,分类固定为缴费收入 */}
      {isFeeMode && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {FEE_CARDS.map(c => (
              <button
                key={c.key}
                type="button"
                onClick={() => chooseFeeGroup(feeGroup === c.key ? null : c.key)}
                className={`rounded-2xl px-3 py-3 text-left transition-all active:scale-[0.98] ${
                  feeGroup === c.key
                    ? 'bg-emerald-50 ring-2 ring-emerald-500 dark:bg-emerald-950/50 dark:ring-emerald-400'
                    : 'bg-white ring-1 ring-slate-200 hover:ring-slate-300 dark:bg-slate-900 dark:ring-slate-800 dark:hover:ring-slate-700'
                }`}
              >
                <p
                  className={`text-sm font-semibold ${
                    feeGroup === c.key
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {FEE_GROUP_LABEL[c.key]}
                </p>
                <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">{c.sub}</p>
              </button>
            ))}
          </div>

          {feeGroup === 'single' && (
            <div className="flex flex-wrap justify-center gap-2">
              {(['all', ...DANCES] as const).map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => chooseSingleDance(d)}
                  className={`rounded-full px-3 py-1.5 text-xs transition-all active:scale-95 ${
                    singleDance === d
                      ? TYPE_STYLE.income.chip
                      : d === 'all'
                        ? `${CHIP_OFF} font-medium ring-slate-300 dark:ring-slate-600`
                        : CHIP_OFF
                  }`}
                >
                  {d === 'all' ? `${DANCE_LABEL.all} ¥${feeYuan(COURSE_FEE_CENTS['single:all'])}` : DANCE_LABEL[d]}
                </button>
              ))}
            </div>
          )}

          {feeGroup === 'trio' && (
            <div className="flex flex-wrap justify-center gap-2">
              {([['one', '单舞种'], ['all', '全舞种']] as const).map(([s, label]) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => chooseTrioScope(s)}
                  className={`rounded-full px-4 py-2 text-sm transition-all active:scale-95 ${
                    trioScope === s ? TYPE_STYLE.income.chip : CHIP_OFF
                  }`}
                >
                  {label} ¥{feeYuan(s === 'all' ? COURSE_FEE_CENTS['trio:all'] : COURSE_FEE_CENTS['trio:one'])}
                </button>
              ))}
            </div>
          )}

          {feeGroup && feePanelOpen && (
            <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400 dark:text-slate-500">
                  缴费人{feeGroup === 'trio' ? ' · 3 人' : ''} · 学号必填
                </p>
                <button
                  type="button"
                  onClick={toggleCsv}
                  className="text-xs font-medium text-indigo-600 transition-colors hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
                >
                  {csvMode ? '取消粘贴' : '切换为粘贴'}
                </button>
              </div>

              {csvMode ? (
                <div className="space-y-1.5">
                  <textarea
                    value={csvText}
                    onChange={e => setCsvText(e.target.value)}
                    rows={feeGroup === 'trio' ? 3 : 2}
                    placeholder={withDance ? '1222222,alice,waacking' : '1222222,alice'}
                    className={`${INPUT_CLS} font-mono`}
                  />
                  <p className="text-xs text-slate-400 dark:text-slate-500">
                    一行一人,格式决定怎么解析;留空即 {withDance ? '学号,姓名,舞种' : '学号,姓名'}
                  </p>
                  <div className="flex items-center gap-1">
                    <input
                      value={csvTemplate}
                      onChange={e => setCsvTemplate(stripInvisible(e.target.value))}
                      placeholder={defaultMemberTemplate(withDance)}
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
                    />
                    {['{sid}', '{name}', ...(withDance ? ['{dance}'] : [])].map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setCsvTemplate(t => t + p)}
                        className="shrink-0 rounded-lg bg-slate-100 px-2 py-1.5 font-mono text-xs text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                  {templateError && <p className="text-xs text-red-600 dark:text-red-400">{templateError}</p>}
                  {csvParsed && csvParsed.errors.length > 0 && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      第 {csvParsed.errors.map(e => e.line).join('、')} 行格式不对
                    </p>
                  )}
                  {csvParsed && csvParsed.errors.length === 0 && !csvApplyable && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      已识别 {csvParsed.members.length} 人,
                      {feeGroup === 'trio' ? '三人抱团需要 3 人' : '该档位需要 1 人'}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={applyCsv}
                    disabled={!csvApplyable}
                    className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-indigo-500 active:scale-[0.98] disabled:opacity-30 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                  >
                    解析并填入表单
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {members.map((m, i) => (
                    <div key={i} className={`grid gap-2 ${withDance ? 'grid-cols-[1fr_1fr_5.5rem]' : 'grid-cols-2'}`}>
                      <input
                        value={m.name}
                        onChange={e => setMember(i, { name: stripInvisible(e.target.value) })}
                        placeholder="姓名"
                        className={INPUT_CLS}
                      />
                      <input
                        value={m.sid}
                        onChange={e => setMember(i, { sid: stripInvisible(e.target.value) })}
                        placeholder="学号"
                        className={INPUT_CLS}
                      />
                      {withDance && (
                        <select
                          value={m.dance}
                          onChange={e => setMember(i, { dance: e.target.value })}
                          className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm text-slate-700 outline-none transition focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:focus:border-indigo-400"
                        >
                          <option value="" disabled>
                            舞种
                          </option>
                          {DANCES.map(d => (
                            <option key={d} value={d}>
                              {DANCE_LABEL[d]}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 分类(仅自由模式):课程缴费/课程费用模式下分类固定 */}
      {!isFeeMode && !isCourseExpense && (
      <div className="space-y-3">
      <div className="flex flex-wrap justify-center gap-2">
        {CATEGORIES[type].map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => {
              setCategory(c)
              setCustom('')
              setSaved(false)
            }}
            className={`rounded-full px-4 py-2 text-sm transition-all active:scale-95 ${
              !customCategory && category === c ? TYPE_STYLE[type].chip : CHIP_OFF
            }`}
          >
            {c}
          </button>
        ))}

      </div>
      <input
        value={custom}
        onChange={(e) => setCustom(stripInvisible(e.target.value))}
        placeholder="自定义分类(可选,填写时优先使用)"
        className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/15"
      />
      </div>
      )}

      {/* 备注 + 日期 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
        <input
          value={note}
          onChange={(e) => setNote(stripInvisible(e.target.value))}
          placeholder="备注(可选)"
          className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/15"
        />
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/15"
        />
      </div>

      {(submitError || error) && (
        <p className="text-center text-sm text-red-600 dark:text-red-400">{submitError ?? error}</p>
      )}

      <div className="space-y-2">
        <button
          type="submit"
          disabled={submitting || !valid}
          aria-busy={submitting}
          className={`w-full rounded-2xl py-4 text-base font-semibold text-white shadow-xs transition-all active:scale-[0.98] ${
            saved
              ? 'bg-emerald-600 dark:bg-emerald-500'
              : submitting
                ? 'cursor-wait bg-indigo-600 opacity-85 dark:bg-indigo-500'
                : 'bg-indigo-600 hover:bg-indigo-500 disabled:opacity-30 dark:bg-indigo-500 dark:hover:bg-indigo-400'
          }`}
        >
          {submitting ? (
            <span className="inline-flex items-center justify-center gap-2">
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <path
                  className="opacity-90"
                  fill="currentColor"
                  d="M4 12a8 8 0 0 1 8-8v3a5 5 0 0 0-5 5H4z"
                />
              </svg>
              保存中…
            </span>
          ) : saved ? (
            '已记录 ✓'
          ) : initial ? (
            '保存修改'
          ) : (
            '保存'
          )}
        </button>
        {initial && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => navigate('/ledger')}
            className="w-full rounded-2xl py-3 text-sm font-medium text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800/70"
          >
            取消
          </button>
        )}
      </div>
    </form>
  )
}

/**
 * 路由入口:`/` 新建,`/entry/:id` 编辑。
 * 编辑时必须等 txs 就绪再挂载 EntryForm —— lazy initializer 首帧要读到那条流水。
 */
export function EntryPage() {
  const { txs } = useLedger()
  const { id } = useParams()
  if (!id) return <EntryForm />
  if (!txs) return <p className="text-center text-sm text-slate-400 dark:text-slate-500">加载中…</p>
  const tx = txs.find((t) => t.id === id)
  if (!tx)
    return (
      <div className="page-enter py-16 text-center">
        <p className="text-sm text-slate-400 dark:text-slate-500">记录不存在或已被删除</p>
        <Link
          to="/ledger"
          className="mt-2 inline-block text-sm text-indigo-600 transition-colors hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
        >
          返回流水
        </Link>
      </div>
    )
  return <EntryForm key={tx.id} initial={tx} />
}
