import * as React from 'react';
import { useAppContext, useAppData } from './AppContext.js';
import {
  appHeadStart,
  getLinks,
  getMeta,
  getPriorityMetaIdentities,
  getScripts,
  getTitle,
  routeMetaStartName,
} from './routesConfig.js';
import type { AssetsManifest, RouteMatch, WindowContext } from './types.js';
import getCurrentRoutePath from './utils/getCurrentRoutePath.js';

interface DocumentContext {
  main: React.ReactNode | null;
}

declare global {
  interface Window {
    renderAssets: string[];
  }
}

const Context = React.createContext<DocumentContext | undefined>(undefined);

Context.displayName = 'DocumentContext';

function useDocumentContext() {
  const value = React.useContext(Context);
  return value;
}

export const DocumentContextProvider = Context.Provider;

interface MetaElementProps extends React.MetaHTMLAttributes<HTMLMetaElement> {
  /** Forward this attribute when customizing how a route meta tag is rendered. */
  'data-route-meta'?: boolean;
}

interface MetaProps extends React.HTMLAttributes<HTMLMetaElement>{
  MetaElement?: React.ComponentType<MetaElementProps>;
}

export type MetaType = (props: MetaProps) => React.ReactElement;

export const Meta: MetaType = (props: MetaProps) => {
  const { matches, loaderData } = useAppContext();
  const meta = getMeta(matches, loaderData);
  const {
    MetaElement = 'meta',
    ...rest
  } = props;
  const isReact19 = React.version.startsWith('19.');
  const customMeta = MetaElement !== 'meta';
  const useInlineMetaBounds = isReact19 && customMeta;
  // React 19 keeps ordinary meta in order but can place charset and viewport first.
  const identities = useInlineMetaBounds ? getPriorityMetaIdentities(meta, rest) : undefined;
  const routeMetaMarker = isReact19 ? { 'data-route-meta': true } : {};
  const count = meta.length.toString();

  return (
    <>
      {customMeta && <meta name={routeMetaStartName} content="" />}
      {useInlineMetaBounds && <template data-ice-route-meta-start="" />}
      {meta.map(item => <MetaElement key={item.name} {...rest} {...item} {...routeMetaMarker} />)}
      {useInlineMetaBounds && <template data-ice-route-meta-end="" />}
      <meta name="ice-meta-count" content={count} data-route-meta-identities={identities} />
    </>
  );
};

interface TitleProps extends React.HTMLAttributes<HTMLTitleElement>{
  TitleElement?: React.ComponentType<React.HTMLAttributes<HTMLTitleElement>>;
}

export type TitleType = (props: TitleProps) => React.ReactElement;

export const Title: TitleType = (props: TitleProps) => {
  const { matches, loaderData } = useAppContext();
  const title = getTitle(matches, loaderData);
  const {
    TitleElement = 'title',
    ...rest
  } = props;

  return (
    <TitleElement {...rest}>{title}</TitleElement>
  );
};

interface LinksProps extends React.LinkHTMLAttributes<HTMLLinkElement>{
  LinkElement?: React.ComponentType<React.LinkHTMLAttributes<HTMLLinkElement>>;
}

export type LinksType = (props: LinksProps) => React.ReactElement;

export const Links: LinksType = (props: LinksProps) => {
  const { loaderData, matches, assetsManifest } = useAppContext();
  const {
    LinkElement = 'link',
    ...rest
  } = props;

  const routeLinks = getLinks(matches, loaderData);
  const pageAssets = getPageAssets(matches, assetsManifest);
  const entryAssets = getEntryAssets(assetsManifest);
  let styles = entryAssets.concat(pageAssets).filter(path => path.indexOf('.css') > -1);

  // Unique styles for duplicate CSS files.
  const cssSet = {};
  styles = styles.filter((style) => {
    if (cssSet[style]) return false;
    cssSet[style] = true;
    return true;
  });

  return (
    <>
      {
        routeLinks.map(routeLinkProps => {
          return <LinkElement key={routeLinkProps.href} {...rest} {...routeLinkProps} data-route-link />;
        })
      }
      {styles.map(style => <LinkElement key={style} {...rest} rel="stylesheet" type="text/css" href={style} />)}
    </>
  );
};

interface ScriptsProps extends React.ScriptHTMLAttributes<HTMLScriptElement>{
  ScriptElement?: React.ComponentType<React.ScriptHTMLAttributes<HTMLScriptElement>> | string;
}

export type ScriptsType = (props: ScriptsProps) => React.ReactElement;

