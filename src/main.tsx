import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { initPreferences } from './state/preferences'
import './index.css'

initPreferences()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
