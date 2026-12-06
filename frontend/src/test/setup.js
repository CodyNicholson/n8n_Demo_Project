import '@testing-library/jest-dom/vitest';

// jsdom has no matchMedia. Report reduced motion so visuals render their finished state at once
// (GSAP's matchMedia and the CSS keyframes both honour it).
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: /prefers-reduced-motion:\s*reduce/.test(query),
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  });
}
