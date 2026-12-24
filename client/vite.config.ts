import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works under https://<user>.github.io/<repo>/ and any other folder.
  base: './',
  // Changes with every build. Tells browsers to replace their stored copy of the game.
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) },
  server: { fs: { allow: ['..'] } }, // the game rules live in ../shared
  build: {
    outDir: '../dist/client',
    emptyOutDir: true,
    rolldownOptions: { input: ['index.html', 'stats.html'].map((name) => `${import.meta.dirname}/${name}`) },
    chunkSizeWarningLimit: 4000, // the physics engine ships as one large WebAssembly chunk
  },
});
