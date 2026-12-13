import { useSyncExternalStore } from 'react'

export type ThemeMode = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'
export type MotionMode = 'system' | 'reduce' | 'full'

export interface PreferencesSnapshot {
  theme: ThemeMode
  resolvedTheme: ResolvedTheme
  motion: MotionMode
  reducedMotion: boolean
}

const THEME_KEY = 'nova.theme'
const MOTION_KEY = 'nova.motion'

const THEME_COLOR_LIGHT = '#f8fafc'
const THEME_COLOR_DARK = '#020617'

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // ignore storage errors (private browsing / disabled storage)
  }
}

function readThemeMode(): ThemeMode {
  const raw = readStorage(THEME_KEY)
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system'
}

function readMotionMode(): MotionMode {
  const raw = readStorage(MOTION_KEY)
  return raw === 'reduce' || raw === 'full' || raw === 'system' ? raw : 'system'
}

let themeMql: MediaQueryList | null = null
let motionMql: MediaQueryList | null = null

function getThemeMql(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  themeMql ??= window.matchMedia('(prefers-color-scheme: dark)')
  return themeMql
}

function getMotionMql(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  motionMql ??= window.matchMedia('(prefers-reduced-motion: reduce)')
  return motionMql
}

function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode
  return getThemeMql()?.matches ? 'dark' : 'light'
}

function resolveReducedMotion(mode: MotionMode): boolean {
  if (mode === 'reduce') return true
  if (mode === 'full') return false
  return getMotionMql()?.matches ?? false
}

function buildSnapshot(theme: ThemeMode, motion: MotionMode): PreferencesSnapshot {
  return {
    theme,
    resolvedTheme: resolveTheme(theme),
    motion,
    reducedMotion: resolveReducedMotion(motion),
  }
}

let snapshot: PreferencesSnapshot = buildSnapshot(readThemeMode(), readMotionMode())
const listeners = new Set<() => void>()
let initialized = false

function applyDom(next: PreferencesSnapshot): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.classList.toggle('dark', next.resolvedTheme === 'dark')
  root.classList.toggle('reduce-motion', next.reducedMotion)
  root.classList.toggle('motion-full', next.motion === 'full')
  root.style.colorScheme = next.resolvedTheme

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) {
    meta.content = next.resolvedTheme === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT
  }
}

function updateSnapshot(theme: ThemeMode, motion: MotionMode): void {
  const next = buildSnapshot(theme, motion)
  const changed =
    next.theme !== snapshot.theme ||
    next.resolvedTheme !== snapshot.resolvedTheme ||
    next.motion !== snapshot.motion ||
    next.reducedMotion !== snapshot.reducedMotion
  snapshot = next
  applyDom(snapshot)
  if (changed) {
    for (const listener of listeners) listener()
  }
}

function onSystemChange(): void {
  updateSnapshot(snapshot.theme, snapshot.motion)
}

/** Initialize DOM classes and subscribe to OS color-scheme / reduced-motion changes. */
export function initPreferences(): void {
  updateSnapshot(readThemeMode(), readMotionMode())
  if (initialized) return
  initialized = true
  getThemeMql()?.addEventListener('change', onSystemChange)
  getMotionMql()?.addEventListener('change', onSystemChange)
}

export function setTheme(mode: ThemeMode): void {
  writeStorage(THEME_KEY, mode)
  updateSnapshot(mode, snapshot.motion)
}

export function setMotion(mode: MotionMode): void {
  writeStorage(MOTION_KEY, mode)
  updateSnapshot(snapshot.theme, mode)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): PreferencesSnapshot {
  return snapshot
}

export function usePreferences(): PreferencesSnapshot & {
  setTheme: (mode: ThemeMode) => void
  setMotion: (mode: MotionMode) => void
} {
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return {
    ...current,
    setTheme,
    setMotion,
  }
}
