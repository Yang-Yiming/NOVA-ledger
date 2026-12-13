import { DEFAULT_BACKEND, SUPABASE_CONFIGURED } from '../env'
import type { LedgerStore } from './interface'
import { createD1Store } from './d1'
import { createMemoryStore } from './memory'
import { createLocalstorageStore } from './localstorage'
import { createSupabaseStore } from './supabase'

export type { LedgerStore } from './interface'

export type BackendKind = 'memory' | 'localstorage' | 'supabase' | 'd1'

/** URL 参数 ?backend=… 可覆盖默认选择,便于灰度对照(?backend=d1 / ?backend=supabase)与演示 */
function resolveKind(): BackendKind {
  const q = new URLSearchParams(window.location.search).get('backend')
  if (q === 'memory' || q === 'localstorage' || q === 'supabase' || q === 'd1') return q
  if (q === 'local') return 'localstorage'
  if (DEFAULT_BACKEND === 'd1') return 'd1'
  return SUPABASE_CONFIGURED ? 'supabase' : 'localstorage'
}

let instance: LedgerStore | null = null

export function getStore(): LedgerStore {
  if (!instance) {
    const kind = resolveKind()
    instance =
      kind === 'd1'
        ? createD1Store()
        : kind === 'supabase'
          ? createSupabaseStore()
          : kind === 'memory'
            ? createMemoryStore()
            : createLocalstorageStore()
  }
  return instance
}
