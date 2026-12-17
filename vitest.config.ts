import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vitest/config';
import { getHookFiles } from './packages/ice/esm/requireHook.js';

const moduleNameMapper = getHookFiles().reduce((mapper, [id, value]) => {
  mapper[`^${id}$`] = value;
  return mapper;
}, {});
const runtimeRequire = createRequire(new URL('./packages/runtime/package.json', import.meta.url));
const routerDOMPackage = runtimeRequire.resolve('react-router-dom/package.json');
const routerPackage = createRequire(routerDOMPackage).resolve('react-router/package.json');

export default defineConfig({
  resolve: {
    alias: [
      ...Object.entries(moduleNameMapper).map(([find, replacement]) => ({ find, replacement })),
      { find: /^react-router-dom$/, replacement: join(dirname(routerDOMPackage), 'dist/index.js') },
      { find: /^react-router$/, replacement: join(dirname(routerPackage), 'dist/index.js') },
    ],
  },
  test: {
    setupFiles: ['./tests/utils/setupDOM.ts'],
    deps: {
      // Let vi.resetModules reset router contexts between server rendering and hydration.
      inline: [/react-router/],
    },
    testTimeout: 120000,
    hookTimeout: 120000,
    // To avoid error `Segmentation fault (core dumped)` in CI environment, disable threads
    // ref: https://github.com/vitest-dev/vitest/issues/317
    threads: false,
    exclude: [
      '**/node_modules/**',
      '**/esm/**',
      '**/tests/fixtures/**',
      'examples/**',
    ],
    coverage: {
      reporter: ['cobertura', 'text'],
      include: ['**/packages/**'],
      exclude: [
        '**/bundles/compiled/**',
        // App runtime has been tested by unit test case
        '**/packages/runtime/esm/**',
        '**/packages/route-manifest/esm/**',
        '**/packages/miniapp-runtime/esm/**',
        '**/tests/**',
      ],
    },
    environment: 'node',
  },
  mode: 'test',
});
