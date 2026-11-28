import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// Dev only: list local sample exports (folders named sampleset*) so the landing page can offer them.
const samples = (): Plugin => ({
  name: 'local-samples',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__samples', (_req, res) => {
      const root = server.config.root;
      const out = readdirSync(root)
        .filter((d) => d.startsWith('sampleset') && statSync(join(root, d)).isDirectory())
        .map((d) => ({ name: d, files: readdirSync(join(root, d)).filter((f) => /^(result\.json|messages\d*\.html)$/i.test(f)) }));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(out));
    });
  },
});

export default defineConfig({ plugins: [samples()] });
