import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { it } from 'vitest';

it('matches routes without loading React in a fresh Node process', () => {
  execFileSync(process.execPath, ['--input-type=module', '--eval', `
    import { strict as assert } from 'assert';
    import { createRequire } from 'module';
    import { resolve } from 'path';

    const require = createRequire(resolve('package.json'));
    const { default: matchRoutes } = await import('@ice/runtime/matchRoutes');
    for (const router of ['true', 'false']) {
      process.env.ICE_CORE_ROUTER = router;
      const [match] = matchRoutes([{ id: 'home', path: '/' }], '/');
      assert.equal(match.route.id, 'home');
    }
    for (const name of ['react', 'react-dom']) {
      assert.equal(require.cache[require.resolve(name)], undefined, name + ' was loaded');
    }
  `], { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8' });
});
