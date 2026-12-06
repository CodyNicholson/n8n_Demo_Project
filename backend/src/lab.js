// The DemoResult contract every demo endpoint returns, and a recorder that builds it.

export class Demo {
  constructor(name) {
    this.name = name;
    this.commands = [];
    this.checks = [];
    this.data = {};
    this.started = performance.now();
  }

  command(text) {
    this.commands.push(text);
  }

  check(name, passed, detail = '') {
    this.checks.push({ name, passed: Boolean(passed), detail: String(detail).slice(0, 300) });
  }

  /**
   * Run a step that may fail on purpose (a pitfall demo) and record the real error it throws.
   * const { error } = await d.attempt('client.get(missingKey)', () => client.get(missingKey));
   */
  async attempt(command, fn) {
    this.command(command);
    try {
      return { value: await fn(), error: null };
    } catch (err) {
      const error = `${err.name}: ${err.message}`;
      this.command(`  -> ${error}`);
      return { value: null, error };
    }
  }

  result() {
    return {
      demo: this.name,
      commands: this.commands,
      data: this.data,
      checks: this.checks,
      elapsedMs: Math.round((performance.now() - this.started) * 100) / 100,
    };
  }
}

/** The site is public through the tunnel: bound every size, count and duration a visitor can pick. */
export const clamp = (value, low, high) => Math.max(low, Math.min(high, Math.round(Number(value)) || low));

/** A short, safe string from visitor input. */
export const text = (value, fallback, max = 80) => {
  const s = String(value ?? fallback).replace(/[\u0000-\u001f]/g, ' ').trim();
  return (s || fallback).slice(0, max);
};

export const flag = (value) => value === true || value === 'true' || value === '1';

/** Wrap a demo: (req, d) => void. Errors become { error } with a 500 (or the n8n status). */
export const demo = (name, fn) => async (req, res) => {
  const d = new Demo(name);
  try {
    await fn(req, d);
    res.json(d.result());
  } catch (err) {
    console.error(`[${name}]`, err);
    res.status(err.status && err.status >= 400 && err.status < 600 ? 502 : 500).json({
      error: err.message,
      commands: d.commands,
      checks: d.checks,
    });
  }
};
