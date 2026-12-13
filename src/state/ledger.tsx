import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Tx, TxInput } from '../core/types'
import { getStore, type LedgerStore } from '../stores'
import { StoreError } from '../stores/interface'

type Status = 'loading' | 'locked' | 'ready'

/** 与 Supabase 查询保持一致:发生日期倒序,同日按创建时间倒序 */
function sortTxs(list: Tx[]): Tx[] {
  return [...list].sort(
    (a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt),
  )
}

function applyPatch(tx: Tx, patch: Partial<TxInput>): Tx {
  return {
    ...tx,
    ...(patch.type !== undefined && { type: patch.type }),
    ...(patch.amountCents !== undefined && { amountCents: patch.amountCents }),
    ...(patch.category !== undefined && { category: patch.category }),
    ...(patch.note !== undefined && { note: patch.note }),
    ...(patch.occurredAt !== undefined && { occurredAt: patch.occurredAt }),
    ...(patch.metadata !== undefined && { metadata: patch.metadata }),
  }
}

interface StoreCtxValue {
  store: LedgerStore
  status: Status
  /** 全部流水,ready 后非 null;初始为 null 表示加载中 */
  txs: Tx[] | null
  error: string | null
  unlock(password: string): Promise<boolean>
  lock(): void
  addTx(input: TxInput): Promise<Tx>
  updateTx(id: string, patch: Partial<TxInput>): Promise<void>
  deleteTx(id: string): Promise<void>
}

const StoreCtx = createContext<StoreCtxValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const store = useMemo(() => getStore(), [])
  const [status, setStatus] = useState<Status>('loading')
  const [txs, setTxs] = useState<Tx[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loadedRef = useRef(false)

  const refresh = useCallback(async () => {
    const list = await store.listTx()
    loadedRef.current = true
    setTxs(sortTxs(list))
  }, [store])

  useEffect(() => {
    let live = true
    void (async () => {
      if (!store.requiresAuth || (await store.isUnlocked())) {
        if (live) setStatus('ready')
        return
      }
      if (live) setStatus('locked')
    })()
    return () => {
      live = false
    }
  }, [store])

  useEffect(() => {
    if (status === 'ready') void refresh().catch((e) => setError(String(e)))
  }, [status, refresh])

  const value = useMemo<StoreCtxValue>(
    () => ({
      store,
      status,
      txs,
      error,
      unlock: async (password) => {
        setError(null)
        try {
          await store.authenticate(password)
          setStatus('ready')
          return true
        } catch (err) {
          setError(err instanceof StoreError ? err.message : '密码错误')
          return false
        }
      },
      lock: () => {
        store.lock()
        loadedRef.current = false
        setTxs(null)
        setStatus('locked')
      },
      addTx: async (input) => {
        const created = await store.addTx(input)
        if (loadedRef.current) {
          setTxs((prev) =>
            prev ? sortTxs([created, ...prev.filter((t) => t.id !== created.id)]) : [created],
          )
        } else {
          await refresh()
        }
        return created
      },
      updateTx: async (id, patch) => {
        await store.updateTx(id, patch)
        if (loadedRef.current) {
          setTxs((prev) =>
            prev ? sortTxs(prev.map((t) => (t.id === id ? applyPatch(t, patch) : t))) : prev,
          )
        } else {
          await refresh()
        }
      },
      deleteTx: async (id) => {
        await store.deleteTx(id)
        if (loadedRef.current) {
          setTxs((prev) => (prev ? prev.filter((t) => t.id !== id) : prev))
        } else {
          await refresh()
        }
      },
    }),
    [status, txs, error, store, refresh],
  )

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}

export function useLedger(): StoreCtxValue {
  const ctx = useContext(StoreCtx)
  if (!ctx) throw new Error('useLedger must be used within StoreProvider')
  return ctx
}
