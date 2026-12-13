import { useState, type FormEvent } from 'react'
import { useLedger } from '../state/ledger'
import { usePreferences, type ThemeMode } from '../state/preferences'
import { Supernova } from './supernova'

const THEME_CYCLE: Record<ThemeMode, ThemeMode> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
}

const THEME_LABEL: Record<ThemeMode, string> = {
  system: '跟随系统',
  light: '浅色',
  dark: '深色',
}

function ThemeIcon({ mode }: { mode: ThemeMode }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  if (mode === 'light') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    )
  }
  if (mode === 'dark') {
    return (
      <svg {...common}>
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  )
}

/** 密码门:解锁后凭据缓存到 localStorage,刷新免输 */
export function LoginPage() {
  const { unlock, error } = useLedger()
  const { theme, resolvedTheme, setTheme } = usePreferences()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!password || busy) return
    setBusy(true)
    await unlock(password)
    setBusy(false)
    setPassword('')
  }

  const nextTheme = THEME_CYCLE[theme]

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-slate-50 px-6 dark:bg-slate-950">
      <button
        type="button"
        onClick={() => setTheme(nextTheme)}
        title={`主题：${THEME_LABEL[theme]}（点击切换为${THEME_LABEL[nextTheme]}）`}
        aria-label={`切换主题，当前${THEME_LABEL[theme]}`}
        className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-xs transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <ThemeIcon mode={theme} />
        <span>{THEME_LABEL[theme]}</span>
      </button>

      {/* 品牌时刻:会发声的 NOVA logo */}
      <Supernova
        width={260}
        variant={resolvedTheme === 'dark' ? 'light' : 'dark'}
        className="page-enter relative mb-10"
      />

      <form
        onSubmit={onSubmit}
        className="page-enter relative w-full max-w-sm rounded-3xl border border-slate-200/80 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900/90"
        style={{ animationDelay: '80ms' }}
      >
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            NOVA Ledger
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">输入密码解锁账本</p>
        </div>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="密码"
          autoFocus
          className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-center text-lg! tracking-widest text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-800"
        />
        {error && <p className="mt-2 text-center text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={!password || busy}
          className="mt-4 w-full rounded-xl bg-indigo-600 py-3 font-medium text-white shadow-xs transition-all hover:bg-indigo-500 active:scale-[0.98] disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          {busy ? '解锁中…' : '解锁'}
        </button>
      </form>

      <p className="relative mt-8 text-[11px] text-slate-400 dark:text-slate-500">
        把鼠标移到 NOVA 上试试
      </p>
    </div>
  )
}
