import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { usePreferences, type ThemeMode } from '../state/preferences'
import { Supernova } from './supernova'

function Icon({ name }: { name: 'plus' | 'list' | 'users' | 'dots' }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  if (name === 'plus')
    return (
      <svg {...common}>
        <path d="M12 5v14M5 12h14" />
      </svg>
    )
  if (name === 'list')
    return (
      <svg {...common}>
        <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
      </svg>
    )
  if (name === 'users')
    return (
      <svg {...common}>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    )
  return (
    <svg {...common}>
      <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={2.4} />
    </svg>
  )
}

function ThemeToggleIcon({ mode }: { mode: ThemeMode }) {
  const common = {
    width: 15,
    height: 15,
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

const TABS = [
  { to: '/', label: '记账', end: true, icon: 'plus' },
  { to: '/ledger', label: '流水', end: false, icon: 'list' },
  { to: '/people', label: '人员', end: false, icon: 'users' },
  { to: '/more', label: '更多', end: false, icon: 'dots' },
] as const
const SB_KEY = 'nova.sidebar-width'
const SB_MIN = 200
const SB_MAX = 400
const SB_DEFAULT = 240
/** 移动端底部 tab / 桌面端左侧栏 */
export function Layout() {
  const { theme, resolvedTheme, setTheme } = usePreferences()
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(SB_KEY))
    return Number.isFinite(saved) && saved > 0
      ? Math.min(SB_MAX, Math.max(SB_MIN, Math.round(saved)))
      : SB_DEFAULT
  })

  function startDrag(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault()
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    let latest = width
    const move = (ev: PointerEvent) => {
      latest = Math.min(SB_MAX, Math.max(SB_MIN, Math.round(ev.clientX)))
      setWidth(latest)
    }
    const up = () => {
      handle.releasePointerCapture(e.pointerId)
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      localStorage.setItem(SB_KEY, String(latest))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
  }

  const nextTheme = THEME_CYCLE[theme]

  return (
    <div
      className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      style={{ '--sb-w': `${width}px` } as React.CSSProperties}
    >
      {/* 桌面侧栏 */}
      <aside className="group fixed inset-y-0 left-0 hidden w-[var(--sb-w)] flex-col gap-1 border-r border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:flex">
        <div className="mb-8 px-2 pt-2">
          <Supernova width={140} variant={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        </div>
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-slate-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100/80 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
              }`
            }
          >
            <Icon name={t.icon} />
            {t.label}
          </NavLink>
        ))}
        <div className="mt-auto flex items-center justify-between px-2 pb-1">
          <span className="text-[11px] text-slate-400 dark:text-slate-500">v0.1</span>
          <button
            type="button"
            onClick={() => setTheme(nextTheme)}
            title={`主题：${THEME_LABEL[theme]}（点击切换为${THEME_LABEL[nextTheme]}）`}
            aria-label={`切换主题，当前${THEME_LABEL[theme]}`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <ThemeToggleIcon mode={theme} />
            <span>{THEME_LABEL[theme]}</span>
          </button>
        </div>
        <div
          className="group/resize absolute inset-y-0 -right-1.5 z-10 hidden w-3 cursor-col-resize items-stretch justify-center md:flex"
          title="拖动调整侧栏宽度"
          onPointerDown={startDrag}
        >
          <span className="w-0.5 rounded-full bg-transparent transition-colors group-hover/resize:bg-indigo-400/60" />
        </div>
      </aside>
      <main className="md:pl-[var(--sb-w)]">
        <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-6 md:px-8 md:py-10">
          <Outlet />
        </div>
      </main>

      {/* 移动底部导航 */}
      <nav className="fixed inset-x-0 bottom-0 border-t border-slate-200/80 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 md:hidden">
        <div className="mx-auto flex max-w-2xl">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                `flex flex-1 flex-col items-center gap-1 py-2.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`
              }
            >
              <Icon name={t.icon} />
              {t.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
