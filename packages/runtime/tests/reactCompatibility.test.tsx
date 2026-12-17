/**
 * @vitest-environment jsdom
 */
import { createRequire } from 'node:module';
import React from 'react';
import type { Root } from 'react-dom/client';
import { act as domAct } from 'react-dom/test-utils';
import { Link, Outlet } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToHTML } from '../src/runServerApp.js';
import { getDocumentResponse } from '../src/renderDocument.js';
import { Links, Main, Meta, Scripts, Title } from '../src/Document.js';
import { jsx } from '../src/jsx-runtime.js';
import { jsxDEV } from '../src/jsx-dev-runtime.js';
import { prepareDocumentForHydration, updateRoutesConfig } from '../src/routesConfig.js';
import type { RouteConfig } from '../src/types.js';

// React 18.2 exposes act through react-dom; React 19 exposes it through React.
const act = (React as typeof React & { act?: typeof domAct }).act || domAct;

// React Router constructs a Request during navigation. Node 16 lacks Fetch globals.
// The Node entry supplies implementations even in the jsdom environment.
const require = createRequire(import.meta.url);
const { fetch, Headers, Request, Response } = require('@remix-run/web-fetch');
const fetchGlobals = { fetch, Headers, Request, Response };
const missingFetchGlobals = Object.keys(fetchGlobals).filter((key) => !(key in globalThis));

beforeAll(() => {
  for (const key of missingFetchGlobals) {
    globalThis[key] = fetchGlobals[key];
  }
});

afterAll(() => {
  for (const key of missingFetchGlobals) {
    delete globalThis[key];
  }
});

function Page() {
  const [count, setCount] = React.useState(0);
  return <button onClick={() => setCount(count + 1)}>count: {count}</button>;
}

const Document = () => (
  <html>
    <head><Meta /></head>
    <body><Main /><Scripts /></body>
  </html>
);

const createRoutes = () => [{
  id: 'home',
  path: '/',
  componentName: 'Home',
  lazy: async () => ({ Component: Page }),
}];

const renderOptions = {
  app: {},
  assetsManifest: { publicPath: '/', entries: {}, pages: {} },
  runtimeModules: { commons: [] },
  createRoutes,
  Document,
};

