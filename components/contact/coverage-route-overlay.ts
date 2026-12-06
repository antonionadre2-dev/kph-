import type { KrakenRoute, KrakenContactCandidate } from './contact-controller.js';
import { COVERAGE_MAP, COVERAGE_MOBILE_VIEW, projectCoverageCoordinate } from './coverage-geography';

/** Same WGS84 office as the fixed server routing origin. No caller-supplied origin. */
export const CONTACT_ROUTE_OFFICE = [8.655662, 47.699447] as const;
type Point = { x: number; y: number };
export type CoverageRouteOverlay = { path: string; office: Point; destination: Point; desktopCovered: boolean; mobileCovered: boolean };
const coordinate = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2
  && value.every(item => typeof item === 'number' && Number.isFinite(item))
  && Math.abs(value[0]) <= 180 && Math.abs(value[1]) < 85.051129;
const inside = (point: Point, x: number, y: number, width: number, height: number) => point.x >= x - 1e-7
  && point.x <= x + width + 1e-7 && point.y >= y - 1e-7 && point.y <= y + height + 1e-7;

/** Project into the existing geography; never fit, clamp or stretch a route into the map. */
export function coverageRouteOverlay(route: KrakenRoute | null | undefined): CoverageRouteOverlay | null {
  if (!route || !Number.isFinite(route.distance_m) || route.distance_m < 0 || !Number.isFinite(route.duration_s) || route.duration_s < 0
    || route.geometry?.type !== 'LineString' || !Array.isArray(route.geometry.coordinates)
    || route.geometry.coordinates.length < 2 || route.geometry.coordinates.length > 20000 || !route.geometry.coordinates.every(coordinate)) return null;
  const points = route.geometry.coordinates.map(projectCoverageCoordinate);
  if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) return null;
  const office = projectCoverageCoordinate(CONTACT_ROUTE_OFFICE);
  const first = points[0], last = points[points.length - 1];
  const distance = (point: Point) => Math.hypot(point.x - office.x, point.y - office.y);
  const destination = distance(first) > distance(last) ? first : last;
  const all = [...points, office];
  const desktopCovered = all.every(point => inside(point, 0, 0, COVERAGE_MAP.width, COVERAGE_MAP.height));
  const mobileCovered = desktopCovered && all.every(point => inside(point, COVERAGE_MOBILE_VIEW.x, COVERAGE_MOBILE_VIEW.y, COVERAGE_MOBILE_VIEW.width, COVERAGE_MOBILE_VIEW.height));
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(3)} ${point.y.toFixed(3)}`).join(' ');
  return { path, office, destination, desktopCovered, mobileCovered };
}

/** Merely constructing this URL sends nothing; the UI offers it as an explicit link. */
export function contactRouteMapHref(candidate: KrakenContactCandidate, direction: 'outbound' | 'inbound'): string | null {
  if (!candidate || !coordinate(candidate.coordinates) || !['outbound', 'inbound'].includes(direction)) return null;
  const office = `${CONTACT_ROUTE_OFFICE[1]},${CONTACT_ROUTE_OFFICE[0]}`;
  const destination = `${candidate.coordinates[1]},${candidate.coordinates[0]}`;
  const params = new URLSearchParams({ api: '1', origin: direction === 'inbound' ? destination : office,
    destination: direction === 'inbound' ? office : destination, travelmode: 'driving' });
  return `https://www.google.com/maps/dir/?${params}`;
}
