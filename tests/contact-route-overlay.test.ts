import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_ROUTE_OFFICE, coverageRouteOverlay, contactRouteMapHref } from '../components/contact/coverage-route-overlay';
import { CONTACT_OFFICE } from '../src/contact/routing-server';
import { COVERAGE_MAP, COVERAGE_MOBILE_VIEW, projectCoverageCoordinate } from '../components/contact/coverage-geography';
import type { KrakenRoute, KrakenContactCandidate } from '../components/contact/contact-controller.js';

const zurich: [number, number] = [8.548064, 47.381934];
const route = (coordinates: [number, number][]): KrakenRoute => ({ distance_m: 54234.2, duration_s: 3750,
  geometry: { type: 'LineString', coordinates } });

test('the overlay preserves the approved projection and office/destination in both directions without mutating a route', () => {
  assert.deepEqual(CONTACT_ROUTE_OFFICE, CONTACT_OFFICE);
  const outbound = route([[...CONTACT_ROUTE_OFFICE], [8.65, 47.5], zurich]);
  const before = structuredClone(outbound), forward = coverageRouteOverlay(outbound)!;
  const reverse = coverageRouteOverlay(route([...outbound.geometry.coordinates].reverse()))!;
  assert.deepEqual(outbound, before);
  assert.deepEqual(forward.office, projectCoverageCoordinate(CONTACT_ROUTE_OFFICE));
  assert.deepEqual(forward.destination, projectCoverageCoordinate(zurich));
  assert.deepEqual(reverse.office, forward.office); assert.deepEqual(reverse.destination, forward.destination);
  assert.ok(forward.path.startsWith(`M${forward.office.x.toFixed(3)} ${forward.office.y.toFixed(3)}`));
  assert.ok(reverse.path.startsWith(`M${forward.destination.x.toFixed(3)} ${forward.destination.y.toFixed(3)}`));
  assert.equal(forward.desktopCovered, true); assert.equal(forward.mobileCovered, true);
});

test('coverage includes exact map borders but examines every vertex and never pulls an outside route into view', () => {
  const boundary = route([[...CONTACT_ROUTE_OFFICE], [COVERAGE_MAP.west, CONTACT_ROUTE_OFFICE[1]], [CONTACT_ROUTE_OFFICE[0], COVERAGE_MAP.north]]);
  assert.equal(coverageRouteOverlay(boundary)!.desktopCovered, true);
  assert.equal(coverageRouteOverlay(boundary)!.mobileCovered, false);
  const outside = route([[...CONTACT_ROUTE_OFFICE], [COVERAGE_MAP.west - .01, CONTACT_ROUTE_OFFICE[1]], zurich]);
  const overlay = coverageRouteOverlay(outside)!;
  assert.equal(overlay.desktopCovered, false); assert.equal(overlay.mobileCovered, false);
  const actualOutside = projectCoverageCoordinate(outside.geometry.coordinates[1]);
  assert.ok(actualOutside.x < 0);
  assert.ok(overlay.path.includes(`L${actualOutside.x.toFixed(3)} ${actualOutside.y.toFixed(3)}`), 'a negative projected point remains negative, not clamped or fitted');
});

test('mobile coverage follows the real crop boundary rather than moving the route endpoints', () => {
  const longitude = COVERAGE_MAP.west + (COVERAGE_MAP.east - COVERAGE_MAP.west) * COVERAGE_MOBILE_VIEW.x / COVERAGE_MAP.width;
  const boundary: [number, number] = [longitude, CONTACT_ROUTE_OFFICE[1]];
  const atBoundary = coverageRouteOverlay(route([[...CONTACT_ROUTE_OFFICE], boundary]))!;
  assert.equal(atBoundary.desktopCovered, true); assert.equal(atBoundary.mobileCovered, true);
  const beyond: [number, number] = [longitude - .0001, CONTACT_ROUTE_OFFICE[1]];
  const outside = coverageRouteOverlay(route([[...CONTACT_ROUTE_OFFICE], beyond]))!;
  assert.equal(outside.desktopCovered, true); assert.equal(outside.mobileCovered, false);
  assert.deepEqual(outside.destination, projectCoverageCoordinate(beyond));
  assert.ok(outside.destination.x < COVERAGE_MOBILE_VIEW.x);
});

test('invalid, non-Mercator and oversized geometry cannot produce an SVG path', () => {
  const valid = route([[...CONTACT_ROUTE_OFFICE], zurich]);
  for (const bad of [null, {}, { ...valid, distance_m: NaN }, { ...valid, duration_s: -1 },
    { ...valid, geometry: { type: 'Polygon', coordinates: valid.geometry.coordinates } },
    route([[...CONTACT_ROUTE_OFFICE]]), route([[...CONTACT_ROUTE_OFFICE], [8, 90]]), route([[...CONTACT_ROUTE_OFFICE], [Infinity, 47]]),
    { ...valid, geometry: { type: 'LineString', coordinates: [[8, 47, 3], zurich] } },
    route(Array.from({ length: 20001 }, () => [...CONTACT_ROUTE_OFFICE] as [number, number])),
  ]) assert.equal(coverageRouteOverlay(bad as KrakenRoute), null);
});

test('the explicit external map link uses fixed Google origin, correct travel direction and coordinates only', () => {
  const candidate: KrakenContactCandidate = { id: 'private-result', label: 'Private house label not sent in this URL', coordinates: zurich, kind: 'address' };
  const outbound = new URL(contactRouteMapHref(candidate, 'outbound')!);
  const inbound = new URL(contactRouteMapHref(candidate, 'inbound')!);
  assert.equal(outbound.origin, 'https://www.google.com'); assert.equal(outbound.pathname, '/maps/dir/');
  assert.equal(outbound.searchParams.get('origin'), `${CONTACT_ROUTE_OFFICE[1]},${CONTACT_ROUTE_OFFICE[0]}`);
  assert.equal(outbound.searchParams.get('destination'), `${zurich[1]},${zurich[0]}`);
  assert.equal(inbound.searchParams.get('origin'), outbound.searchParams.get('destination'));
  assert.equal(inbound.searchParams.get('destination'), outbound.searchParams.get('origin'));
  assert.equal(outbound.searchParams.get('travelmode'), 'driving');
  assert.ok(!outbound.href.includes('Private')); assert.ok(!outbound.href.includes(candidate.id));
  assert.equal(contactRouteMapHref({ ...candidate, coordinates: [8, 90] }, 'outbound'), null);
  assert.equal(contactRouteMapHref(candidate, 'untrusted' as 'outbound'), null);
});
