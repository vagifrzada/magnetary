import { defineConfig } from 'tsup';

// tsup 9 has no --noExternal CLI flag. The shared package ships TypeScript source,
// so it has to be bundled rather than imported at runtime.
export default defineConfig({
  noExternal: ['@magnetary/shared'],
});
