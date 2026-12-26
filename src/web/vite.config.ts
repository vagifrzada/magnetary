import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Asks for the main font along with the page, not after the stylesheet, so the first text is drawn in it. */
const preloadFont: Plugin = {
  name: 'magnetary-preload-font',
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle }) {
      const font = Object.keys(bundle ?? {}).find((file) => /onest-latin-wght-normal[^/]*\.woff2$/.test(file));
      if (font === undefined) return [];
      const attrs = { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: `/${font}` };
      return [{ tag: 'link', attrs, injectTo: 'head' }];
    },
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFont],
  server: {
    proxy: {
      // The end-to-end run points this at its own server with API_TARGET.
      '/api': process.env.API_TARGET ?? 'http://localhost:4000',
    },
  },
  build: {
    rolldownOptions: {
      // Building a zod schema changes nothing outside it, so the schemas only the server's answers need (and zod with
      // them) are left out of every file that doesn't check anything with one.
      treeshake: { manualPureFunctions: ['z'] },
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'router', test: /node_modules[\\/]react-router[\\/]/ },
            { name: 'query', test: /node_modules[\\/](@tanstack|idb-keyval)[\\/]/ },
            // Each only loads with the pages that need it.
            { name: 'zod', test: /node_modules[\\/]zod[\\/]/ },
            {
              name: 'markdown',
              test: /node_modules[\\/](.*markdown.*|micromark.*|mdast.*|hast.*|unist.*|vfile.*|remark.*|unified|property-information)[\\/]/,
            },
            // The rest of what every start needs in one file: split by who shares it, it came as twenty small requests.
            { name: 'start', tags: ['$initial'] },
          ],
        },
      },
    },
  },
});
