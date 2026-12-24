import { build } from 'esbuild';

await build({
  entryPoints: {
    server: 'server/src/index.ts',
    doctor: 'server/src/doctor-cli.ts',
    'approve-mcp': 'server/src/approve-mcp.ts',
  },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // cross-spawn is CommonJS and needs a require() when bundled as ESM.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
