import type { RouteMatch, LoadersData, LoaderData, RouteConfig } from './types.js';

export function getMeta(
  matches: RouteMatch[],
  loadersData: LoadersData,
): React.MetaHTMLAttributes<HTMLMetaElement>[] {
  return getMergedValue('meta', matches, loadersData) || [];
}

export function getLinks(
  matches: RouteMatch[],
  loadersData: LoadersData,
): React.LinkHTMLAttributes<HTMLLinkElement>[] {
  return getMergedValue('links', matches, loadersData) || [];
}

export function getScripts(
  matches: RouteMatch[],
  loadersData: LoadersData,
): React.ScriptHTMLAttributes<HTMLScriptElement>[] {
  return getMergedValue('scripts', matches, loadersData) || [];
}

export function getTitle(matches: RouteMatch[], loadersData: LoadersData): string {
  return getMergedValue('title', matches, loadersData);
}

/**
 * merge value for each matched route
 */
function getMergedValue(key: string, matches: RouteMatch[], loadersData: LoadersData) {
  let result;
  for (let match of matches) {
    const routeId = match.route.id;
    const data = loadersData[routeId]?.pageConfig;
    const value = data?.[key];

    if (Array.isArray(value)) {
      // merge array
      result = result ? result.concat(value) : value;
    } else if (value) {
      // overwrite
      result = value;
    }
  }

  return result;
}

/**
 * update routes config to document.
 */
export async function updateRoutesConfig(loaderData: LoaderData) {
  const routeConfig = loaderData?.pageConfig;

  const title = routeConfig?.title;

  if (title) {
    // A page's native title can be first until React unmounts the old route.
    const routeTitle = document.head.querySelector('title[data-route-title]');
    if (routeTitle) routeTitle.textContent = title;
    else document.title = title;
  }
  const meta = routeConfig?.meta || [];
  const links = routeConfig?.links || [];
  const scripts = routeConfig?.scripts || [];

  await Promise.all([
    updateMeta(meta),
    updateAssets('link', links),
    updateAssets('script', scripts),
  ]);
}


const metaCountSelector = 'meta[name=ice-meta-count]';
const routeMetaSelector = 'meta[data-route-meta]';
const priorityMetaSelector = 'meta[charset], meta[name=viewport]';
export const routeMetaStartName = 'ice-route-meta-start';
export const appHeadStart = 'ice-app-head-start';
const routeMetaStartSelector = `meta[name="${routeMetaStartName}"]`;
const appHeadStartSelector = `meta[name="${appHeadStart}"]`;
const inlineMetaStartSelector = 'template[data-ice-route-meta-start]';
const inlineMetaEndSelector = 'template[data-ice-route-meta-end]';
const metaBoundaryNames = new Set([routeMetaStartName, 'ice-meta-count', appHeadStart]);
const metaIdentitiesAttribute = 'data-route-meta-identities';
const metaIdentityAttributes = [
  ['name', 'name'],
  ['content', 'content'],
  ['property', 'property'],
  ['httpEquiv', 'http-equiv'],
  ['charSet', 'charset'],
] as const;

export function getPriorityMetaIdentities(meta: RouteConfig['meta'], defaults: React.HTMLAttributes<HTMLMetaElement>) {
  // Only charset and viewport can escape both custom-renderer boundaries.
  const identities = meta.map(item => ({ ...defaults, ...item }))
    .filter(item => item.charSet != null || item.name === 'viewport')
    .map(item => JSON.stringify(metaIdentityAttributes.map(([prop]) => item[prop] ?? null)));
  return identities.length ? JSON.stringify(identities) : undefined;
}

function getMetaNodeIdentity(meta: HTMLMetaElement): string {
  return JSON.stringify(metaIdentityAttributes.map(([, attribute]) => meta.getAttribute(attribute)));
}

function getBoundedRouteMetaTags(start: Element, end: Element): HTMLMetaElement[] | null {
  if (!start || !end) return null;

  const tags: HTMLMetaElement[] = [];
  for (let sibling = start.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
    if (sibling === end) return tags;
    if (sibling.tagName.toLowerCase() === 'meta') {
      const meta = sibling as HTMLMetaElement;
      if (!metaBoundaryNames.has(meta.name)) tags.push(meta);
    }
  }
  return null;
}

