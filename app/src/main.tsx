import '@fontsource-variable/schibsted-grotesk'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './styles.css'

let theme: string | null = null
try { theme = localStorage.getItem('notewitness-theme') } catch { /* not kept */ }
document.documentElement.dataset.theme = theme ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
createRoot(document.getElementById('root')!).render(<App />)
