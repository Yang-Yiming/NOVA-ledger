import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLedger } from '../state/ledger'
import { usePreferences, type MotionMode, type ThemeMode } from '../state/preferences'
import { ScheduleSection } from './ScheduleSection'
import { Supernova } from './supernova'

const KIND_LABEL: Record<string, string> = {
  d1: 'Cloudflare D1(云端)',
  supabase: 'Supabase(云端)',
  localstorage: '浏览器本地',
  memory: '内存(演示)',
}

const THEME_OPTIONS: readonly { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

const MOTION_OPTIONS: readonly { value: MotionMode; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'reduce', label: '减少' },
  { value: 'full', label: '标准' },
]

export function MorePage() {
  const { txs, store, lock } = useLedger()
  const { theme, resolvedTheme, motion, setTheme, setMotion } = usePreferences()
  const navigate = useNavigate()
  const [exporting, setExporting] = useState(false)

  async function onExport() {
    if (!txs || txs.length === 0 || exporting) return
    setExporting(true)
    try {
      const { exportXlsx } = await import('../core/xlsx')
      await exportXlsx(txs)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="page-enter space-y-4">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">更多</h1>

      <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
        <h2 className="border-b border-slate-100 px-4 pb-2 pt-4 text-xs font-medium text-slate-400 dark:border-slate-800 dark:text-slate-500">
          外观
        </h2>
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
          <span className="text-slate-600 dark:text-slate-300">主题</span>
          <div className="inline-flex rounded-full bg-slate-100 p-0.5 text-xs font-medium dark:bg-slate-800">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={theme === opt.value}
                onClick={() => setTheme(opt.value)}
                className={`rounded-full px-3 py-1 transition-colors ${
                  theme === opt.value
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm dark:border-slate-800">
          <div className="min-w-0">
            <span className="block text-slate-600 dark:text-slate-300">动效</span>
            <span className="mt-0.5 block text-xs text-slate-400 dark:text-slate-500">
              关闭页面过渡与缩放动画
            </span>
          </div>
          <div className="inline-flex shrink-0 rounded-full bg-slate-100 p-0.5 text-xs font-medium dark:bg-slate-800">
            {MOTION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={motion === opt.value}
                onClick={() => setMotion(opt.value)}
                className={`rounded-full px-3 py-1 transition-colors ${
                  motion === opt.value
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
        <h2 className="border-b border-slate-100 px-4 pb-2 pt-4 text-xs font-medium text-slate-400 dark:border-slate-800 dark:text-slate-500">
          数据
        </h2>
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <span className="text-slate-600 dark:text-slate-300">存储位置</span>
          <span className="text-slate-900 dark:text-slate-100">{KIND_LABEL[store.kind]}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <span className="text-slate-600 dark:text-slate-300">记录条数</span>
          <span className="tabular-nums text-slate-900 dark:text-slate-100">{txs?.length ?? '—'}</span>
        </div>
        <button
          onClick={onExport}
          disabled={exporting || !txs?.length}
          className="w-full border-t border-slate-100 px-4 py-3.5 text-left text-sm font-medium text-indigo-600 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:text-indigo-400 dark:hover:bg-slate-800/60"
        >
          {exporting ? '导出中…' : '导出全部流水为 xlsx'}
        </button>
      </section>

      <ScheduleSection />

      <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
        <h2 className="border-b border-slate-100 px-4 pb-2 pt-4 text-xs font-medium text-slate-400 dark:border-slate-800 dark:text-slate-500">
          工具与维护
        </h2>
        <button
          onClick={() => navigate('/more/simulate')}
          className="w-full px-4 py-3.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
        >
          <span className="block text-sm font-medium text-indigo-600 dark:text-indigo-400">结余推演</span>
          <span className="mt-0.5 block text-xs text-slate-400 dark:text-slate-500">
            基于当前余额模拟课费与预算,支持一键转正与撤销
          </span>
        </button>
        <button
          onClick={() => navigate('/more/doctor')}
          className="w-full border-t border-slate-100 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
        >
          <span className="block text-sm font-medium text-indigo-600 dark:text-indigo-400">数据体检</span>
          <span className="mt-0.5 block text-xs text-slate-400 dark:text-slate-500">
            扫描不可见字符等问题,逐条审阅后修正
          </span>
        </button>
      </section>

      {store.requiresAuth && (
        <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800">
          <h2 className="border-b border-slate-100 px-4 pb-2 pt-4 text-xs font-medium text-slate-400 dark:border-slate-800 dark:text-slate-500">
            安全
          </h2>
          <button
            onClick={lock}
            className="w-full px-4 py-3.5 text-left text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
          >
            锁定账本(清除本机凭据)
          </button>
        </section>
      )}

      {/* 品牌彩蛋:悬停 logo 有声音 */}
      <div className="flex flex-col items-center gap-1 pt-8 text-center">
        <Supernova width={132} variant={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
          NOVA Ledger ·{' '}
          {store.kind === 'supabase' || store.kind === 'd1'
            ? '已连接云端账本'
            : '当前为本地数据,仅存于此设备'}
        </p>
      </div>
    </div>
  )
}
