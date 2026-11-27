import type { NavItem, Engine } from './types';

// 数据后端抽象：web 版走服务端 API，Chrome 扩展版走 chrome.storage.local
export interface Backend {
    flushNow?(): Promise<void>;
    getKv(key: string): Promise<any>;
    setKv(key: string, value: any): Promise<void>;
    getNavItems(): Promise<NavItem[]>;
    saveNavItem(item: Partial<NavItem> & { id?: number }): Promise<NavItem>;
    deleteNavItem(id: number): Promise<void>;
    reorderNavItems(ids: number[]): Promise<void>;
    getEngines(): Promise<Engine[]>;
    setEngines(engines: Engine[]): Promise<void>;
    saveEngine(engine: Partial<Engine>): Promise<Engine>;
    updateEngine(id: string, engine: Partial<Engine>): Promise<Engine>;
    deleteEngine(id: string): Promise<void>;
    resetAll(): Promise<void>;
}

// ===== Web 后端：远端 API 封装，每个方法对应一个后端接口 =====
export class Api implements Backend {
    async getKv(key: string): Promise<any> {
        const r = await fetch('/api/kv/' + encodeURIComponent(key));
        return r.json();
    }

    async setKv(key: string, value: any): Promise<void> {
        await fetch('/api/kv/' + encodeURIComponent(key), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(value)
        });
    }

    async getNavItems(): Promise<NavItem[]> {
        const r = await fetch('/api/nav');
        return r.json();
    }

    async saveNavItem(item: Partial<NavItem> & { id?: number }): Promise<NavItem> {
        const method = item.id ? 'PUT' : 'POST';
        const url = item.id ? '/api/nav/' + item.id : '/api/nav';
        const r = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item)
        });
        return r.json();
    }

    async deleteNavItem(id: number): Promise<void> {
        await fetch('/api/nav/' + id, { method: 'DELETE' });
    }

    async reorderNavItems(ids: number[]): Promise<void> {
        await fetch('/api/nav-order', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: ids })
        });
    }

    async getEngines(): Promise<Engine[]> {
        const r = await fetch('/api/engines');
        return r.json();
    }

    async setEngines(engines: Engine[]): Promise<void> {
        // web 版无批量写入接口；各引擎的增删改由服务端负责，此处仅作占位
        return;
    }

    async saveEngine(engine: Partial<Engine>): Promise<Engine> {
        const r = await fetch('/api/engines', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(engine)
        });
        return r.json();
    }

    async updateEngine(id: string, engine: Partial<Engine>): Promise<Engine> {
        const r = await fetch('/api/engines/' + id, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(engine)
        });
        return r.json();
    }

    async deleteEngine(id: string): Promise<void> {
        await fetch('/api/engines/' + id, { method: 'DELETE' });
    }

    async resetAll(): Promise<void> {
        await fetch('/api/reset', { method: 'POST' });
    }
}

