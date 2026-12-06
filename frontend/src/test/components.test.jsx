import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '../App.jsx';
import { DEMOS } from '../demos/catalog.js';
import { VISUALS } from '../visuals/index.js';

describe('app', () => {
  it('opens on the overview page', () => {
    window.location.hash = '';
    render(<App />);
    expect(screen.getAllByText(/Overview/).length).toBeGreaterThan(0);
  });

  it('renders the pitfalls page', () => {
    window.location.hash = 'pitfalls';
    render(<App />);
    expect(screen.getByRole('heading', { level: 2, name: /Mistakes, errors and fixes/ })).toBeInTheDocument();
  });

  it.each(DEMOS.map((d) => [d.id, d]))('%s page renders', (id, demo) => {
    window.location.hash = id;
    render(<App />);
    expect(screen.getByRole('heading', { level: 2, name: demo.title })).toBeInTheDocument();
  });
});

describe('visuals', () => {
  it.each(Object.entries(VISUALS))('%s renders with no result yet', (_, Visual) => {
    const demo = DEMOS.find((d) => VISUALS[d.visual] === Visual);
    const { container } = render(<Visual demo={demo} result={null} history={[]} inputs={{}} run={() => {}} busy={null} />);
    expect(container).toBeTruthy();
  });
});

// Real DemoResults captured from the lab's own n8n 3.4.4 stack (normal and "Do it wrong" runs)
import fixtures from './fixtures/results.json';

describe('visuals with real results', () => {
  it.each(DEMOS.map((d) => [d.id, d]))('%s draws its captured result', (id, demo) => {
    const result = fixtures[id];
    expect(result, `no fixture for ${id}`).toBeTruthy();
    const Visual = VISUALS[demo.visual];
    const { container } = render(<Visual demo={demo} result={{ ...result, receivedAt: 1 }} history={[result]} inputs={{}} run={() => {}} busy={null} />);
    expect(container.querySelector('.empty')).toBeNull();
    expect(container.textContent.length).toBeGreaterThan(40);
  });
});
