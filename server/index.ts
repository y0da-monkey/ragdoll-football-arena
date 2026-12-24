import { join } from 'node:path';
import { startHelper, startServer } from './server.ts';

const list = (value = '') => value.split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
const number = (value: string | undefined, fallback: number) => Number(value) || fallback;

const { HELPER } = process.env; // set when a busy server starts this program a second time
const statsFolder = process.env.STATS_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH; // Railway sets this when there is a volume
const server = HELPER
  ? await startHelper(JSON.parse(HELPER))
  : await startServer({
      port: number(process.env.PORT, 8080),
      allowedOrigins: list(process.env.ALLOWED_ORIGINS),
      maxPlayers: number(process.env.MAX_PLAYERS, 300),
      maxPerAddress: number(process.env.MAX_PER_ADDRESS, 60),
      helpers: { max: number(process.env.PROCESSES, 2) - 1 },
      statsFile: statsFolder && join(statsFolder, 'stats.json'),
    });
if ('port' in server) console.log(`Ragdoll Football Arena server on port ${server.port}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    // Give connections a moment to close, but never hold up a restart.
    setTimeout(() => process.exit(0), 2000).unref();
    await server.close();
    process.exit(0);
  });
}