export const Scripts: ScriptsType = (props: ScriptsProps) => {
  const { loaderData, matches, assetsManifest } = useAppContext();

  const {
    ScriptElement = 'script',
    ...rest
  } = props;

  const routeScripts = getScripts(matches, loaderData);
  const pageAssets = getPageAssets(matches, assetsManifest);
  const entryAssets = getEntryAssets(assetsManifest);
  // Page assets need to be load before entry assets, so when call dynamic import won't cause duplicate js chunk loaded.
  let scripts = pageAssets.concat(entryAssets).filter(path => path.indexOf('.js') > -1);
  if (assetsManifest.dataLoader) {
    scripts.unshift(`${assetsManifest.publicPath}${assetsManifest.dataLoader}`);
  }

  // Unique scripts for duplicate chunks.
  const jsSet = {};
  scripts = scripts.filter((script) => {
    if (jsSet[script]) return false;
    jsSet[script] = true;
    return true;
  });

  return (
    <>
      <Data ScriptElement={ScriptElement} />
      {assetsManifest.externals?.map(external => (
        <ScriptElement key={external} src={external} {...rest} data-external-script />
      ))}
      {
        routeScripts.map(routeScriptProps => {
          return <ScriptElement key={routeScriptProps.src} {...rest} {...routeScriptProps} data-route-script />;
        })
      }
      {
        scripts.map(script => {
          return <ScriptElement key={script} src={script} {...rest} />;
        })
      }
    </>
  );
};

export function getAllAssets(loaderData, matches, assetsManifest): Array<string> {
  const routeLinks = getLinks(matches, loaderData);
  const routeScripts = getScripts(matches, loaderData);
  const pageAssets = getPageAssets(matches, assetsManifest);
  const entryAssets = getEntryAssets(assetsManifest);

  // Page assets need to be load before entry assets, so when call dynamic import won't cause duplicate js chunk loaded.
  const assets = [].concat(routeLinks).concat(routeScripts).concat(pageAssets).concat(entryAssets);

  if (assetsManifest.dataLoader) {
    assets.unshift(`${assetsManifest.publicPath}${assetsManifest.dataLoader}`);
  }
  return assets;
}

export function usePageAssets() {
  const { loaderData, matches, assetsManifest } = useAppContext();
  return getAllAssets(loaderData, matches, assetsManifest);
}

interface DataProps {
  ScriptElement?: React.ComponentType<React.ScriptHTMLAttributes<HTMLScriptElement>> | string;
}

export type DataType = (props: DataProps) => React.ReactElement;

// use app context separately
export const Data: DataType = (props: DataProps) => {
  const { documentOnly, matches, downgrade, renderMode, serverData, loaderData, revalidate } = useAppContext();
  const appData = useAppData();
  const {
    ScriptElement = 'script',
  } = props;

  const matchedIds = matches.map(match => match.route.id);
  const routePath = matches.length > 0 ? encodeURI(getCurrentRoutePath(matches)) : '';
  const windowContext: WindowContext = {
    appData,
    loaderData,
    routePath,
    downgrade,
    matchedIds,
    documentOnly,
    renderMode,
    serverData,
    revalidate,
  };

  return (
    // Disable hydration warning for csr, initial app data may not equal csr result.
    // Should merge global context when there are multiple <Data />.
    <ScriptElement
      suppressHydrationWarning={documentOnly}
      dangerouslySetInnerHTML={{ __html: `!(function () {var a = window.__ICE_APP_CONTEXT__ || {};var b = ${JSON.stringify(windowContext)};for (var k in a) {b[k] = a[k]}window.__ICE_APP_CONTEXT__=b;})();` }}
    />
  );
};

/**
 * Flag of first chunk cache.
 */
export type FirstChunkCacheType = () => React.ReactElement;

export const FirstChunkCache: FirstChunkCacheType = () => {
  return <div dangerouslySetInnerHTML={{ __html: '<!--fcc-->' }} />;
};

export type MainType = (props: React.HTMLAttributes<HTMLDivElement>) => React.ReactElement;

export const Main: MainType = (props: React.HTMLAttributes<HTMLDivElement>) => {
  const { main } = useDocumentContext();
  const { appConfig } = useAppContext();
  const hasHoistedAppHead = main && React.version.startsWith('19.');

  return (
    <>
      {hasHoistedAppHead && <meta name={appHeadStart} content="" />}
      <div id={appConfig.app.rootId} {...props}>
        {main}
      </div>
    </>
  );
};

/**
 * merge assets info for matched route
 */
export function getPageAssets(matches: RouteMatch[], assetsManifest: AssetsManifest): string[] {
  const { pages, publicPath } = assetsManifest;

  let result = [];

  matches.forEach(match => {
    const { componentName } = match.route;
    const assets = pages[componentName];
    assets && assets.forEach(filePath => {
      result.push(`${publicPath}${filePath}`);
    });
  });

  return result;
}

export function getEntryAssets(assetsManifest: AssetsManifest): string[] {
  const { entries, publicPath } = assetsManifest;
  let result = [];

  Object.values(entries).forEach(assets => {
    result = result.concat(assets);
  });

  return result.map((filePath: string) => {
    const prefixes = ['http:', 'https:', '//'];
    if (prefixes.some(prefix => filePath.startsWith(prefix))) {
      return filePath;
    } else {
      return `${publicPath}${filePath}`;
    }
  });
}
