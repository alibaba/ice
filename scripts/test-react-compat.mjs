import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { execa } from 'execa';
import getPort from 'get-port';
import puppeteer from 'puppeteer';

const reactVersion = process.env.REACT_VERSION || '19.3.1';
const bundlers = (process.env.ICE_REACT_COMPAT_BUNDLERS || 'webpack,rspack').split(',');
const host = '127.0.0.1';
const timeout = 30_000;
const cli = 'node_modules/@ice/app/bin/ice-cli.mjs';
const pages = [
  { key: 'index', path: '/', color: 'rgb(30, 70, 120)' },
  { key: 'about', path: '/about', color: 'rgb(110, 40, 70)' },
];

function counterSource(label) {
  return `import React, { useEffect, useState } from 'react';
export default function Counter() {
  const [count, setCount] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => { setHydrated(true); }, []);
  return <button id="counter" data-hydrated={hydrated} onClick={() => setCount(count + 1)}>${label} {count}</button>;
}
`;
}

function pageSource(key, revision = 'initial') {
  return `import React from 'react';
import { defineDataLoader, Link, useData } from 'ice';
import Counter from '../Counter';
import styles from './${key}.module.css';
export const dataLoader = defineDataLoader(async () => ({ value: '${key}-loader' }));
export const pageConfig = () => ({
  title: '${key} title',
  meta: [{ name: 'description', content: '${key} description' }],
});
export default function Page() {
  const data = useData();
  return <main>
    <h1 id="revision" className={styles.title}>${key} ${revision}</h1>
    <p id="react-version">{React.version}</p>
    <p id="loader">{data?.value}</p>
    ${key === 'index' ? '<Link to="/about">About</Link>' : ''}
    <Counter />
  </main>;
}
`;
}

async function writeSources(cwd) {
  await mkdir(join(cwd, 'src/pages'), { recursive: true });
  await Promise.all([
    writeFile(join(cwd, 'ice.config.mts'), `import { defineConfig } from '@ice/app';
export default defineConfig({ ssr: true, ssg: false });
`),
    writeFile(join(cwd, 'src/app.ts'), `import { defineAppConfig } from 'ice';
export default defineAppConfig(() => ({
  app: { onBeforeHydrate() { window.originalCounter = document.getElementById('counter'); } },
}));
`),
    writeFile(join(cwd, 'src/Counter.tsx'), counterSource('baseline')),
    ...pages.flatMap(({ key, color }) => [
      writeFile(join(cwd, `src/pages/${key}.tsx`), pageSource(key)),
      writeFile(join(cwd, `src/pages/${key}.module.css`), `.title { color: ${color}; }\n`),
    ]),
  ]);
}

async function run(command, args, cwd) {
  try {
    await execa(command, args, { cwd, all: true, timeout: 180_000 });
  } catch (error) {
    if (error.all) console.error(error.all);
    throw error;
  }
}

async function installFixture(cwd, artifacts) {
  await mkdir(cwd);
  const names = await readdir(artifacts);
  const dependencies = { react: reactVersion, 'react-dom': reactVersion };
  for (const name of ['@ice/runtime', '@ice/jsx-runtime', '@ice/app', '@ice/rspack-config']) {
    const prefix = `${name.replace('@ice/', 'ice-')}-`;
    const matches = names.filter(file => file.startsWith(prefix) && file.endsWith('.tgz'));
    assert.equal(matches.length, 1, `Expected one ${prefix}*.tgz in ${artifacts}`);
    await copyFile(join(artifacts, matches[0]), join(cwd, matches[0]));
    dependencies[name] = `file:./${matches[0]}`;
  }
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ private: true, dependencies }));
  await run('npm', ['install', '--strict-peer-deps', '--no-audit', '--no-fund'], cwd);
  await run('npm', ['ls', 'react', 'react-dom', '@ice/runtime', '@ice/jsx-runtime', '--all'], cwd);
  await writeSources(cwd);
}