// Static site backend. All settings live in this browser; no server or API is required.
export class LocalStore implements Backend {
    protected storagePrefix = 'navigation:';
    private read<T>(key: string, fallback: T): T {
        try { const value = localStorage.getItem(`${this.storagePrefix}${key}`); return value === null ? fallback : JSON.parse(value) as T; }
        catch { return fallback; }
    }
    private write(key: string, value: unknown): void { localStorage.setItem(`${this.storagePrefix}${key}`, JSON.stringify(value)); }
    async getKv(key: string): Promise<any> { return this.read(key, null); }
    async setKv(key: string, value: any): Promise<void> { this.write(key, value); }
    async getNavItems(): Promise<NavItem[]> { return this.read('nav', []); }
    async saveNavItem(item: Partial<NavItem> & { id?: number }): Promise<NavItem> {
        const items = await this.getNavItems();
        const id = item.id ?? (items.length ? Math.max(...items.map(i => i.id)) + 1 : 1);
        const saved = { ...item, id } as NavItem;
        const index = items.findIndex(i => i.id === id);
        if (index < 0) items.push(saved); else items[index] = saved;
        this.write('nav', items); return saved;
    }
    async deleteNavItem(id: number): Promise<void> { this.write('nav', (await this.getNavItems()).filter(i => i.id !== id)); }
    async reorderNavItems(ids: number[]): Promise<void> {
        const items = await this.getNavItems(); const byId = new Map(items.map(i => [i.id, i]));
        this.write('nav', ids.map(id => byId.get(id)).filter(Boolean));
    }
    async getEngines(): Promise<Engine[]> { return this.read('engines', []); }
    async setEngines(engines: Engine[]): Promise<void> { this.write('engines', engines); }
    async saveEngine(engine: Partial<Engine>): Promise<Engine> {
        const list = await this.getEngines(); const saved = engine as Engine;
        const index = list.findIndex(e => e.id === engine.id);
        if (index < 0) list.push(saved); else list[index] = saved;
        this.write('engines', list); return saved;
    }
    async updateEngine(id: string, engine: Partial<Engine>): Promise<Engine> { return this.saveEngine({ ...engine, id } as Engine); }
    async deleteEngine(id: string): Promise<void> { this.write('engines', (await this.getEngines()).filter(e => e.id !== id)); }
    async resetAll(): Promise<void> { Object.keys(localStorage).filter(k => k.startsWith(this.storagePrefix)).forEach(k => localStorage.removeItem(k)); }
}

