import { build } from 'esbuild';
const banner = {
  js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
};
for (const entry of ['main', 'migrate']) {
  await build({
    entryPoints: [`src/${entry}.ts`],
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    outfile: `dist/${entry}.js`,
    external: ['pg-native'],
    banner,
    logLevel: 'warning',
  });
}
