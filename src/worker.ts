import { handleAuth, handleUserData } from '../functions/api/auth';

interface Env {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/health') return Response.json({ ok: true });
    if (url.pathname.startsWith('/api/')) {
      try {
        if (url.pathname.startsWith('/api/auth/')) return await handleAuth(request, env);
        if (url.pathname === '/api/data') return await handleUserData(request, env);
        return Response.json({ error: 'API 路径不存在', path: url.pathname }, { status: 404 });
      } catch (error) {
        console.error('API request failed', error);
        return Response.json({ error: '服务器处理请求失败', detail: error instanceof Error ? error.message : '未知错误' }, { status: 500 });
      }
    }
    return env.ASSETS.fetch(request);
  }
};
