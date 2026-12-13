import { useState } from 'react'
import { DANCE_LABEL, DANCES } from '../core/fees'
import {
  WEEKDAY_LABELS,
  WEEKDAY_ORDER,
  exportScheduleConfig,
  importScheduleConfig,
  loadScheduleSlots,
  saveScheduleSlots,
  type ClassScheduleSlot,
  type ScheduleDance,
  type Weekday,
} from '../core/schedule'

export function ScheduleSection() {
  const [slots, setSlots] = useState<ClassScheduleSlot[]>(loadScheduleSlots)
  const [copied, setCopied] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importText, setImportText] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState<string | null>(null)

  function commit(updater: (prev: ClassScheduleSlot[]) => ClassScheduleSlot[]) {
    setSlots((prev) => {
      const next = updater(prev)
      saveScheduleSlots(next)
      return next
    })
  }

  function addSlot() {
    const used = new Set(slots.map((s) => s.dance))
    const nextDance: ScheduleDance = DANCES.find((d) => !used.has(d)) ?? DANCES[0]
    commit((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        dance: nextDance,
        weekday: 4,
        startTime: '19:30',
        enabled: true,
      },
    ])
  }

  function updateSlot(id: string, patch: Partial<ClassScheduleSlot>) {
    commit((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }

  function removeSlot(id: string) {
    commit((prev) => prev.filter((s) => s.id !== id))
  }

  async function onCopyConfig() {
    try {
      await navigator.clipboard.writeText(exportScheduleConfig(slots))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      window.alert('复制失败,请重试')
    }
  }

  function onApplyImport() {
    setImportError(null)
    setImportSuccess(null)
    const res = importScheduleConfig(importText)
    if (res.error) {
      setImportError(res.error)
      return
    }
    commit(() => res.slots)
    setImportText('')
    setImporting(false)
    setImportSuccess(`已导入 ${res.slots.length} 条上课时间`)
    window.setTimeout(() => setImportSuccess(null), 2200)
  }

  return (
    <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 pb-2.5 pt-4 dark:border-slate-800">
        <div>
          <h2 className="text-xs font-medium text-slate-400 dark:text-slate-500">舞种上课时间</h2>
          <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
            开课后至次日 05:00 打开记账页自动推荐课费支出,支持跨零点回填日期
          </p>
        </div>
      </div>

      {slots.length === 0 ? (
        <div className="px-4 py-5 text-center">
          <p className="text-xs text-slate-400 dark:text-slate-500">尚未配置上课时间</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {slots.map((slot) => (
            <li
              key={slot.id}
              className={`flex flex-wrap items-center gap-2 px-4 py-3 ${
                slot.enabled ? '' : 'opacity-55'
              }`}
            >
              <select
                aria-label="舞种"
                value={slot.dance}
                onChange={(e) => updateSlot(slot.id, { dance: e.target.value as ScheduleDance })}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:focus:border-indigo-400"
              >
                {DANCES.map((d) => (
                  <option key={d} value={d}>
                    {DANCE_LABEL[d]}
                  </option>
                ))}
              </select>

              <select
                aria-label="星期"
                value={slot.weekday}
                onChange={(e) =>
                  updateSlot(slot.id, { weekday: Number(e.target.value) as Weekday })
                }
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:focus:border-indigo-400"
              >
                {WEEKDAY_ORDER.map((wd) => (
                  <option key={wd} value={wd}>
                    {WEEKDAY_LABELS[wd]}
                  </option>
                ))}
              </select>

              <input
                aria-label="上课时间"
                type="time"
                value={slot.startTime}
                onChange={(e) => updateSlot(slot.id, { startTime: e.target.value })}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:focus:border-indigo-400"
              />

              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={slot.enabled}
                  onClick={() => updateSlot(slot.id, { enabled: !slot.enabled })}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    slot.enabled
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60'
                      : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                  }`}
                >
                  {slot.enabled ? '启用' : '停用'}
                </button>
                <button
                  type="button"
                  aria-label="删除该条上课时间"
                  onClick={() => removeSlot(slot.id)}
                  className="rounded-lg px-1.5 py-1 text-xs text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-500 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                >
                  删除
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3 dark:border-slate-800">
        <button
          type="button"
          onClick={addSlot}
          className="rounded-full bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
        >
          + 添加上课时间
        </button>
        {slots.length > 0 && (
          <button
            type="button"
            onClick={onCopyConfig}
            className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            {copied ? '已复制配置 ✓' : '复制配置'}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setImporting((v) => !v)
            setImportError(null)
          }}
          className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          {importing ? '取消导入' : '导入配置'}
        </button>
      </div>

      {importSuccess && (
        <p className="border-t border-slate-100 bg-emerald-50 px-4 py-2 text-xs text-emerald-700 dark:border-slate-800 dark:bg-emerald-950/50 dark:text-emerald-300">
          {importSuccess}
        </p>
      )}

      {importing && (
        <div className="space-y-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={3}
            placeholder='粘贴其他干事复制的课表配置 JSON(如 {"v":1,"slots":[...]})'
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
          />
          {importError && <p className="text-xs text-red-600 dark:text-red-400">{importError}</p>}
          <button
            type="button"
            disabled={!importText.trim()}
            onClick={onApplyImport}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            解析并覆盖课表
          </button>
        </div>
      )}
    </section>
  )
}