function getRouteMetaTags(head: HTMLHeadElement, countTag: HTMLMetaElement): Set<HTMLMetaElement> {
  const tags = new Set(head.querySelectorAll<HTMLMetaElement>(routeMetaSelector));
  const count = Number(countTag.content);

  const bounded = getBoundedRouteMetaTags(head.querySelector(routeMetaStartSelector), countTag);
  bounded?.forEach(tag => tags.add(tag));
  // Meta with itemProp stays where it was authored instead of joining the hoisted meta.
  const inline = getBoundedRouteMetaTags(
    head.querySelector(inlineMetaStartSelector),
    head.querySelector(inlineMetaEndSelector),
  );
  inline?.forEach(tag => tags.add(tag));

  const identities = countTag.getAttribute(metaIdentitiesAttribute);
  if (identities !== null) {
    let recordedIdentities: string[];
    try {
      recordedIdentities = JSON.parse(identities);
    } catch {
      return tags;
    }
    if (!Array.isArray(recordedIdentities)) return tags;

    const expected = new Map<string, number>();
    for (const identity of recordedIdentities) {
      expected.set(identity, (expected.get(identity) || 0) + 1);
    }
    const candidates = new Map<string, HTMLMetaElement[]>();
    head.querySelectorAll<HTMLMetaElement>(priorityMetaSelector).forEach((tag) => {
      const identity = getMetaNodeIdentity(tag);
      if (tags.has(tag)) {
        if (expected.has(identity)) expected.set(identity, expected.get(identity) - 1);
      } else if (expected.has(identity) && tag.getAttributeNames().every(
        name => metaIdentityAttributes.some(([, attribute]) => attribute === name),
      )) {
        // A legacy renderer can omit data-route-meta. Never claim a static
        // tag with additional attributes (e.g. an id) based on content alone.
        const matches = candidates.get(identity) || [];
        matches.push(tag);
        candidates.set(identity, matches);
      }
    });
    // If a static or React-owned tag shares the same identity, leave ambiguous tags alone.
    candidates.forEach((matches, identity) => {
      if (matches.length === expected.get(identity)) matches.forEach(tag => tags.add(tag));
    });
    return tags;
  }

  // The bounds reflect what a custom renderer actually emitted. Previous documents
  // without bounds use the count and the original order.
  if (bounded || inline || tags.size >= count) return tags;
  let tag = countTag.previousElementSibling;
  for (let i = 0; i < count && tag; tag = tag.previousElementSibling) {
    if (tag.tagName.toLowerCase() === 'meta') {
      const meta = tag as HTMLMetaElement;
      if (metaBoundaryNames.has(meta.name)) continue;
      tags.add(meta);
    }
    i++;
  }
  return tags;
}

// Stylesheets are resources in React 19 and use a separate matching mechanism.
const hoistedTagSelector = 'meta, link:not([rel="stylesheet" i]), title:not([itemprop])';
const linkIdentityAttributes = ['href', 'rel', 'title', 'crossorigin'];

function getHeadTagIdentity(tag: Element): string {
  // React claims the first title, regardless of its text.
  if (tag.localName === 'title') return 'title';
  if (tag.localName === 'meta') return `meta:${getMetaNodeIdentity(tag as HTMLMetaElement)}`;
  return `link:${JSON.stringify(linkIdentityAttributes.map(attribute => tag.getAttribute(attribute)))}`;
}

function clearRouteMetaBounds(head: HTMLHeadElement, countTag: HTMLMetaElement, count: number) {
  head.querySelector(routeMetaStartSelector)?.remove();
  head.querySelector(inlineMetaStartSelector)?.remove();
  head.querySelector(inlineMetaEndSelector)?.remove();
  countTag.removeAttribute(metaIdentitiesAttribute);
  countTag.content = String(count);
}

