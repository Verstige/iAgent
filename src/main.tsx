import { ClientReviewView } from './components/ClientReviewView'
import { IntakeView } from './components/IntakeView'
import { PublicFunnelPage } from './components/PublicFunnelPage'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

const bookMatch = location.pathname.match(/^\/book\/([^/]+)\/?$/);
const quoteMatch = location.pathname.match(/^\/quote\/([^/]+)\/?$/);
const params = new URLSearchParams(location.search);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {bookMatch ? (
      <PublicFunnelPage mode="book" agentId={decodeURIComponent(bookMatch[1])} />
    ) : quoteMatch ? (
      <PublicFunnelPage mode="quote" agentId={decodeURIComponent(quoteMatch[1])} />
    ) : params.get('review') ? (
      <ClientReviewView token={params.get('review')!} />
    ) : params.get('intake') ? (
      <IntakeView token={params.get('intake')!} />
    ) : (
      <App />
    )}
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        void reg.update().catch(() => {});
      })
      .catch(() => {});
  });
}
