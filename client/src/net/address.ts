/** Set when the site is built (see docs/DEPLOYMENT.md). Without it, only a server on this computer is tried. */
export const SERVER_URL: string = import.meta.env.VITE_SERVER_URL || (import.meta.env.DEV ? 'ws://localhost:8080' : '');

/** The same server for ordinary web requests. */
export const SERVER_HTTP = SERVER_URL.replace(/^ws/, 'http');
