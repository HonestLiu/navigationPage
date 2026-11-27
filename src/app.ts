import { state, api, isExtension, DEFAULT_ENGINES, DEFAULT_NAV_ITEMS, DEFAULT_CATEGORY_ORDER } from './store';
import { $, $$, escHtml } from './dom';
import * as theme from './theme';
import * as search from './features/search';
import * as engines from './features/engines';
import * as nav from './features/nav';
import * as settings from './features/settings';
import * as wallpaper from './features/wallpaper';
import * as airDrop from './features/airdrop';
import { initHitokoto } from './features/hitokoto';
import { initTools, expandTool, closeOverlay } from './features/tools';
import { initNotesView } from './features/tools/notes';
import { initCommandPalette } from './features/command';
import { initHomeWidgets } from './features/home-widgets';

// 默认工具配置（首次运行播种，确保设置里工具开关列表非空、主视图工具全部可见）
const DEFAULT_TOOLS = [
  { id: 'clock', name: '时钟', icon: 'fa-solid fa-clock' },
  { id: 'pomodoro', name: '番茄钟', icon: 'fa-solid fa-stopwatch' },
  { id: 'todo', name: '待办清单', icon: 'fa-solid fa-list-check' },
  { id: 'notes', name: '快捷便签', icon: 'fa-solid fa-pen-to-square' },
  { id: 'random', name: '随机数', icon: 'fa-solid fa-dice' },
  { id: 'counter', name: '字数统计', icon: 'fa-solid fa-font' },
  { id: 'base64', name: 'Base64', icon: 'fa-solid fa-code' },
  { id: 'password', name: '密码生成', icon: 'fa-solid fa-key' },
  { id: 'clipboard', name: '剪贴板', icon: 'fa-solid fa-clipboard' },
  { id: 'timestamp', name: '时间戳转换', icon: 'fa-solid fa-clock-rotate-left' },
  { id: 'json', name: 'JSON 格式化', icon: 'fa-solid fa-brackets-curly' },
  { id: 'markdown', name: 'Markdown 预览', icon: 'fa-brands fa-markdown' },
  { id: 'regex', name: '正则测试', icon: 'fa-solid fa-asterisk' },
  { id: 'color', name: '颜色工具', icon: 'fa-solid fa-palette' },
  { id: 'diff', name: '文本对比', icon: 'fa-solid fa-code-compare' },
  { id: 'lorem', name: 'Lorem Ipsum', icon: 'fa-solid fa-paragraph' },
  { id: 'calculator', name: '计算器', icon: 'fa-solid fa-calculator' },
  { id: 'uuid', name: 'UUID 生成', icon: 'fa-solid fa-fingerprint' },
  { id: 'url', name: 'URL 编解码', icon: 'fa-solid fa-link' },
  { id: 'units', name: '长度换算', icon: 'fa-solid fa-ruler-combined' },
];

const DEFAULT_HOME_WIDGETS = [
    { id: 'clock' as const, name: '时钟与日期', icon: 'fa-solid fa-clock', enabled: true },
    { id: 'todos' as const, name: '待办摘要', icon: 'fa-solid fa-list-check', enabled: true },
    { id: 'notes' as const, name: '便签摘录', icon: 'fa-solid fa-note-sticky', enabled: true }
];

// 全局视图切换
function switchView(view: string): void {
    $$('.sidebar-btn[data-view]').forEach(btn => btn.classList.toggle('active', (btn as HTMLElement).dataset.view === view));
    $$('.view-panel').forEach(panel => panel.classList.remove('active'));
    const target = $('#view-' + view);
    if (target) target.classList.add('active');
    if (view === 'notes') initNotesView();
}

