import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { StoreProvider, useLedger } from './state/ledger'
import { Layout } from './ui/Layout'
import { LoginPage } from './ui/LoginPage'
import { EntryPage } from './ui/EntryPage'
import { PeoplePage } from './ui/PeoplePage'
import { LedgerPage } from './ui/LedgerPage'
import { MorePage } from './ui/MorePage'
import { DoctorPage } from './ui/DoctorPage'
import { SimulatePage } from './ui/SimulatePage'

function Gate() {
  const { status, error } = useLedger()
  if (status === 'loading')
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-slate-50 dark:bg-slate-950">
        <div className="animate-breathe flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 text-xl font-bold text-white shadow-sm dark:bg-indigo-500">
          N
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400">正在打开账本…</p>
      </div>
    )
  if (status === 'locked') return <LoginPage />
  if (error)
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center dark:bg-slate-950">
        <p className="max-w-sm rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
        <button
          onClick={() => location.reload()}
          className="rounded-full px-5 py-2 text-sm font-medium text-indigo-600 transition-colors hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
        >
          重试
        </button>
      </div>
    )
  return <Layout />
}

export default function App() {
  return (
    <StoreProvider>
      <HashRouter>
        <Routes>
          <Route element={<Gate />}>
            <Route index element={<EntryPage />} />
            <Route path="entry/:id" element={<EntryPage />} />
            <Route path="ledger" element={<LedgerPage />} />
            <Route path="people" element={<PeoplePage />} />
            <Route path="more" element={<MorePage />} />
            <Route path="more/doctor" element={<DoctorPage />} />
            <Route path="more/simulate" element={<SimulatePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </StoreProvider>
  )
}