// Cloudflare Pages Function backend; local browser storage remains available for offline use.
export class CloudStore extends LocalStore {
    private loaded: Promise<Record<string, any>> | null = null;
    private revision = 0;
    private syncTimer: ReturnType<typeof setTimeout> | null = null;
    private syncInFlight: Promise<void> | null = null;
    private dirty = false;
    private cloudUserId: number | null = null;
    private legacyChecked = false;
    setUserId(id: number): void {
        if (this.cloudUserId === id) return;
        this.cloudUserId = id;
        this.storagePrefix = `navigation:cloud:${id}:`;
        this.loaded = null;
        this.legacyChecked = false;
        this.dirty = false;
    }
    private async request<T>(path: string, init?: RequestInit): Promise<T> {
        const response = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
        if (!response.ok) throw new Error((await response.text()) || `Cloud sync failed (${response.status})`);
        return response.status === 204 ? undefined as T : response.json();
    }
    private async cloudRead(): Promise<Record<string, any>> {
        if (!this.loaded) this.loaded = (async () => {
            const remote = await this.request<{ data: Record<string, any>; exists: boolean }>('/data');
            if (remote.exists) {
                const data = remote.data || {};
                for (const [key, value] of Object.entries(data)) await super.setKv(key, value);
                return data;
            }
            const local: Record<string, any> = {};
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                const prefix = this.storagePrefix;
                const legacy = 'navigation:';
                if (key?.startsWith(prefix) || (!this.legacyChecked && key?.startsWith(legacy) && !key.startsWith('navigation:cloud:'))) {
                    const dataKey = key.startsWith(prefix) ? key.slice(prefix.length) : key.slice(legacy.length);
                    try { local[dataKey] = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* ignore malformed local value */ }
                }
            }
            this.legacyChecked = true;
            if (Object.keys(local).length) {
                for (const [key, value] of Object.entries(local)) await super.setKv(key, value);
                this.dataChanged();
            }
            return local;
        })();
        return this.loaded;
    }
    private dataChanged(): void {
        this.revision++;
        this.dirty = true;
        if (this.syncTimer) clearTimeout(this.syncTimer);
        this.syncTimer = setTimeout(() => { void this.flush(); }, 250);
    }
    private async flush(): Promise<void> {
        if (this.syncTimer) { clearTimeout(this.syncTimer); this.syncTimer = null; }
        if (this.syncInFlight) { await this.syncInFlight; if (this.dirty) return this.flush(); return; }
        if (!this.dirty || !this.loaded) return;
        const revision = this.revision;
        this.syncInFlight = (async () => {
            try {
                const data = await this.cloudRead();
                await this.request('/data', { method: 'PUT', body: JSON.stringify(data), keepalive: true });
                if (this.revision === revision) this.dirty = false;
            } catch (error) {
                console.warn('Cloud sync deferred; changes remain saved in this browser.', error);
                if (this.syncTimer) clearTimeout(this.syncTimer);
                this.syncTimer = setTimeout(() => { void this.flush(); }, 3000);
            } finally { this.syncInFlight = null; }
        })();
        await this.syncInFlight;
        if (this.dirty && !this.syncTimer) void this.flush();
    }
    async flushNow(): Promise<void> {
        await this.flush();
        if (this.dirty) throw new Error('云端同步暂未完成，本地数据已保留并会自动重试');
    }
    private async changed(data: Record<string, any>): Promise<void> {
        // Persist each key locally first; remote sync is coalesced in the background.
        for (const [key, value] of Object.entries(data)) await super.setKv(key, value);
        this.dataChanged();
    }
    async getKv(key: string): Promise<any> { return (await this.cloudRead())[key] ?? null; }
    async setKv(key: string, value: any): Promise<void> {
        const data = await this.cloudRead(); data[key] = value;
        await super.setKv(key, value); this.dataChanged();
    }
    async getNavItems(): Promise<NavItem[]> { return (await this.cloudRead()).nav || []; }
    async saveNavItem(item: Partial<NavItem> & { id?: number }): Promise<NavItem> {
        const data = await this.cloudRead(); const items: NavItem[] = data.nav || [];
        const id = item.id ?? (items.length ? Math.max(...items.map(i => i.id)) + 1 : 1);
        const saved = { ...item, id } as NavItem; const index = items.findIndex(i => i.id === id);
        if (index < 0) items.push(saved); else items[index] = saved;
        data.nav = items; await this.changed(data); await super.saveNavItem(saved); return saved;
    }
    async deleteNavItem(id: number): Promise<void> { const d = await this.cloudRead(); d.nav = (d.nav || []).filter((i: NavItem) => i.id !== id); await this.changed(d); await super.deleteNavItem(id); }
    async reorderNavItems(ids: number[]): Promise<void> { const d = await this.cloudRead(); const byId = new Map((d.nav || []).map((i: NavItem) => [i.id, i])); d.nav = ids.map(id => byId.get(id)).filter(Boolean); await this.changed(d); await super.reorderNavItems(ids); }
    async getEngines(): Promise<Engine[]> { return (await this.cloudRead()).engines || []; }
    async setEngines(engines: Engine[]): Promise<void> { const d = await this.cloudRead(); d.engines = engines; await this.changed(d); await super.setEngines(engines); }
    async saveEngine(engine: Partial<Engine>): Promise<Engine> {
        const d = await this.cloudRead(); const list: Engine[] = d.engines || []; const saved = engine as Engine;
        const index = list.findIndex(e => e.id === engine.id); if (index < 0) list.push(saved); else list[index] = saved;
        d.engines = list; await this.changed(d); await super.saveEngine(saved); return saved;
    }
    async updateEngine(id: string, engine: Partial<Engine>): Promise<Engine> {
        return this.saveEngine({ ...engine, id });
    }
    async deleteEngine(id: string): Promise<void> { const d = await this.cloudRead(); d.engines = (d.engines || []).filter((e: Engine) => e.id !== id); await this.changed(d); await super.deleteEngine(id); }
    async resetAll(): Promise<void> { await this.request('/data', { method: 'DELETE' }); this.loaded = Promise.resolve({}); this.dirty = false; await super.resetAll(); }
}