function bindGlobalEvents(): void {
    document.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;

        // 关闭引擎下拉
        const engineDropdown = $('#engineDropdown');
        if (engineDropdown && !t.closest('#engineBtn')) engineDropdown.classList.remove('active');

        // 面板外部点击关闭
        const sp = $('#settingsPanel');
        if (sp && sp.classList.contains('active') && !sp.contains(t) && !t.closest('#sidebarSettings')) sp.classList.remove('active');
        const wp = $('#wallpaperPanel');
        if (wp && wp.classList.contains('active') && !wp.contains(t) && !t.closest('#wallpaperFab')) wp.classList.remove('active');
        const ap = $('#airDropPanel');
        if (ap && ap.classList.contains('active') && !ap.contains(t) && !t.closest('#airDropFab')) ap.classList.remove('active');

        // 关闭搜索建议
        if (!t.closest('.search-section')) search.closeSuggestions();

        // 侧边栏视图切换
        const sidebarBtn = t.closest('.sidebar-btn[data-view]') as HTMLElement | null;
        if (sidebarBtn) { switchView(sidebarBtn.dataset.view!); return; }

        // 工具展开
        const expandBtn = t.closest('.tool-expand-btn') as HTMLElement | null;
        if (expandBtn) { expandTool(expandBtn.dataset.tool!); return; }

        // 关闭工具展开浮层
        if (t.id === 'toolOverlay') { closeOverlay(); return; }

        // 关闭右键菜单
        if (!t.closest('.context-menu')) nav.hideContextMenu();
    });

    // 右键菜单项
    $('#contextMenu')?.addEventListener('click', (e) => {
        const item = (e.target as HTMLElement).closest('.context-menu-item') as HTMLElement | null;
        if (item) nav.handleContextMenuAction(item.dataset.action!);
    });

    // 编辑颜色实时显示 hex
    $('#editColor')?.addEventListener('input', (e) => {
        const el = $('#editColorHex');
        if (el) el.textContent = (e.target as HTMLInputElement).value;
    });

    // 番茄钟通知授权
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();

    // 模态框点击背景关闭
    $$('.modal').forEach(modal => modal.addEventListener('click', (e) => {
        if (e.target === modal) settings.closeModal(modal.id);
    }));
}

