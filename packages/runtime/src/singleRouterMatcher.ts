import type { RouteObject } from 'react-router-dom';

const joinPaths = (paths: string[]): string => paths.join('/').replace(/\/\/+/g, '/');

interface RouteMeta {
  relativePath: string;
  childrenIndex: number;
  route: RouteObject;
}

interface RouteBranch {
  path: string;
  routesMeta: RouteMeta[];
}

const flattenRoutes = (
  routes: RouteObject[],
  branches: RouteBranch[] = [],
  parentsMeta: RouteMeta[] = [],
  parentPath = '',
) => {
  let flattenRoute = (route: RouteObject, index: number, relativePath?: string) => {
    let routeMeta = {
      relativePath: relativePath === undefined ? route.path || '' : relativePath,
      childrenIndex: index,
      route,
    };

    if (routeMeta.relativePath.startsWith('/')) {
      if (!routeMeta.relativePath.startsWith(parentPath)) {
        throw new Error(`Route path "${routeMeta.relativePath}" nested under path "${parentPath}" is not valid`);
      }
      routeMeta.relativePath = routeMeta.relativePath.slice(parentPath.length);
    }
    let path = joinPaths([parentPath, routeMeta.relativePath]);
    let routesMeta = parentsMeta.concat(routeMeta);

    if (route.children && route.children.length > 0) {
      if (route.index) {
        throw new Error(`Index route should not have children, path "${path}"`);
      }
      flattenRoutes(route.children, branches, routesMeta, path);
    }

    if (route.path == null && !route.index) {
      return;
    }
    branches.push({
      path,
      routesMeta,
    });
  };

  routes.forEach((route, index) => {
    if (route.path === '' || !route.path?.includes('?')) {
      flattenRoute(route, index);
    } else {
      throw new Error(`Single Route mode do not support path: "${route.path}"`);
    }
  });

  return branches;
};

function compilePath(
  path: string,
  end = true,
) {
  let regexpSource =
    `^${
    path
      .replace(/\/*\*?$/, '') // Ignore trailing / and /*, we'll handle it below
      .replace(/^\/*/, '/') // Make sure it has a leading /
      .replace(/[\\.*+^${}|()[\]]/g, '\\$&')}`; // Escape special regex chars;

  if (end) {
    // When matching to the end, ignore trailing slashes
    regexpSource += '\\/*$';
  } else if (path !== '' && path !== '/') {
    // Keep alignment with react-router:
    // https://github.com/remix-run/react-router/blob/fb0f1f94778f4762989930db209e6a111504aa63/packages/router/utils.ts#L988-L995
    regexpSource += '(?:(?=\\/|$))';
  } else {
    // Nothing to match for "" or "/"
  }
  let matcher = new RegExp(regexpSource, 'i');

  return matcher;
}

export function matchPath(
  pattern: string | { path: string; end?: boolean },
  pathname: string,
) {
  if (typeof pattern === 'string') {
    pattern = { path: pattern, end: true };
  }

  let matcher = compilePath(
    pattern.path,
    pattern.end,
  );
  let match = pathname.match(matcher as RegExp);
  if (!match) return null;

  let matchedPathname = match[0];
  let pathnameBase = matchedPathname.replace(/(.)\/+$/, '$1');

  return {
    // Params is not supported yet in single route mode.
    params: {},
    pathname: matchedPathname,
    pathnameBase,
    pattern,
  };
}

const normalizePathname = (pathname: string): string => pathname.replace(/\/+$/, '').replace(/^\/*/, '/');

const matchRouteBranch = (branch: RouteBranch, pathname: string) => {
  let { routesMeta } = branch;
  let matchedPathname = '/';
  let matches = [];
  const len = routesMeta.length;
  for (let i = 0; i < len; i++) {
    let routeMeta = routesMeta[i];
    let end = i === routesMeta.length - 1;
    let remainingPathname = matchedPathname === '/' ? pathname : pathname.slice(matchedPathname.length) || '/';
    let match = matchPath(
      // TODO: casesensitive is not support yet.
      { path: routeMeta.relativePath, end },
      remainingPathname,
    );
    if (!match) return null;
    let { route } = routeMeta;

    matches.push({
      // TODO: Can this as be avoided?
      params: {},
      pathname: joinPaths([matchedPathname, match.pathname]),
      pathnameBase: normalizePathname(
        joinPaths([matchedPathname, match.pathnameBase]),
      ),
      route,
    });

    if (match.pathnameBase !== '/') {
      matchedPathname = joinPaths([matchedPathname, match.pathnameBase]);
    }
  }
  return matches;
};

const stripBasename = (
  pathname: string,
  basename: string,
) => {
  if (basename === '/') return pathname;
  if (!pathname.toLowerCase().startsWith(basename.toLowerCase())) {
    return null;
  }
  const startIndex = basename.endsWith('/')
    ? basename.length - 1
    : basename.length;
  let nextChar = pathname.charAt(startIndex);
  if (nextChar && nextChar !== '/') {
    return null;
  }
  return pathname.slice(startIndex) || '/';
};

export const matchRoutes = (
  routes: RouteObject[],
  location: Partial<Location> | string,
  basename: string,
) => {
  const pathname = (typeof location === 'string' ? location : location.pathname) || '/';

  let stripedPathname = stripBasename(pathname, basename || '/');
  if (!stripedPathname && basename !== '/') {
    // If pathname is not match, we should ignore the basename,
    // in case of the basename is customized.
    stripedPathname = stripBasename(pathname, '/');
  }
  let branches = flattenRoutes(routes);
  if (branches.length === 1) {
    // Just one branch, no need to match.
    return [{
      route: routes[0],
      params: {},
      pathname,
      pathnameBase: '',
    }];
  }
  let matches = null;
  for (let i = 0; matches == null && i < branches.length; i++) {
    matches = matchRouteBranch(branches[i], stripedPathname);
  }
  if (!matches) {
    console.warn('Single route manifest: ', routes);
    console.warn(`Basename "${basename}" is not match with pathname "${pathname}"`);
  }
  return matches;
};
