import { state, api } from '../store';
import { openNavItem, renderCategoryTabs, renderNavItems } from './nav';

type Command = {
    title: string;
    detail: string;
    icon: string;
    keywords?: string;
    section: string;
    run: () => void;
};

let activeIndex = 0;
let visibleCommands: Command[] = [];

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);

export function initCommandPalette(): void {
    const palette = $('#commandPalette');
    const input = $<HTMLInputElement>('#commandSearch');
    const results = $('#commandResults');
    if (!palette || !input || !results) return;

    const close = () => {
        palette.classList.remove('active');
        palette.setAttribute('aria-hidden', 'true');
        input.value = '';
        visibleCommands = [];
    };
    const switchView = (view: string) => document.querySelector<HTMLButtonElement>(`.sidebar-btn[data-view="${view}"]`)?.click();
    const baseCommands: Command[] = [
        { title: '打开导航首页', detail: '切换到站点导航', icon: 'fa-solid fa-house', keywords: '主页 home', section: '快捷操作', run: () => switchView('nav') },
        { title: '打开工具箱', detail: '浏览并启动小工具', icon: 'fa-solid fa-toolbox', keywords: '小工具 tools', section: '快捷操作', run: () => switchView('tools') },
        { title: '打开便签', detail: '查看和编辑便签', icon: 'fa-solid fa-file-lines', keywords: '笔记 notes', section: '快捷操作', run: () => switchView('notes') },
        { title: '打开数据设置', detail: '管理分类、布局、备份与账号', icon: 'fa-solid fa-gear', keywords: '设置 settings backup', section: '快捷操作', run: () => {
            $('#settingsPanel')?.classList.add('active');
            document.querySelector<HTMLButtonElement>('.settings-nav-item[data-tab="data"]')?.click();
        } }
    ];

    const buildCommands = (query: string): Command[] => {
        const q = query.trim().toLocaleLowerCase();
        const commands = [...baseCommands];
        const categories = [...new Set(state.navItems.map(item => item.category || '常用'))];
        categories.forEach(category => commands.push({
            title: `切换到「${category}」`, detail: '导航分类', icon: 'fa-solid fa-folder', keywords: '分类 category', section: '分类',
            run: () => { state.currentCategory = category; void api.setKv('current_category', category); switchView('nav'); renderCategoryTabs(); renderNavItems(); }
        }));
        const sites = [...state.navItems].sort((a, b) => (state.frequentVisits[String(b.id)] || 0) - (state.frequentVisits[String(a.id)] || 0));
        sites.forEach(site => commands.push({
            title: site.name, detail: `${site.category || '常用'} · ${(site.tags || []).map(tag => `#${tag}`).join(' ')} · ${site.url}`, icon: 'fa-solid fa-globe', keywords: `${site.url} ${(site.tags || []).join(' ')} ${site.note || ''}`, section: '站点',
            run: () => { state.currentCategory = site.category || '常用'; void api.setKv('current_category', state.currentCategory); renderCategoryTabs(); renderNavItems(); openNavItem(site.id); }
        }));
        (state.toolsConfig || []).filter(tool => tool.enabled).forEach(tool => {
            if (!document.getElementById(`tool-${tool.id}`)) return;
            commands.push({
                title: tool.name, detail: '工具箱', icon: tool.icon, keywords: '工具 小工具', section: '工具',
                run: () => {
                    const toolsSearch = $<HTMLInputElement>('#toolsSearch');
                    if (toolsSearch?.value) { toolsSearch.value = ''; toolsSearch.dispatchEvent(new Event('input')); }
                    document.querySelector<HTMLButtonElement>('.tools-filter[data-tool-filter="all"]')?.click();
                    switchView('tools');
                    window.setTimeout(() => {
                        const card = document.getElementById(`tool-${tool.id}`);
                        if (!card) return;
                        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        card.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=range]), textarea, [contenteditable=true]')?.focus({ preventScroll: true });
                    }, 60);
                }
            });
        });
        return commands.filter(command => !q || `${command.title} ${command.detail} ${command.keywords || ''}`.toLocaleLowerCase().includes(q)).slice(0, 60);
    };

    const render = () => {
        visibleCommands = buildCommands(input.value);
        activeIndex = Math.min(activeIndex, Math.max(0, visibleCommands.length - 1));
        results.replaceChildren();
        if (!visibleCommands.length) {
            const empty = document.createElement('div'); empty.className = 'command-empty'; empty.textContent = '没有找到匹配的站点或工具'; results.appendChild(empty); return;
        }
        let lastSection = '';
        visibleCommands.slice(0, 60).forEach((command, index) => {
            if (command.section !== lastSection) {
                const heading = document.createElement('div'); heading.className = 'command-section-label'; heading.textContent = command.section; results.appendChild(heading); lastSection = command.section;
            }
            const row = document.createElement('button'); row.type = 'button'; row.className = `command-result${index === activeIndex ? ' active' : ''}`;
            row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(index === activeIndex));
            const icon = document.createElement('i'); icon.className = command.icon; icon.setAttribute('aria-hidden', 'true');
            const text = document.createElement('span'); text.className = 'command-result-copy';
            const title = document.createElement('strong'); title.textContent = command.title;
            const detail = document.createElement('small'); detail.textContent = command.detail;
            text.append(title, detail);
            const enter = document.createElement('kbd'); enter.textContent = '↵';
            row.append(icon, text, enter);
            row.addEventListener('mousemove', () => { activeIndex = index; updateActive(); });
            row.addEventListener('click', () => execute(index));
            results.appendChild(row);
        });
    };
    const updateActive = () => {
        results.querySelectorAll<HTMLElement>('.command-result').forEach((row, index) => {
            row.classList.toggle('active', index === activeIndex);
            row.setAttribute('aria-selected', String(index === activeIndex));
        });
        results.querySelector<HTMLElement>('.command-result.active')?.scrollIntoView({ block: 'nearest' });
    };
    const execute = (index: number) => {
        const command = visibleCommands[index];
        if (!command) return;
        close(); command.run();
    };
    const open = () => {
        palette.classList.add('active'); palette.setAttribute('aria-hidden', 'false'); activeIndex = 0; render();
        window.setTimeout(() => input.focus(), 0);
    };

    input.addEventListener('input', () => { activeIndex = 0; render(); });
    palette.addEventListener('click', event => { if (event.target === palette) close(); });
    document.addEventListener('keydown', event => {
        const shortcut = (event.metaKey || event.ctrlKey) && (event.key.toLowerCase() === 'k' || (event.shiftKey && event.key.toLowerCase() === 'p'));
        if (shortcut) { event.preventDefault(); if (palette.classList.contains('active')) close(); else open(); return; }
        if (!palette.classList.contains('active')) return;
        if (event.key === 'Escape') { event.preventDefault(); close(); }
        else if (event.key === 'ArrowDown') { event.preventDefault(); activeIndex = Math.min(activeIndex + 1, visibleCommands.length - 1); updateActive(); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); activeIndex = Math.max(0, activeIndex - 1); updateActive(); }
        else if (event.key === 'Enter') { event.preventDefault(); execute(activeIndex); }
    });
}
