import '@testing-library/jest-dom/vitest';

// Deterministic minimal HTMLCanvasElement 2D context mock for jsdom share card tests
const noop = () => {};
Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  value: () => ({
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    save: noop,
    restore: noop,
    translate: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    measureText: (t: string) => ({ width: t.length * 10 }),
  }),
});

Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', {
  value: () =>
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
});
