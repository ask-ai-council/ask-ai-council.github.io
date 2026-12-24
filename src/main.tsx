import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource-variable/literata';
import './style.css';
import { App } from './App';

/** After an update the old page may ask for files that no longer exist. Loading it again once brings the new version. */
window.addEventListener('vite:preloadError', (e) => {
  try { const last = Number(sessionStorage.getItem('ac-reload')); if (Date.now() - last < 60000) return; sessionStorage.setItem('ac-reload', String(Date.now())); } catch { return; }
  e.preventDefault();
  window.location.reload();
});

class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return <div className="door" role="main"><div className="card" role="alert"><h1>Something went wrong</h1><p>Your conversations are saved. Load the page again to continue.</p><button className="send" onClick={() => window.location.reload()}>Load again</button></div></div>;
  }
}
// Another website must not show this one inside its own page and trick someone into pressing buttons here.
const framed = (() => { try { return window.top !== window.self && window.top!.location.origin !== window.location.origin; } catch { return true; } })();
createRoot(document.getElementById('root')!).render(framed
  ? <div className="door" role="main"><div className="card"><h1>AI COUNCIL</h1><p>This website does not work inside another page.</p><a className="send" href={window.location.href} target="_blank" rel="noreferrer">Open it</a></div></div>
  : <Safe><App /></Safe>);
