import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts'],
  format: 'esm',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // Third-party packages stay external and are loaded from node_modules at runtime...
  skipNodeModulesBundle: true,
  // ...except the workspace packages: they ship TypeScript source, which Node cannot run.
  noExternal: [/^@loopsmith\//],
  // tsup still strips the `node:` prefix from built-in imports by default.
  removeNodeProtocol: false,
})