// ===== Chrome 扩展后端：本地存储（chrome.storage.local）=====
// 扩展版无服务端，所有数据落在本地；多标签页同步由 chrome.storage.onChanged 负责。
// 启动时一次性把整个 storage 读入内存缓存，后续读取同步返回，避免 init 时几十次异步往返。
export class ChromeStore implements Backend {
    private storage = (globalThis as any).chrome?.storage?.local;
    private cache: Record<string, any> | null = null;
    private cacheReady: Promise<void> | null = null;

    private ensureCache(): Promise<void> {
        if (this.cache) return Promise.resolve();
        if (!this.cacheReady) {
            this.cacheReady = new Promise<void>((resolve) => {
                if (!this.storage) { this.cache = {}; resolve(); return; }
                this.storage.get(null, (o: any) => {
                    this.cache = o || {};
                    // 其他标签页写入时同步更新缓存
                    if (this.storage.onChanged) {
                        this.storage.onChanged.addListener((changes: any, area: string) => {
                            if (area !== 'local' || !this.cache) return;
                            for (const k of Object.keys(changes)) this.cache![k] = changes[k] ? changes[k].newValue : undefined;
                        });
                    }
                    resolve();
                });
            });
        }
        return this.cacheReady;
    }

    private get<T>(key: string, def: T): Promise<T> {
        return this.ensureCache().then(() => (key in this.cache! ? this.cache![key] : def));
    }

    private set(key: string, value: any): Promise<void> {
        return this.ensureCache().then(() => {
            this.cache![key] = value;
            if (!this.storage) return;
            return new Promise<void>((resolve) => this.storage.set({ [key]: value }, () => resolve()));
        });
    }

    async getKv(key: string): Promise<any> {
        return this.get(key, null);
    }

    async setKv(key: string, value: any): Promise<void> {
        await this.set(key, value);
    }

    async getNavItems(): Promise<NavItem[]> {
        return this.get<NavItem[]>('nav', []);
    }

    async saveNavItem(item: Partial<NavItem> & { id?: number }): Promise<NavItem> {
        const items = (await this.getNavItems()).slice();
        let id = item.id;
        if (id == null) id = items.length ? Math.max(...items.map(i => i.id)) + 1 : 1;
        const full = { ...item, id } as NavItem;
        const idx = items.findIndex(i => i.id === id);
        if (idx >= 0) items[idx] = full; else items.push(full);
        await this.set('nav', items);
        return full;
    }

    async deleteNavItem(id: number): Promise<void> {
        const items = (await this.getNavItems()).filter(i => i.id !== id);
        await this.set('nav', items);
    }

    async reorderNavItems(ids: number[]): Promise<void> {
        const items = await this.getNavItems();
        const map = new Map(items.map(i => [i.id, i]));
        const reordered = ids.map(id => map.get(id)).filter(Boolean) as NavItem[];
        await this.set('nav', reordered);
    }

    async getEngines(): Promise<Engine[]> {
        return this.get<Engine[]>('engines', []);
    }

    async setEngines(engines: Engine[]): Promise<void> {
        await this.set('engines', engines);
    }

    async saveEngine(engine: Partial<Engine>): Promise<Engine> {
        const engines = (await this.getEngines()).slice();
        const full = { ...engine } as Engine;
        const idx = engines.findIndex(e => e.id === engine.id);
        if (idx >= 0) engines[idx] = full; else engines.push(full);
        await this.set('engines', engines);
        return full;
    }

    async updateEngine(id: string, engine: Partial<Engine>): Promise<Engine> {
        return this.saveEngine({ ...engine, id: id as any });
    }

    async deleteEngine(id: string): Promise<void> {
        const engines = (await this.getEngines()).filter(e => e.id !== id);
        await this.set('engines', engines);
    }

    async resetAll(): Promise<void> {
        this.cache = {};
        await new Promise<void>((resolve) => {
            if (!this.storage) return resolve();
            this.storage.clear(() => resolve());
        });
    }
}
