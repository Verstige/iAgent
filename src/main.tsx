import { ClientReviewView } from './components/ClientReviewView'
import { IntakeView } from './components/IntakeView'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {new URLSearchParams(location.search).get('review') ? <ClientReviewView token={new URLSearchParams(location.search).get('review')!} /> : new URLSearchParams(location.search).get('intake') ? <IntakeView token={new URLSearchParams(location.search).get('intake')!} /> : <App />}
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