async function waitForHTML(url, heading, dev) {
  const deadline = Date.now() + timeout;
  let html = '';
  do {
    assert.equal(dev.exitCode, null, `ice start exited with ${dev.exitCode}`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      html = await response.text();
      if (response.ok && html.includes(heading)) return html;
    } catch {
      // The dev server may still be compiling or restarting after a source edit.
    }
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error(`SSR at ${url} did not render ${heading}. Last response: ${html.slice(0, 300)}`);
}

function assertSSR(html, key, revision = 'initial') {
  assert(html.includes(`${key} ${revision}</h1>`), `Missing SSR heading for ${key}`);
  assert(html.includes(`<title>${key} title</title>`), `Missing pageConfig title for ${key}`);
  assert(html.includes(`id="loader">${key}-loader</p>`), `Missing SSR dataLoader output for ${key}`);
  assert(html.includes(`id="react-version">${reactVersion}</p>`), `Expected React ${reactVersion} in SSR for ${key}`);
}

async function withPage(browser, check) {
  const page = await browser.newPage();
  const errors = [];
  page.setDefaultTimeout(timeout);
  page.on('pageerror', error => errors.push(error.message));
  try {
    await check(page);
    assert.deepEqual(errors, [], 'Browser errors');
  } catch (error) {
    if (errors.length) console.error('Browser errors:', errors);
    throw error;
  } finally {
    await page.close();
  }
}

function waitForText(page, selector, text) {
  return page.waitForFunction(
    (element, value) => document.querySelector(element)?.textContent === value,
    {}, selector, text,
  );
}

async function checkHydration(page, url, key) {
  const response = await page.goto(url);
  assert.equal(response.status(), 200, url);
  await page.waitForSelector('#counter[data-hydrated="true"]');
  assert.equal(await page.$eval('#react-version', el => el.textContent), reactVersion);
  assert.equal(await page.$eval('#loader', el => el.textContent), `${key}-loader`);
  assert.deepEqual(await page.$$eval('head meta[name="description"]', tags => tags.map(tag => tag.content)), [`${key} description`]);
  assert(await page.$eval('#counter', el => el === window.originalCounter), 'Hydration replaced the server button');
  await page.click('#counter');
  await waitForText(page, '#counter', 'baseline 1');
}

async function checkDevelopment(cwd, browser, args) {
  const port = await getPort({ host });
  const url = `http://${host}:${port}/`;
  const dev = execa(process.execPath, [cli, 'start', '--no-open', '--host', host, '--port', String(port), ...args], {
    cwd,
    all: true,
    reject: false,
  });
  try {
    assertSSR(await waitForHTML(url, 'index initial</h1>', dev), 'index');
    await withPage(browser, async (page) => {
      await checkHydration(page, url, 'index');
      await page.evaluate(() => { window.fastRefreshDocument = true; });
      await writeFile(join(cwd, 'src/Counter.tsx'), counterSource('edited'));
      await waitForText(page, '#counter', 'edited 1');
      await writeFile(join(cwd, 'src/pages/index.tsx'), pageSource('index', 'edited'));
      await waitForText(page, '#revision', 'index edited');
      assert.equal(await page.$eval('#counter', el => el.textContent), 'edited 1', 'Route refresh reset component state');
      assert(await page.evaluate(() => window.fastRefreshDocument), 'Fast Refresh reloaded the document');
      assert.equal(await page.$eval('#loader', el => el.textContent), 'index-loader');
    });
    assertSSR(await waitForHTML(url, 'index edited</h1>', dev), 'index', 'edited');
  } finally {
    dev.kill('SIGTERM', { forceKillAfterTimeout: 1_500 });
    const result = await dev;
    if (result.all) console.log(result.all.split('\n').slice(-25).join('\n'));
  }
}

function getPageFiles(manifest, key) {
  const files = manifest.pages?.[key];
  assert(Array.isArray(files), `Missing manifest.pages[${key}]. Available keys: ${Object.keys(manifest.pages || {}).join(', ')}`);
  for (const extension of ['.js', '.css']) {
    assert(files.some(file => file.endsWith(extension)), `Missing ${extension} for ${key} in assets manifest: ${files.join(', ')}`);
  }
  return files;
}

async function checkProduction(cwd, browser, args) {
  await writeSources(cwd);
  await run(process.execPath, [cli, 'build', ...args], cwd);
  const build = join(cwd, 'build');
  const manifest = JSON.parse(await readFile(join(build, 'assets-manifest.json'), 'utf8'));
  const { publicPath, dataLoader } = manifest;
  const entryFiles = Object.values(manifest.entries).flat();
  assert(dataLoader, 'Missing data loader in assets manifest');
  const files = new Set([dataLoader, ...entryFiles, ...pages.flatMap(({ key }) => getPageFiles(manifest, key))]);
  const assets = new Map(Array.from(files, file => [`${publicPath}${file}`, file]));
  const originalEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  let server;
  try {
    const { renderToHTML } = await import(pathToFileURL(join(build, 'server/index.mjs')).href);
    server = createServer(async (req, res) => {
      const path = new URL(req.url, `http://${host}`).pathname;
      try {
        if (assets.has(path)) {
          const asset = assets.get(path);
          const content = await readFile(join(build, asset));
          res.setHeader('Content-Type', extname(asset) === '.css' ? 'text/css' : 'application/javascript');
          res.end(content);
        } else if (pages.some(page => page.path === path)) {
          const result = await renderToHTML({ req }, { disableFallback: true });
          res.writeHead(result.statusCode, result.headers);
          res.end(result.value);
        } else {
          res.writeHead(404).end();
        }
      } catch (error) {
        console.error(error);
        res.writeHead(500).end(error.message);
      }
    }).listen(0, host);
    await once(server, 'listening');
    const origin = `http://${host}:${server.address().port}`;
    for (const { key, path, color } of pages) {
      const url = `${origin}${path}`;
      const response = await fetch(url);
      assert.equal(response.status, 200, url);
      const html = await response.text();
      assertSSR(html, key);
      const pageFiles = getPageFiles(manifest, key);
      const initialFiles = [...new Set([dataLoader, ...pageFiles, ...entryFiles])];
      const scriptURLs = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g), ([, src]) => src);
      const jsURLs = initialFiles.filter(file => file.endsWith('.js')).map(file => `${publicPath}${file}`);
      assert.deepEqual(scriptURLs, jsURLs, `Incorrect SSR scripts for ${key}`);
      const stylesheetURLs = Array.from(html.matchAll(/<link\b[^>]*>/g), ([tag]) => tag)
        .filter(tag => tag.includes('rel="stylesheet"'))
        .map(tag => tag.match(/\bhref="([^"]+)"/)?.[1]);
      const cssFiles = [...new Set([...entryFiles, ...pageFiles].filter(file => file.endsWith('.css')))];
      assert.deepEqual(stylesheetURLs, cssFiles.map(file => `${publicPath}${file}`), `Incorrect SSR styles for ${key}`);
      await withPage(browser, async (page) => {
        const loaded = new Map();
        page.on('response', asset => loaded.set(new URL(asset.url()).pathname, asset.status()));
        await checkHydration(page, url, key);
        assert.equal(await page.$eval('#revision', el => getComputedStyle(el).color), color);
        for (const file of initialFiles) {
          assert.equal(loaded.get(`${publicPath}${file}`), 200, `Browser failed loading ${file} for ${key}`);
        }
        if (key === 'index') {
          await page.evaluate(() => { window.beforeNavigation = document; });
          await page.click('a[href="/about"]');
          await waitForText(page, '#revision', 'about initial');
          assert(await page.evaluate(() => window.beforeNavigation === document), 'Navigation reloaded the document');
          assert.equal(await page.title(), 'about title');
          assert.equal(await page.$eval('#loader', el => el.textContent), 'about-loader');
          assert.deepEqual(await page.$$eval('head meta[name="description"]', tags => tags.map(tag => tag.content)), ['about description']);
        }
      });
    }
  } finally {
    if (server) {
      await new Promise((done) => {
        server.close(done);
        server.closeAllConnections?.();
      });
    }
    if (originalEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnv;
  }
}

const [, , directory] = process.argv;
assert(directory, 'Usage: node scripts/test-react-compat.mjs <tarball-directory>');
assert(bundlers.every(bundler => ['webpack', 'rspack'].includes(bundler)), `Unknown bundlers: ${bundlers}`);
const fixtures = await mkdtemp(join(tmpdir(), 'ice-react-compat-'));
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    headless: 'new',
    args: process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
  });
  for (const bundler of bundlers) {
    const cwd = join(fixtures, bundler);
    const args = bundler === 'rspack' ? ['--speedup'] : [];
    console.log(`React ${reactVersion} with ${bundler}`);
    await installFixture(cwd, resolve(directory));
    await checkDevelopment(cwd, browser, args);
    console.log('Development SSR, hydration, and Fast Refresh passed');
    await checkProduction(cwd, browser, args);
    console.log('Production SSR, manifest assets, hydration, and client navigation passed');
  }
} finally {
  try {
    await browser?.close();
  } finally {
    await rm(fixtures, { recursive: true, force: true });
  }
}
