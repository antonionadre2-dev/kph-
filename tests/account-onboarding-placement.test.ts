import test from 'node:test';
import assert from 'node:assert/strict';
import { placeTourPanel, type TourRect } from '../components/account/onboarding/onboarding-placement';

function overlaps(a: TourRect, b: TourRect) {
  return a.left < b.left + b.width && a.left + a.width > b.left
    && a.top < b.top + b.height && a.top + a.height > b.top;
}

test('desktop tour uses a 320px adjacent bubble with a bounded arrow', () => {
  const target = { left: 240, top: 80, width: 156, height: 44 };
  const panel = placeTourPanel(target, { width: 1440, height: 900 }, { width: 320, height: 258 })!;
  assert.equal(panel.width, 320);
  assert.equal(panel.side, 'right');
  assert.equal(panel.left, 412);
  assert.equal(overlaps(panel, target), false);
  assert.ok(panel.arrowOffset >= 24 && panel.arrowOffset <= panel.height - 24);
});

test('mobile navigation is highlighted below the bubble without being covered', () => {
  for (const width of [320, 360, 390, 430]) {
    const target = { left: width - 62, top: 720, width: 54, height: 60 };
    const panel = placeTourPanel(target, { width, height: 800 }, { width: 320, height: 250 }, { bottomBoundary: 714 })!;
    assert.equal(panel.side, 'above');
    assert.equal(panel.width, Math.min(320, width - 24));
    assert.ok(panel.left >= 12 && panel.left + panel.width <= width - 12);
    assert.ok(panel.top + panel.height <= 714 - 16);
    assert.equal(overlaps(panel, target), false);
  }
});

test('mobile content targets also keep the fixed bottom navigation uncovered', () => {
  const target = { left: 20, top: 180, width: 280, height: 44 };
  const panel = placeTourPanel(target, { width: 320, height: 640 }, { width: 296, height: 252 }, { bottomBoundary: 560 })!;
  assert.equal(panel.side, 'below');
  assert.ok(panel.top + panel.height <= 544);
  assert.equal(overlaps(panel, target), false);
});

test('short landscapes constrain the panel height instead of covering its target', () => {
  const target = { left: 300, top: 108, width: 140, height: 44 };
  const panel = placeTourPanel(target, { width: 640, height: 240 }, { width: 320, height: 258 })!;
  assert.equal(overlaps(panel, target), false);
  assert.ok(panel.maxHeight < 258);
  assert.ok(panel.top >= 12 && panel.top + panel.height <= 228);
});

test('adjacent geometry stays inside small, desktop, and zoomed viewports', () => {
  for (const width of [320, 375, 640, 720, 1024, 1440]) {
    for (const height of [240, 480, 812, 1080]) {
      for (const x of [0, .25, .5, .9]) {
        for (const y of [0, .25, .5, .9]) {
          const target = { left: (width - 44) * x, top: (height - 44) * y, width: 44, height: 44 };
          const panel = placeTourPanel(target, { width, height }, { width: 320, height: 252 });
          assert.ok(panel, `${width} × ${height}, ${x}, ${y}`);
          assert.equal(overlaps(panel, target), false);
          assert.ok(panel.left >= 12 && panel.left + panel.width <= width - 12 + .001);
          assert.ok(panel.top >= 12 && panel.top + panel.height <= height - 12 + .001);
          assert.ok(Number.isFinite(panel.arrowOffset));
        }
      }
    }
  }
});

test('a welcome is centered and an impossible viewport does not produce an overlapping fallback', () => {
  const panel = placeTourPanel(null, { width: 320, height: 640 }, { width: 320, height: 340 })!;
  assert.equal(panel.side, 'center');
  assert.equal(panel.width, 296);
  assert.equal(panel.left, 12);
  assert.equal(placeTourPanel({ left: 0, top: 0, width: 320, height: 20 }, { width: 320, height: 20 }, { width: 320, height: 258 }), null);
});
