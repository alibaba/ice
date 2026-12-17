import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const packagesDir = resolve(process.argv[2]);
const require = createRequire(import.meta.url);
const tsc = require.resolve('typescript/lib/tsc.js');

function tarball(name) {
  const filename = readdirSync(packagesDir).find(file => file.startsWith(`${name}-`) && file.endsWith('.tgz'));
  if (!filename) {
    throw new Error(`Missing ${name} tarball in ${packagesDir}`);
  }
  return join(packagesDir, filename);
}

const fixture = mkdtempSync(join(tmpdir(), 'ice-jsx-import-source-'));
const options = { cwd: fixture, stdio: 'inherit' };

try {
  writeFileSync(join(fixture, 'package.json'), '{"private":true,"type":"module"}\n');
  execFileSync('npm', [
    'install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock',
    'react@19.3.1', 'react-dom@19.3.1', '@types/react@19.0.0',
    tarball('ice-runtime'), tarball('ice-jsx-runtime'),
  ], options);
  writeFileSync(join(fixture, 'index.tsx'), `
export const valid = <><a href="/">Home</a></>;
// @ts-expect-error JSX must still validate intrinsic attributes.
export const invalid = <a href={1} />;
`);

  for (const [resolution, module] of [['node', 'esnext'], ['NodeNext', 'NodeNext']]) {
    for (const importSource of ['@ice/jsx-runtime', '@ice/runtime/react']) {
      for (const jsx of ['react-jsx', 'react-jsxdev']) {
        execFileSync(process.execPath, [
          tsc, '--strict', '--noEmit', '--target', 'es2022', '--module', module, '--moduleResolution', resolution,
          '--jsx', jsx, '--jsxImportSource', importSource, 'index.tsx',
        ], options);
        console.log(`Type-checked ${importSource} using ${jsx} and ${resolution} resolution`);
      }
    }
  }
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
