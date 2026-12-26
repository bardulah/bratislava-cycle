// Photo-mode filters — applied to the captured canvas before it is stored
// as a JPEG. Pixel math via getImageData/putImageData (no ctx.filter, so it
// works in node-canvas too). No DOM access at import time; the output canvas
// is created inside applyFilter via an explicit factory or document.

import { clamp } from '../core/utils.js';

export const FILTERS = [
  { id: 'none', name: 'Original' },
  { id: 'noir', name: 'Noir' },
  { id: 'sepia', name: 'Sepia' },
  { id: 'sunset', name: 'Sunset' },
  { id: 'sk', name: 'Slovak' },
];

export function getFilter(id) {
  return FILTERS.find((f) => f.id === id) || FILTERS[0];
}

/** Id of the next filter in FILTERS (wraps around; unknown ids reset to the first). */
export function nextFilterId(currentId) {
  const i = FILTERS.findIndex((f) => f.id === currentId);
  const next = (((i + 1) % FILTERS.length) + FILTERS.length) % FILTERS.length;
  return FILTERS[next].id;
}

// Grayscale (luma) + slight contrast boost around 128.
function filterNoir(data) {
  for (let i = 0; i < data.length; i += 4) {
    const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const v = clamp(Math.round(128 + (luma - 128) * 1.15), 0, 255);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
}

// Classic sepia matrix (rows clamp to 255, so bright inputs saturate r and g).
function filterSepia(data) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    data[i] = clamp(Math.round(0.393 * r + 0.769 * g + 0.189 * b), 0, 255);
    data[i + 1] = clamp(Math.round(0.349 * r + 0.686 * g + 0.168 * b), 0, 255);
    data[i + 2] = clamp(Math.round(0.272 * r + 0.534 * g + 0.131 * b), 0, 255);
  }
}

// Warm grade: boost r, keep g, pull b down, plus a slight r lift in shadows.
function filterSunset(data) {
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i] * 1.15;
    r += 12 * (1 - r / 255);
    data[i] = clamp(Math.round(r), 0, 255);
    data[i + 2] = clamp(Math.round(data[i + 2] * 0.82), 0, 255);
  }
}

// Slovak tricolor (white / blue / red horizontal bands), bottom-left corner.
// Integer band heights keep the fillRect edges crisp (no antialiasing).
function drawSlovakStripe(ctx, w, h) {
  const margin = 2;
  const stripeW = Math.max(1, Math.round(w * 0.18));
  const bandH = Math.max(1, Math.floor(Math.round(h * 0.06) / 3));
  const x = margin;
  const y = h - margin - bandH * 3;
  const bands = ['#ffffff', '#0b4ea2', '#ee1c25'];
  for (let i = 0; i < bands.length; i++) {
    ctx.fillStyle = bands[i];
    ctx.fillRect(x, y + i * bandH, stripeW, bandH);
  }
}

// Browser fallback: ownerDocument first (iframes/jsdom), then global document.
function defaultCreateCanvas(sourceCanvas) {
  const doc = (sourceCanvas && sourceCanvas.ownerDocument) || globalThis.document;
  if (doc && typeof doc.createElement === 'function') {
    return (w, h) => {
      const c = doc.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    };
  }
  throw new Error('applyFilter: no canvas factory — pass createCanvasFn(w, h) (e.g. node-canvas createCanvas) or run in a browser with document.createElement');
}

/**
 * Apply a photo filter to a source canvas.
 * @param {HTMLCanvasElement} sourceCanvas canvas to read pixels from (never mutated)
 * @param {string} filterId one of FILTERS ids; unknown ids behave like 'none'
 * @param {Function} [createCanvasFn] optional (w, h) => canvas factory for the
 *   output canvas; defaults to document.createElement('canvas')
 * @returns {HTMLCanvasElement} a NEW canvas, same width/height as the source
 */
export function applyFilter(sourceCanvas, filterId, createCanvasFn) {
  if (!sourceCanvas || typeof sourceCanvas.getContext !== 'function') {
    throw new Error('applyFilter: sourceCanvas must be a canvas');
  }
  const filter = getFilter(filterId);
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const createCanvas = typeof createCanvasFn === 'function' ? createCanvasFn : defaultCreateCanvas(sourceCanvas);
  const out = createCanvas(w, h);

  const image = sourceCanvas.getContext('2d').getImageData(0, 0, w, h);
  const data = image.data;
  switch (filter.id) {
    case 'noir': filterNoir(data); break;
    case 'sepia': filterSepia(data); break;
    case 'sunset': filterSunset(data); break;
    default: break; // 'none' and 'sk' start as a plain copy
  }
  const outCtx = out.getContext('2d');
  outCtx.putImageData(image, 0, 0);
  if (filter.id === 'sk') drawSlovakStripe(outCtx, w, h);
  return out;
}
