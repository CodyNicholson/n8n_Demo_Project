import React, { useCallback, useEffect, useState } from 'react';
import { Icon } from './components/Icon.jsx';
import { CATEGORIES, DEMOS } from './demos/catalog.js';
import DemoView, { defaultInputs } from './components/DemoView.jsx';
import OverviewPage from './components/OverviewPage.jsx';
import TestRunner from './components/TestRunner.jsx';
import PitfallsPage from './components/PitfallsPage.jsx';
import { LiveEventsProvider } from './components/common.jsx';

const OVERVIEW = 'overview';
const SUITE = 'suite';
const PITFALLS = 'pitfalls';
// Set to true once the backend serves GET /api/events/stream
const LIVE_EVENTS = false;

function readHash() {
  const id = window.location.hash.replace('#', '');
  return [OVERVIEW, PITFALLS, SUITE].includes(id) || DEMOS.some((d) => d.id === id) ? id : OVERVIEW;
}

export default function App() {
  const [selected, setSelected] = useState(readHash);
  const [states, setStates] = useState({});
  const [suiteResults, setSuiteResults] = useState({});

  useEffect(() => {
    const onHash = () => setSelected(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const open = (id) => {
    window.location.hash = id;
    setSelected(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const demo = DEMOS.find((d) => d.id === selected);
  const state = (demo && states[demo.id]) || (demo ? { inputs: defaultInputs(demo), history: [] } : null);

  const update = useCallback((patch) => {
    setStates((prev) => {
      const current = prev[selected] || { inputs: defaultInputs(DEMOS.find((d) => d.id === selected)), history: [] };
      const next = typeof patch === 'function' ? patch(current) : patch;
      return { ...prev, [selected]: { ...current, ...next } };
    });
  }, [selected]);

  return (
    <LiveEventsProvider enabled={LIVE_EVENTS}>
      <div className="app">
        <a className="skip-link" href="#main-content"
          onClick={(e) => { e.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to the content</a>
        <header className="topbar">
          <div className="brand">
            <span className="logo" aria-hidden="true"><span /><span /><span /></span>
            <div>
              <h1>n8n Visual Lab</h1>
              <p>Every button runs a real n8n 3.4.4 workflow</p>
            </div>
          </div>
        </header>

        <div className="layout">
          <nav className="sidebar" aria-label="Demos">
            <button type="button" className={`nav-item nav-suite ${selected === OVERVIEW ? 'nav-active' : ''}`} onClick={() => open(OVERVIEW)}>
              <Icon name="book" /> Overview & getting started
            </button>
            <button type="button" className={`nav-item nav-suite ${selected === PITFALLS ? 'nav-active' : ''}`} onClick={() => open(PITFALLS)}>
              <Icon name="alert" /> Mistakes, errors & fixes
            </button>
            <button type="button" className={`nav-item nav-suite ${selected === SUITE ? 'nav-active' : ''}`} onClick={() => open(SUITE)}>
              <Icon name="play" /> Run all demos (self-test)
            </button>
            {CATEGORIES.map((category) => (
              <div key={category} className="nav-group">
                <div className="nav-heading">{category}</div>
                {DEMOS.filter((d) => d.category === category).map((d) => {
                  const status = suiteResults[d.id]?.status;
                  return (
                    <button key={d.id} type="button" className={`nav-item ${selected === d.id ? 'nav-active' : ''}`} onClick={() => open(d.id)}>
                      <span>{d.title}</span>
                      {status === 'pass' && <span className="ok"><Icon name="check" size={14} label="passed" /></span>}
                      {status === 'fail' && <span className="bad"><Icon name="cross" size={14} label="failed" /></span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          <main className="main" id="main-content" tabIndex={-1}>
            {selected === OVERVIEW && <OverviewPage onOpen={open} />}
            {selected === PITFALLS && <PitfallsPage onOpen={open} />}
            {selected === SUITE && <TestRunner results={suiteResults} setResults={setSuiteResults} onOpen={open} />}
            {demo && <DemoView key={demo.id} demo={demo} state={state} update={update} />}
          </main>
        </div>
      </div>
    </LiveEventsProvider>
  );
}
