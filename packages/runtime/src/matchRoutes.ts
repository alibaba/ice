/**
 * The CLI imports this before setting NODE_ENV. Keep the module free of React
 * imports so React and its renderers load with the same environment.
 */
import { matchRoutes as originMatchRoutes } from '@remix-run/router';
import type { Location } from 'history';
import type { RouteObject } from 'react-router-dom';
import type { RouteItem, RouteMatch } from './types.js';
import { matchRoutes as matchRoutesSingle } from './singleRouterMatcher.js';

export default function matchRoutes(
  routes: unknown[],
  location: Partial<Location> | string,
  basename?: string,
): RouteMatch[] {
  const matchRoutesFn = process.env.ICE_CORE_ROUTER === 'true' ? originMatchRoutes : matchRoutesSingle;
  let matches = matchRoutesFn(routes as RouteObject[], location, basename);
  if (!matches) return [];
  return matches.map(({ params, pathname, pathnameBase, route }) => ({
    params,
    pathname,
    route: route as RouteItem,
    pathnameBase,
  }));
}
