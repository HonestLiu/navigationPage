import { handleAuth, handleUserData } from '../functions/api/auth';

interface Env {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/auth/')) return handleAuth(request, env);
    if (url.pathname === '/api/data') return handleUserData(request, env);
    return env.ASSETS.fetch(request);
  }
};