// React 19 claims the first matching node in document order. A streamed
// Suspense boundary may deliver its hoisted tags directly under body while
// the parser is still running. Only move nodes that collide with a head tag.
function prioritizeAppHeadTags(document: Document, appStart: Element, routeTags: Set<Element>) {
  const { head, body } = document;
  const documentTags = new Map<string, Element>();
  const appTags: Element[] = [];
  for (const tag of head.querySelectorAll(hoistedTagSelector)) {
    if (routeTags.has(tag)) continue;
    if (appStart && (appStart.compareDocumentPosition(tag) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      appTags.push(tag);
    } else {
      const identity = getHeadTagIdentity(tag);
      if (!documentTags.has(identity)) documentTags.set(identity, tag);
    }
  }

  // Priority metadata (viewport and charset) can precede the app boundary.
  // Keep unmarked tags ahead of the ones ICE removes during navigation.
  for (const tag of routeTags) {
    const identity = getHeadTagIdentity(tag);
    if (documentTags.has(identity)) head.appendChild(tag);
    else documentTags.set(identity, tag);
  }

  if (!appStart || !documentTags.size) return;

  function prioritize(tag: Element) {
    const first = documentTags.get(getHeadTagIdentity(tag));
    if (!first || first.parentNode !== head) return;
    if (first.localName === 'title') first.setAttribute('data-route-title', 'true');
    head.insertBefore(tag, first);
  }

  function handleStreamedTag(node: Node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node as Element;
    if (tag.matches(hoistedTagSelector) && !tag.hasAttribute('itemprop')) prioritize(tag);
  }

  appTags.forEach(prioritize);
  if (!body) return;
  Array.from(body.children).forEach(handleStreamedTag);
  if (document.readyState === 'loading') {
    const observer = new MutationObserver(records => {
      for (const record of records) record.addedNodes.forEach(handleStreamedTag);
    });
    observer.observe(body, { childList: true });
    document.addEventListener('DOMContentLoaded', () => observer.disconnect(), { once: true });
  }
}

export function prepareDocumentForHydration(container: Element | Document): void {
  const document = (container.ownerDocument || container) as Document;
  const { head } = document;
  const appStart = head.querySelector(appHeadStartSelector);
  const countTag = head.querySelector<HTMLMetaElement>(metaCountSelector);
  const routeTags = new Set<Element>(head.querySelectorAll('link[data-route-link]:not([rel="stylesheet" i])'));
  if (countTag) {
    const routeMeta = getRouteMetaTags(head, countTag);
    routeMeta.forEach((tag) => {
      tag.setAttribute('data-route-meta', 'true');
      routeTags.add(tag);
    });
    // The tags now carry their ownership. Stop using the range before moving app tags.
    clearRouteMetaBounds(head, countTag, routeMeta.size);
  }

  prioritizeAppHeadTags(document, appStart, routeTags);
  appStart?.remove();
}

function detachHeadTags(tags: Iterable<Element>) {
  let detached: DocumentFragment;
  for (const tag of tags) {
    if (!tag.isConnected) continue;
    detached = detached || document.createDocumentFragment();
    detached.appendChild(tag);
  }
}

function updateMeta(meta: RouteConfig['meta']): void {
  const { head } = document;
  const metaCountEl = head.querySelector<HTMLMetaElement>(metaCountSelector);
  if (!metaCountEl) {
    console.warn('Can not find meta element.');
    return;
  }

  const oldTags = getRouteMetaTags(head, metaCountEl);
  const newTags = meta.map(item => {
    const tag = reactElementToDOM('meta', item);
    tag.setAttribute('data-route-meta', 'true');
    return tag;
  });

  // Keep removed hoisted nodes under a detached parent so React can still unmount them.
  detachHeadTags(oldTags);
  newTags.forEach(tag => head.insertBefore(tag, metaCountEl));

  clearRouteMetaBounds(head, metaCountEl, newTags.length);
}

const DOMAttributeNames: Record<string, string> = {
  acceptCharset: 'accept-charset',
  className: 'class',
  htmlFor: 'for',
  httpEquiv: 'http-equiv',
  noModule: 'noModule',
};

type ElementProps = RouteConfig['meta'][0] | RouteConfig['links'][0] | RouteConfig['scripts'][0];

/**
 * map element props to dom
 * https://github.com/vercel/next.js/blob/canary/packages/next/client/head-manager.ts#L9
 */
function reactElementToDOM(type: string, props: ElementProps): HTMLElement {
  const el: HTMLElement = document.createElement(type);

  for (const p in props) {
    // we don't render undefined props to the DOM
    if (props[p] === undefined) continue;

    const attr = DOMAttributeNames[p] || p.toLowerCase();
    if (
      type === 'script' &&
      (attr === 'async' || attr === 'defer' || attr === 'noModule')
    ) {
      (el as HTMLScriptElement)[attr] = !!props[p];
    } else {
      el.setAttribute(attr, props[p]);
    }
  }

  return el;
}

const looseToArray = <T extends {}>(input: any): T[] => [].slice.call(input);

/**
 * Load links/scripts for current page.
 * Remove links/scripts for the last page.
 */
async function updateAssets(type: string, assets: RouteConfig['links'] | RouteConfig['scripts']) {
  const oldTags: HTMLStyleElement[] = looseToArray<HTMLStyleElement>(
    document.querySelectorAll(`${type}[data-route-${type}]`),
  );

  await Promise.all(assets.map((asset) => {
    return appendTags(type, asset);
  }));

  if (type === 'link') {
    detachHeadTags(oldTags);
  } else {
    oldTags.forEach(tag => tag.parentNode?.removeChild(tag));
  }
}

async function appendTags(type: string, props: ElementProps) {
  return new Promise((resolve, reject) => {
    const tag = reactElementToDOM(type, props);

    tag.setAttribute(`data-route-${type}`, 'true');

    tag.onload = () => {
      resolve(null);
    };

    tag.onerror = () => {
      reject();
    };

    document.head.appendChild(tag);
  });
}