describe('React compatibility', () => {
  let root: Root;
  let originalRouter: string;
  let originalActEnvironment: boolean;

  beforeEach(() => {
    originalRouter = process.env.ICE_CORE_ROUTER;
    originalActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    window.history.replaceState(null, '', '/');
    document.head.innerHTML = '<meta name="ice-meta-count" content="0" />';
    document.body.innerHTML = '<div id="ice-container"></div>';
  });

  afterEach(async () => {
    if (root) {
      await act(async () => root.unmount());
      root = undefined;
    }
    delete (window as any).__ICE_APP_CONTEXT__;
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment;
    if (originalRouter === undefined) {
      delete process.env.ICE_CORE_ROUTER;
    } else {
      process.env.ICE_CORE_ROUTER = originalRouter;
    }
  });

  it('renders a CSR document with a single doctype', async () => {
    process.env.ICE_CORE_ROUTER = 'true';
    const result = await getDocumentResponse({ req: { url: '/' } as any }, renderOptions);
    const html = result.value as string;
    expect(html.match(/<!doctype html>/gi)).toHaveLength(1);
    expect(html).toContain('<div id="ice-container"></div>');
  });

  it('delegates the JSX entry points to the installed React', () => {
    const props = { children: 'runtime' };
    expect(React.isValidElement(jsx('span', props, undefined, undefined, undefined))).toBe(true);
    expect(React.isValidElement(jsxDEV('span', props, undefined, false, undefined, undefined))).toBe(true);
  });

  const CustomMeta = ({ name, content, ...rest }) => {
    if (name === 'viewport') return <meta name={name} content={content} />;
    return <meta name={name} content={content} {...rest} />;
  };

  it.each([
    ['native', undefined],
    ['custom', CustomMeta],
  ])('updates route metadata without removing static metadata (%s)', async (_name, MetaElement) => {
    process.env.ICE_CORE_ROUTER = 'true';
    const result = await getDocumentResponse({ req: { url: '/' } as any }, {
      ...renderOptions,
      Document: () => (
        <html>
          <head>
            <meta name="description" content="static description" />
            <Meta MetaElement={MetaElement} />
          </head>
          <body><Main /></body>
        </html>
      ),
      routesConfig: {
        home: () => ({ meta: [
          { name: 'viewport', content: 'width=device-width' },
          { name: 'keywords', content: 'old route' },
        ] }),
      },
    });
    const html = new DOMParser().parseFromString(result.value as string, 'text/html');
    document.head.innerHTML = html.head.innerHTML;
    await updateRoutesConfig({ pageConfig: { meta: [{ name: 'viewport', content: 'width=1024' }] } });
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('static description');
    expect(document.querySelector('meta[name="keywords"]')).toBe(null);
    expect(document.querySelectorAll('meta[name="viewport"]')).toHaveLength(1);
    expect(document.querySelector('meta[name="viewport"]')?.getAttribute('content')).toBe('width=1024');
    await updateRoutesConfig({ pageConfig: {} });
    expect(document.querySelector('meta[name="viewport"]')).toBe(null);
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('static description');
  });

  it('updates metadata in HTML generated by earlier runtime versions', async () => {
    document.head.innerHTML = '<meta name="description" content="static" /><meta name="keywords" content="old route" /><meta name="ice-meta-count" content="1" />';
    await updateRoutesConfig({ pageConfig: { meta: [{ name: 'keywords', content: 'new route' }] } });
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('static');
    expect(document.querySelectorAll('meta[name="keywords"]')).toHaveLength(1);
    expect(document.querySelector('meta[name="keywords"]')?.getAttribute('content')).toBe('new route');
  });

  it('keeps a static viewport when a custom renderer filters the matching route tag', async () => {
    process.env.ICE_CORE_ROUTER = 'true';
    const viewport = { name: 'viewport', content: 'width=device-width' };
    const result = await getDocumentResponse({ req: { url: '/' } as any }, {
      ...renderOptions,
      Document: () => (
        <html>
          <head>
            <meta id="static-viewport" {...viewport} />
            <Meta MetaElement={() => null} />
          </head>
          <body><Main /></body>
        </html>
      ),
      routesConfig: { home: () => ({ meta: [viewport] }) },
    });
    const html = new DOMParser().parseFromString(result.value as string, 'text/html');
    document.head.innerHTML = html.head.innerHTML;
    const original = document.getElementById('static-viewport');
    expect(original).not.toBe(null);
    await updateRoutesConfig({ pageConfig: {} });
    expect(document.querySelector('meta[name="viewport"]')).toBe(original);
  });

  it.each(['true', ''])('mounts an interactive app (router=%s)', async (router) => {
    process.env.ICE_CORE_ROUTER = router;
    vi.resetModules();
    const { default: runClientApp } = await import('../src/runClientApp.js');
    await act(async () => {
      root = await runClientApp({ ...renderOptions, hydrate: false });
    });
    const button = document.querySelector('button');
    expect(button.textContent).toBe('count: 0');
    await act(async () => button.click());
    expect(button.textContent).toBe('count: 1');
  });

  const description = { name: 'description', content: 'home description' };
  const canonical = { rel: 'canonical', href: '/' };
  const descriptionSelector = 'meta[name="description"]';
  const viewportSelector = 'meta[name="viewport"]';
  const canonicalSelector = 'link[rel="canonical"]';

  it('prioritizes matching streamed page metadata only while the document is loading', async () => {
    const doc = document.implementation.createHTMLDocument();
    doc.head.innerHTML = '<meta name="description" content="same"><meta name="ice-app-head-start">' +
      '<meta name="description" content="same">';
    const [original, layout] = doc.head.querySelectorAll(descriptionSelector);
    prepareDocumentForHydration(doc.body);
    const page = original.cloneNode();
    doc.body.appendChild(page);
    await Promise.resolve();
    const descriptions = doc.head.querySelectorAll(descriptionSelector);
    expect(descriptions[0]).toBe(layout);
    expect(descriptions[1]).toBe(page);
    expect(descriptions[2]).toBe(original);
    doc.dispatchEvent(new Event('DOMContentLoaded'));
    const later = original.cloneNode();
    doc.body.appendChild(later);
    await Promise.resolve();
    expect(later.parentNode).toBe(doc.body);
  });

  interface HeadFixture {
    pageConfig: RouteConfig;
    MetaElement?: React.ComponentType<React.MetaHTMLAttributes<HTMLMetaElement>>;
    staticDescription?: string;
    nativeDescription?: boolean;
    deferredDescription?: boolean;
    completedSuspense?: boolean;
    nativeCanonical?: boolean;
    nativeTitle?: boolean;
    initialDescriptions: number;
    initialKeywords?: number;
    initialViewports?: number;
    initialCanonicals?: number;
  }

  const headFixtures: Record<string, HeadFixture> = {
    'a page title alongside the document title': {
      pageConfig: { title: 'Document title' },
      nativeTitle: true,
      initialDescriptions: 0,
    },
    'matching static and page descriptions without route metadata': {
      pageConfig: {},
      staticDescription: description.content,
      nativeDescription: true,
      initialDescriptions: 2,
    },
    'matching route and page descriptions': {
      pageConfig: { meta: [description] },
      nativeDescription: true,
      initialDescriptions: 2,
    },
    'a route meta renderer that filters tags': {
      pageConfig: { meta: [
        { name: 'keywords', content: 'allowed' },
        { name: 'description', content: 'filtered out' },
      ] },
      MetaElement: ({ name, ...rest }) => (name === 'keywords' ? <meta name={name} {...rest} /> : null),
      staticDescription: 'static description',
      initialDescriptions: 1,
      initialKeywords: 1,
    },
    'a custom route description matching static metadata': {
      pageConfig: { meta: [description] },
      MetaElement: ({ name, content }) => <meta name={name} content={content} />,
      staticDescription: description.content,
      initialDescriptions: 2,
    },
    'a custom renderer that expands descriptions alongside viewport metadata': {
      pageConfig: { meta: [description, { name: 'viewport', content: 'width=768' }] },
      MetaElement: ({ name, content }) => {
        const tag = <meta name={name} content={content} />;
        if (name === 'viewport') return tag;
        return <>{tag}<meta name="keywords" content="additional route keywords" /></>;
      },
      staticDescription: 'static description',
      initialDescriptions: 2,
      initialKeywords: 1,
      initialViewports: 1,
    },
    'custom route metadata with itemProp': {
      pageConfig: { meta: [description] },
      MetaElement: ({ name, content }) => <meta name={name} content={content} itemProp="description" />,
      staticDescription: description.content,
      initialDescriptions: 2,
    },
    'matching static, route, and page descriptions': {
      pageConfig: { meta: [description] },
      staticDescription: description.content,
      nativeDescription: true,
      initialDescriptions: 3,
    },
    'matching static, route, and page descriptions beside completed Suspense': {
      pageConfig: { meta: [description] },
      staticDescription: description.content,
      nativeDescription: true,
      completedSuspense: true,
      initialDescriptions: 3,
    },
    'matching layout and suspended page descriptions': {
      pageConfig: {},
      staticDescription: description.content,
      deferredDescription: true,
      initialDescriptions: 3,
    },
    'matching layout, route, and suspended page descriptions': {
      pageConfig: { meta: [description] },
      staticDescription: description.content,
      deferredDescription: true,
      initialDescriptions: 4,
    },
    'matching route and page canonical links': {
      pageConfig: { links: [canonical] },
      nativeCanonical: true,
      initialDescriptions: 0,
      initialCanonicals: 2,
    },
  };

  it.each(Object.entries(headFixtures))('hydrates and navigates with %s', async (_name, fixture) => {
    process.env.ICE_CORE_ROUTER = 'true';
    const homeData = { pageConfig: fixture.pageConfig };
    const DeferredDescription = React.lazy(async () => ({ default: () => <meta {...description} /> }));
    const routesWithLink = (RouteLink: typeof Link, RouteOutlet: typeof Outlet) => () => {
      const routes = [{
        id: 'home',
        path: '/',
        componentName: 'Home',
        lazy: async () => ({
          Component: () => (
            <>
              {fixture.nativeTitle && <title>Home title</title>}
              {fixture.nativeDescription && <meta {...description} />}
              {fixture.deferredDescription && (
                <React.Suspense fallback={null}><DeferredDescription /></React.Suspense>
              )}
              {fixture.completedSuspense && (
                <React.Suspense fallback={null}><span>Unrelated content</span></React.Suspense>
              )}
              {fixture.nativeCanonical && <link {...canonical} />}
              <Page />
              <RouteLink to="/next">Next</RouteLink>
            </>
          ),
          loader: async () => homeData,
        }),
      }, {
        id: 'next',
        path: '/next',
        componentName: 'Next',
        lazy: async () => ({
          Component: () => <h1>Next page</h1>,
          loader: async () => {
            await updateRoutesConfig({ pageConfig: { title: 'Next title' } });
            return null;
          },
        }),
      }];
      if (!fixture.deferredDescription) return routes;

      return [{
        id: 'layout',
        path: '/',
        componentName: 'Layout',
        lazy: async () => ({ Component: () => <><meta {...description} /><RouteOutlet /></> }),
        children: routes,
      }];
    };
    const result = await renderToHTML({ req: { url: '/' } as any }, {
      ...renderOptions,
      Document: () => (
        <html>
          <head>
            <Links />
            {fixture.nativeTitle && <Title />}
            {fixture.staticDescription && <meta id="static-description" name="description" content={fixture.staticDescription} />}
            <Meta MetaElement={fixture.MetaElement} />
          </head>
          <body><Main /><Scripts /></body>
        </html>
      ),
      createRoutes: routesWithLink(Link, Outlet),
      renderMode: 'SSR',
      preRender: fixture.deferredDescription,
      disableFallback: true,
    });
    expect(result.statusCode).toBe(200);
    const html = new DOMParser().parseFromString(result.value as string, 'text/html');
    document.head.innerHTML = html.head.innerHTML;
    document.body.innerHTML = html.body.innerHTML;
    const staticDescription = document.getElementById('static-description');
    if (fixture.staticDescription) expect(staticDescription?.getAttribute('content')).toBe(fixture.staticDescription);
    (window as any).__ICE_APP_CONTEXT__ = {
      appData: {},
      loaderData: { home: homeData },
      routePath: '/',
      renderMode: 'SSR',
    };
    const button = document.querySelector('button');
    expect(button.textContent).toBe('count: 0');
    const onRecoverableError = vi.fn();
    // Server and client use separate module instances in a real app.
    vi.resetModules();
    const { default: hydrateApp } = await import('../src/runClientApp.js');
    const { Link: ClientLink, Outlet: ClientOutlet } = await import('react-router-dom');
    await act(async () => {
      root = await hydrateApp({
        ...renderOptions,
        createRoutes: routesWithLink(ClientLink, ClientOutlet),
        app: { default: { app: { onRecoverableError } } },
        hydrate: true,
      });
    });
    expect(document.querySelector('button')).toBe(button);
    await act(async () => button.click());
    expect(button.textContent).toBe('count: 1');
    expect(document.querySelectorAll(descriptionSelector)).toHaveLength(fixture.initialDescriptions);
    expect(document.querySelectorAll('meta[name="keywords"]')).toHaveLength(fixture.initialKeywords || 0);
    expect(document.querySelectorAll(viewportSelector)).toHaveLength(fixture.initialViewports || 0);
    expect(document.querySelectorAll(canonicalSelector)).toHaveLength(fixture.initialCanonicals || 0);
    await act(async () => document.querySelector('a').click());
    expect(window.location.pathname).toBe('/next');
    expect(document.querySelector('h1')?.textContent).toBe('Next page');
    expect(document.title).toBe('Next title');
    if (fixture.deferredDescription) {
      expect(document.getElementById('static-description')).toBe(staticDescription);
      expect(document.querySelector(`${descriptionSelector}[data-route-meta]`)).toBe(null);
    } else {
      const remainingDescriptions = document.querySelectorAll(descriptionSelector);
      expect(remainingDescriptions).toHaveLength(staticDescription ? 1 : 0);
      if (staticDescription) expect(remainingDescriptions[0]).toBe(staticDescription);
    }
    expect(document.querySelector('meta[name="keywords"]')).toBe(null);
    expect(document.querySelector(viewportSelector)).toBe(null);
    expect(document.querySelector(canonicalSelector)).toBe(null);
    expect(onRecoverableError).not.toHaveBeenCalled();
  });
});