export async function init(): Promise<void> {
    const copyrightYear = document.getElementById('copyrightYear');
    if (copyrightYear) copyrightYear.textContent = String(new Date().getFullYear());

    // 文件互传需要服务端存储，静态网页不提供失效的上传入口。
    document.getElementById('airDropFab')?.remove();
    document.getElementById('airDropPanel')?.remove();

    // 加载持久化状态
    state.currentCategory = (await api.getKv('current_category')) || '常用';
    state.currentTheme = (await api.getKv('theme')) || 'dark';
    state.accentColor = (await api.getKv('accent_color')) || '#7c8aff';
    state.currentPosition = (await api.getKv('layout_position')) || 'center';
    state.searchOpenMode = ((await api.getKv('search_open_mode')) as 'newtab' | 'current') || 'newtab';
    // 老用户没存过该键时视为开启，行为不变
    const freqEnabled = await api.getKv('frequent_sites_enabled');
    state.frequentSitesEnabled = freqEnabled === undefined ? true : !!freqEnabled;
    state.categoryOrder = (await api.getKv('category_order')) || [];
    state.dnsMap = (await api.getKv('dns_map')) || [];
    state.navItems = await api.getNavItems();
    state.engines = await api.getEngines();
    state.currentEngine = (await api.getKv('current_engine')) || 'google';
    // 插件版：合并 localStorage 兜底（同步、不会漏）和 chrome.storage（跨标签同步源）
    if (isExtension) {
        try {
            const local = JSON.parse(localStorage.getItem('frequent_visits') || '{}') || {};
            const remote = (await api.getKv('frequent_visits')) || {};
            const merged: Record<string, number> = { ...(local as any) };
            for (const k of Object.keys(remote)) merged[k] = Math.max(merged[k] || 0, (remote as any)[k] || 0);
            state.frequentVisits = merged;
        } catch (e) { state.frequentVisits = (await api.getKv('frequent_visits')) || {}; }
    } else {
        state.frequentVisits = (await api.getKv('frequent_visits')) || {};
    }
    state.recentVisits = (await api.getKv('recent_visits')) || [];

    // 确保默认导航与搜索引擎存在（按 id 补全，不覆盖用户已添加/修改的内容）
    const existingNavIds = new Set(state.navItems.map(i => i.id));
    let navChanged = false;
    for (const item of DEFAULT_NAV_ITEMS) {
        if (!existingNavIds.has(item.id)) { await api.saveNavItem(item); navChanged = true; }
    }
    if (navChanged) state.navItems = await api.getNavItems();

    const norm = (s: string) => (s || '').trim().toLowerCase();
    const existingEngineKeys = new Set<string>();
    let cleanedEngines = state.engines.filter((e: any) => {
        const idKey = norm(e.id);
        const nameKey = norm(e.name);
        const urlKey = norm(e.url);
        if ((idKey && existingEngineKeys.has(idKey)) || (nameKey && existingEngineKeys.has(nameKey)) || (urlKey && existingEngineKeys.has(urlKey))) return false;
        if (idKey) existingEngineKeys.add(idKey);
        if (nameKey) existingEngineKeys.add(nameKey);
        if (urlKey) existingEngineKeys.add(urlKey);
        return true;
    });
    let engineChanged = cleanedEngines.length !== state.engines.length;
    const ddgIcon = (DEFAULT_ENGINES.find(e => e.id === 'duckduckgo') || ({} as any)).icon;
    for (const engine of DEFAULT_ENGINES) {
        const present = cleanedEngines.some((e: any) =>
            norm(e.id) === norm(engine.id) || norm(e.name) === norm(engine.name) || norm(e.url) === norm(engine.url));
        if (!present) { cleanedEngines.push(engine); engineChanged = true; }
    }
    // 已存在的 DuckDuckGo 若仍是旧 Font Awesome 图标（非图片），统一替换为 SVG，
    // 兼容各种历史残留的 icon 值（fa-solid fa-duck 等）
    if (ddgIcon) {
        const isImg = (ic: string) => !!ic && (ic.startsWith('data:image') || /^(https?:)?\/\//i.test(ic) || /\.(svg|png|jpe?g|gif|webp)(\?|$)/i.test(ic));
        const migrated = cleanedEngines.map((e: any) =>
            (e.id === 'duckduckgo' && !isImg(e.icon)) ? { ...e, icon: ddgIcon } : e);
        if (migrated.some((e: any, i: number) => e.icon !== cleanedEngines[i].icon)) {
            cleanedEngines = migrated;
            engineChanged = true;
        }
    }
    if (engineChanged) {
        await api.setEngines(cleanedEngines);
        state.engines = cleanedEngines.slice();
    }

    if (state.categoryOrder.length === 0) {
        await api.setKv('category_order', DEFAULT_CATEGORY_ORDER);
        state.categoryOrder = DEFAULT_CATEGORY_ORDER.slice();
    }
    state.toolsConfig = (await api.getKv('tools_config')) || [];
    // 首次运行播种默认工具配置（全部启用），避免设置里工具列表为空、主视图工具被隐藏
    if (state.toolsConfig.length === 0) {
        state.toolsConfig = DEFAULT_TOOLS.map((t, i) => ({ ...t, enabled: true, sort_order: i }));
        await api.setKv('tools_config', state.toolsConfig);
    } else {
        let changed = false;
        DEFAULT_TOOLS.forEach(tool => {
            const existing = state.toolsConfig.find(item => item.id === tool.id);
            if (existing?.name === '快捷笔记' && tool.id === 'notes') { existing.name = tool.name; changed = true; }
            if (!existing) {
                state.toolsConfig.push({ ...tool, enabled: true });
                changed = true;
            }
        });
        if (changed) await api.setKv('tools_config', state.toolsConfig);
    }
    state.homeWidgetsConfig = (await api.getKv('home_widgets')) || [];
    if (!Array.isArray(state.homeWidgetsConfig) || state.homeWidgetsConfig.length === 0) {
        state.homeWidgetsConfig = DEFAULT_HOME_WIDGETS.map(widget => ({ ...widget }));
        await api.setKv('home_widgets', state.homeWidgetsConfig);
    } else {
        let changed = false;
        DEFAULT_HOME_WIDGETS.forEach(widget => {
            if (!state.homeWidgetsConfig.some(existing => existing.id === widget.id)) {
                state.homeWidgetsConfig.push({ ...widget }); changed = true;
            }
        });
        if (changed) await api.setKv('home_widgets', state.homeWidgetsConfig);
    }
    state.todos = (await api.getKv('todo_list')) || [];
    state.notes = (await api.getKv('quick_notes')) || [];
    state.clipboardItems = (await api.getKv('clipboard_items')) || [];

    // 注册各模块 KV/事件变更处理
    bindGlobalEvents();

    // 初始化各功能模块
    theme.initTheme();
    await engines.renderEngines();
    engines.initEngines();
    nav.renderCategoryTabs();
    nav.renderNavItems();
    nav.renderRecentSites();
    nav.renderFrequentSites();
    nav.applyLayoutPosition();
    nav.initNav();
    search.initSearch();
    settings.initSettings();
    settings.applyToolsVisibility();
    settings.applyHomeWidgetsVisibility();
    wallpaper.initWallpaper();
    initHitokoto();
    await initTools();
    initHomeWidgets();
    initCommandPalette();
}
