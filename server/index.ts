import { startServer } from './server.ts';

const list = (value = '') => value.split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
const number = (value: string | undefined, fallback: number) => Number(value) || fallback;

const server = await startServer({
  port: number(process.env.PORT, 8080),
  allowedOrigins: list(process.env.ALLOWED_ORIGINS),
  maxPlayers: number(process.env.MAX_PLAYERS, 300),
  maxPerAddress: number(process.env.MAX_PER_ADDRESS, 60),
});
console.log(`Ragdoll Football Arena server on port ${server.port}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    // Give connections a moment to close, but never hold up a restart.
    setTimeout(() => process.exit(0), 2000).unref();
    await server.close();
    process.exit(0);
  });
}
