import type { NavItem, Engine } from './types';

// 数据后端抽象：本地预览使用浏览器存储，生产环境使用 Cloudflare D1。
export interface Backend {
    refresh?(force?: boolean): Promise<void>;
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
    private loaded: Promise<Record<string, any>> = Promise.resolve({});
    private revision = 0;
    private keyRevisions = new Map<string, number>();
    private syncTimer: ReturnType<typeof setTimeout> | null = null;
    private syncInFlight: Promise<void> | null = null;
    private refreshInFlight: Promise<void> | null = null;
    private dirty = false;
    private initialRefreshComplete = false;
    private cloudUserId: number | null = null;
    private legacyChecked = false;
    private lastRefresh = 0;
    private remoteChangeHandler: ((data: Record<string, any>) => void) | null = null;

    constructor() {
        super();
        if (typeof window !== 'undefined') {
            window.addEventListener('online', () => { void this.refresh(true); });
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') void this.refresh();
            });
        }
    }

    setRemoteChangeHandler(handler: (data: Record<string, any>) => void): void { this.remoteChangeHandler = handler; }

    setUserId(id: number): void {
        if (this.cloudUserId === id) return;
        this.cloudUserId = id;
        this.storagePrefix = `navigation:cloud:${id}:`;
        this.loaded = Promise.resolve(this.readLocalSnapshot());
        this.legacyChecked = false;
        this.dirty = false;
        this.initialRefreshComplete = false;
        this.revision = 0;
        this.keyRevisions.clear();
        this.lastRefresh = 0;
    }

    private readLocalSnapshot(): Record<string, any> {
        const data: Record<string, any> = {};
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key?.startsWith(this.storagePrefix)) continue;
            try { data[key.slice(this.storagePrefix.length)] = JSON.parse(localStorage.getItem(key) || 'null'); }
            catch { /* ignore malformed local value */ }
        }
        return data;
    }

    private async request<T>(path: string, init?: RequestInit): Promise<T> {
        const response = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
        if (!response.ok) throw new Error((await response.text()) || `Cloud sync failed (${response.status})`);
        return response.status === 204 ? undefined as T : response.json();
    }

    private async writeSnapshot(data: Record<string, any>): Promise<void> {
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key?.startsWith(this.storagePrefix)) localStorage.removeItem(key);
        }
        for (const [key, value] of Object.entries(data)) await super.setKv(key, value);
    }

    private emitRemoteSnapshot(data: Record<string, any>, previous: Record<string, any>): void {
        const complete = { ...data };
        for (const key of Object.keys(previous)) if (!(key in complete)) complete[key] = null;
        this.remoteChangeHandler?.(complete);
    }

    async refresh(force = false): Promise<void> {
        if (this.cloudUserId === null || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
        if (this.refreshInFlight) return this.refreshInFlight;
        if (!force && Date.now() - this.lastRefresh < 30_000) return;
        if (this.initialRefreshComplete && this.dirty) {
            await this.flush();
            if (this.dirty) return;
        }
        const initialAttempt = !this.initialRefreshComplete;
        this.lastRefresh = Date.now();
        const revisionAtStart = this.revision;
        this.refreshInFlight = (async () => {
            try {
                const remote = await this.request<{ data: Record<string, any>; exists: boolean }>('/data');
                const current = await this.loaded;
                if (remote.exists) {
                    // The server is authoritative on first load. If the user edited while
                    // the request was in flight, retain their local changes and queue a push.
                    const changedDuringFetch = this.revision !== revisionAtStart;
                    const next = { ...(remote.data || {}) };
                    if (changedDuringFetch) {
                        for (const [key, revision] of this.keyRevisions) {
                            if (revision > revisionAtStart && key in current) next[key] = current[key];
                        }
                    }
                    this.loaded = Promise.resolve(next);
                    await this.writeSnapshot(next);
                    if (changedDuringFetch) {
                        this.dirty = true;
                        this.syncTimer = setTimeout(() => { void this.flush(); }, 250);
                    }
                    else this.dirty = false;
                    this.initialRefreshComplete = true;
                    this.emitRemoteSnapshot(next, current);
                    return;
                }

                // First account sync: migrate legacy browser data once, then upload it.
                if (!this.legacyChecked) {
                    const legacy: Record<string, any> = {};
                    for (let i = 0; i < localStorage.length; i++) {
                        const key = localStorage.key(i);
                        if (key?.startsWith('navigation:') && !key.startsWith('navigation:cloud:')) {
                            try { legacy[key.slice('navigation:'.length)] = JSON.parse(localStorage.getItem(key) || 'null'); }
                            catch { /* ignore malformed local value */ }
                        }
                    }
                    Object.assign(current, legacy);
                    this.legacyChecked = true;
                }
                this.loaded = Promise.resolve(current);
                this.initialRefreshComplete = true;
                if (Object.keys(current).length) {
                    await this.writeSnapshot(current);
                    this.dirty = true;
                    this.dataChanged();
                    void this.flush();
                }
            } catch (error) {
                // Offline mode keeps serving the last local snapshot; online events retry.
                if (initialAttempt) {
                    this.syncTimer = setTimeout(() => { void this.refresh(true); }, 5000);
                } else if (this.dirty) {
                    console.warn('Cloud sync deferred; changes remain saved in this browser.', error);
                    this.syncTimer = setTimeout(() => { void this.flush(); }, 3000);
                }
            } finally { this.refreshInFlight = null; }
        })();
        return this.refreshInFlight;
    }

    private dataChanged(key?: string): void {
        this.revision++;
        if (key) this.keyRevisions.set(key, this.revision);
        this.dirty = true;
        if (this.syncTimer) clearTimeout(this.syncTimer);
        this.syncTimer = setTimeout(() => { void this.flush(); }, 250);
    }

    private async flush(): Promise<void> {
        if (this.syncTimer) { clearTimeout(this.syncTimer); this.syncTimer = null; }
        if (this.syncInFlight) { await this.syncInFlight; if (this.dirty) return this.flush(); return; }
        if (!this.dirty || this.cloudUserId === null || !this.initialRefreshComplete) return;
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        const revision = this.revision;
        this.syncInFlight = (async () => {
            try {
                const data = await this.loaded;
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
        if (!this.initialRefreshComplete) await this.refresh(true);
        await this.flush();
        if (this.dirty) throw new Error('云端同步暂未完成，本地数据已保留并会自动重试');
    }

    private async changed(data: Record<string, any>, key: string): Promise<void> {
        this.loaded = Promise.resolve(data);
        await this.writeSnapshot(data);
        this.dataChanged(key);
    }

    async getKv(key: string): Promise<any> { return (await this.loaded)[key] ?? null; }
    async setKv(key: string, value: any): Promise<void> {
        const data = { ...(await this.loaded), [key]: value };
        this.loaded = Promise.resolve(data);
        await super.setKv(key, value);
        this.dataChanged(key);
    }
    async getNavItems(): Promise<NavItem[]> { return (await this.loaded).nav || []; }
    async saveNavItem(item: Partial<NavItem> & { id?: number }): Promise<NavItem> {
        const data = await this.loaded; const items: NavItem[] = data.nav || [];
        const id = item.id ?? (items.length ? Math.max(...items.map(i => i.id)) + 1 : 1);
        const saved = { ...item, id } as NavItem; const index = items.findIndex(i => i.id === id);
        if (index < 0) items.push(saved); else items[index] = saved;
        data.nav = items; await this.changed(data, 'nav'); return saved;
    }
    async deleteNavItem(id: number): Promise<void> { const d = await this.loaded; d.nav = (d.nav || []).filter((i: NavItem) => i.id !== id); await this.changed(d, 'nav'); }
    async reorderNavItems(ids: number[]): Promise<void> { const d = await this.loaded; const byId = new Map((d.nav || []).map((i: NavItem) => [i.id, i])); d.nav = ids.map(id => byId.get(id)).filter(Boolean); await this.changed(d, 'nav'); }
    async getEngines(): Promise<Engine[]> { return (await this.loaded).engines || []; }
    async setEngines(engines: Engine[]): Promise<void> { const d = await this.loaded; d.engines = engines; await this.changed(d, 'engines'); }
    async saveEngine(engine: Partial<Engine>): Promise<Engine> {
        const d = await this.loaded; const list: Engine[] = d.engines || []; const saved = engine as Engine;
        const index = list.findIndex(e => e.id === engine.id); if (index < 0) list.push(saved); else list[index] = saved;
        d.engines = list; await this.changed(d, 'engines'); return saved;
    }
    async updateEngine(id: string, engine: Partial<Engine>): Promise<Engine> { return this.saveEngine({ ...engine, id }); }
    async deleteEngine(id: string): Promise<void> { const d = await this.loaded; d.engines = (d.engines || []).filter((e: Engine) => e.id !== id); await this.changed(d, 'engines'); }
    async resetAll(): Promise<void> {
        await this.request('/data', { method: 'DELETE' });
        this.loaded = Promise.resolve({}); this.dirty = false;
        await super.resetAll();
    }
}
