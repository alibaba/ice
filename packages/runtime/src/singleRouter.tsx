/**
 * Fake API of react-router-dom, react-router-dom will be remove
 * if user config `optimize.router` false
 */
import * as React from 'react';
import type { History } from '@remix-run/router';
import type { LoaderData, RouteItem } from './types.js';
import { loadRouteModules } from './routes.js';
import { matchPath, matchRoutes } from './singleRouterMatcher.js';

export { matchPath, matchRoutes };

const Context = React.createContext<LoaderData>(undefined);

Context.displayName = 'DataContext';

export const DataContextProvider = Context.Provider;

export const RouteContext = React.createContext({
  outlet: null,
  matches: [],
  routeData: null,
});

RouteContext.displayName = 'RouteContext';

export function useData<T = any>(): T {
  const value = React.useContext(RouteContext);
  return value.routeData?.data;
}

export function useConfig() {
  const value = React.useContext(RouteContext);
  return value.routeData?.pageConfig;
}

const OutletContext = React.createContext<unknown>(null);

export function useOutlet(context?: unknown): React.ReactElement | null {
  let { outlet } = React.useContext(RouteContext);
  if (outlet) {
    return (
      <OutletContext.Provider value={context}>{outlet}</OutletContext.Provider>
    );
  }
  return outlet;
}

export function useOutletContext<Context = unknown>(): Context {
  return React.useContext(OutletContext) as Context;
}

export interface OutletProps {
  context?: unknown;
}

export function Outlet(props: OutletProps): React.ReactElement | null {
  return useOutlet(props.context);
}

export function RenderedRoute({ routeContext, children }): React.ReactElement {
  return (
    <RouteContext.Provider value={routeContext}>
      {children}
    </RouteContext.Provider>
  );
}

export const useRoutes = (routes): React.ReactElement => {
  return <>{routes[0].element}</>;
};

export const Router = (props): React.ReactElement => {
  return <>{props.children}</>;
};

export const createHistory = (): History => {
  return {
    // @ts-expect-error
    listen: () => {},
    // @ts-expect-error
    action: 'POP',
    // @ts-expect-error
    location: '',
  };
};

export const Link = () => null;
export const NavLink = () => null;
export const useParams = () => {
  return {};
};
export const useSearchParams = () => {
  return [{}, () => {}];
};
export const useLocation = () => {
  return {};
};
export const useNavigate = () => {
  return {};
};

export const useNavigation = () => {
  throw new Error('useNavigation is not supported in single router mode');
};

export const useRevalidator = () => {
  throw new Error('useRevalidator is not supported in single router mode');
};

export const useAsyncValue = () => {
  throw new Error('useAsyncValue is not supported in single router mode');
};

export const getSingleRoute = async (
  routes: RouteItem[],
  basename: string,
  location: Partial<Location> | string,
  routeModuleCache = {},
) => {
  const matchedRoutes = matchRoutes(routes, location, basename);
  const routeModules = await loadRouteModules(matchedRoutes.map(({ route }) => route), routeModuleCache);
  let loaders = [];
  let loaderIds = [];
  const components = matchedRoutes.map(({ route }) => {
    const { loader, Component } = routeModules?.[route.id] || {};
    if (loader) {
      loaders.push(loader());
      loaderIds.push(route.id);
    }
    return {
      Component: Component || route.Component,
      isDataRoute: !!loader,
      id: route.id,
    };
  });
  let routesData = {};
  // Compose components.
  const loaderDatas = await Promise.all(loaders);
  loaderDatas.forEach((data, index) => {
    routesData[loaderIds[index]] = data;
  });
  return () => components.reduceRight((outlet, { Component, isDataRoute, id }) => {
    return (
      <RenderedRoute
        routeContext={{
          outlet,
          routeData: isDataRoute && routesData[id],
        }}
        children={<Component /> || outlet}
      />
    );
  }, null as React.ReactElement | null);
};
