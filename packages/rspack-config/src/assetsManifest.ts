import type { Compiler } from '@rspack/core';

const pluginName = 'AssetsManifestPlugin';
const manifestFile = 'assets-manifest.json';
const pageChunkPrefix = /^p_/;

export default class AssetsManifestPlugin {
  public apply(compiler: Compiler) {
    const { RawSource } = compiler.webpack.sources;

    compiler.hooks.thisCompilation.tap(pluginName, (compilation) => {
      compilation.hooks.processAssets.tap({
        name: pluginName,
        // Use the manifest after Rspack has finalized asset filenames.
        stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT,
      }, () => {
        const asset = compilation.getAsset(manifestFile);
        if (!asset) return;

        // ICEPack writes async chunk IDs to pages. SSR looks up page assets by component name.
        const manifest: { pages: Record<string, string[]> } = JSON.parse(asset.source.source().toString());
        const pages = { ...manifest.pages };
        const namedPages = new Map<string, string[]>();

        for (const { id, name } of compilation.chunks) {
          if (id === undefined || !name || !pageChunkPrefix.test(name)) continue;

          const manifestKey = id.replace(pageChunkPrefix, '');
          const pageName = name.replace(pageChunkPrefix, '');
          if (manifestKey !== pageName && Object.prototype.hasOwnProperty.call(manifest.pages, manifestKey)) {
            namedPages.set(pageName, manifest.pages[manifestKey]);
            delete pages[manifestKey];
          }
        }

        if (namedPages.size > 0) {
          manifest.pages = { ...pages, ...Object.fromEntries(namedPages) };
          compilation.updateAsset(manifestFile, new RawSource(JSON.stringify(manifest)), asset.info);
        }
      });
    });
  }
}
