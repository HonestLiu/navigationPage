import { state, api, registerRemoteHandler } from '../store';
import { escHtml } from '../dom';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
let clockTimer: number | null = null;

function clockMarkup(): string {
    const now = new Date();
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    const date = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${weekdays[now.getDay()]}`;
    return `<article class="home-widget home-widget-clock"><div class="home-widget-icon"><i class="fas fa-clock"></i></div><div class="home-widget-content"><span class="home-widget-label">现在时间</span><strong class="home-widget-time" id="homeWidgetTime">${now.toLocaleTimeString('zh-CN', { hour12: false })}</strong><small class="home-widget-subtitle" id="homeWidgetDate">${date}</small></div></article>`;
}

function todosMarkup(): string {
    const pending = state.todos.filter(todo => !todo.done);
    const items = pending.slice(0, 2).map(todo => `<span class="home-widget-todo-item"><i class="far fa-circle"></i>${escHtml(todo.text)}</span>`).join('');
    const remainder = pending.length > 2 ? `<small class="home-widget-more">还有 ${pending.length - 2} 项</small>` : '';
    return `<button type="button" class="home-widget home-widget-todos" data-home-action="todos"><span class="home-widget-icon"><i class="fas fa-list-check"></i></span><span class="home-widget-content"><span class="home-widget-label">待办事项</span><strong class="home-widget-count">${pending.length ? `${pending.length} 项待完成` : '今天很轻松'}</strong><span class="home-widget-todo-list">${items || '<span class="home-widget-empty">暂无待办，点击添加</span>'}${remainder}</span></span><i class="fas fa-arrow-up-right-from-square home-widget-open"></i></button>`;
}

function notesMarkup(): string {
    const note = [...state.notes].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const plain = note?.content ? new DOMParser().parseFromString(note.content, 'text/html').body.textContent?.replace(/\s+/g, ' ').trim() : '';
    return `<button type="button" class="home-widget home-widget-notes" data-home-action="notes"><span class="home-widget-icon"><i class="fas fa-note-sticky"></i></span><span class="home-widget-content"><span class="home-widget-label">最近便签</span><strong class="home-widget-count">${escHtml(note?.title || (note ? '无标题' : '随手记点什么'))}</strong><span class="home-widget-note-preview">${escHtml(plain || (note ? '这张便签还没有内容' : '点击开始记录'))}</span></span><i class="fas fa-arrow-up-right-from-square home-widget-open"></i></button>`;
}

export function renderHomeWidgets(): void {
    const container = $('#homeWidgets');
    if (!container) return;
    const config = (state.homeWidgetsConfig || []).filter(widget => widget.enabled);
    if (!config.length) { container.replaceChildren(); container.classList.remove('active'); return; }
    const renderers: Record<string, () => string> = { clock: clockMarkup, todos: todosMarkup, notes: notesMarkup };
    container.innerHTML = config.map(widget => renderers[widget.id]?.() || '').join('');
    container.classList.toggle('active', !!container.childElementCount);
    container.querySelectorAll<HTMLElement>('[data-home-action]').forEach(button => button.addEventListener('click', () => {
        const action = button.dataset.homeAction;
        if (action === 'todos') {
            document.querySelector<HTMLButtonElement>('.sidebar-btn[data-view="tools"]')?.click();
            window.setTimeout(() => {
                const card = $('#tool-todo'); card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                $('#todoInput')?.focus({ preventScroll: true });
            }, 60);
        } else if (action === 'notes') {
            document.querySelector<HTMLButtonElement>('.sidebar-btn[data-view="notes"]')?.click();
            window.setTimeout(() => document.querySelector<HTMLElement>('#viewNotesList .note-item')?.click(), 40);
        }
    }));
    updateClock();
}

function updateClock(): void {
    const time = $('#homeWidgetTime');
    if (time) time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const dateEl = $('#homeWidgetDate');
    if (dateEl) {
        const now = new Date(); const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
        dateEl.textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${weekdays[now.getDay()]}`;
    }
}

export function initHomeWidgets(): void {
    renderHomeWidgets();
    if (clockTimer === null) clockTimer = window.setInterval(updateClock, 1000);
    registerRemoteHandler((type, key, data) => {
        if (type !== 'kv') return;
        if (key === 'home_widgets') state.homeWidgetsConfig = Array.isArray(data) ? data : [];
        else if (key === 'todo_list') state.todos = Array.isArray(data) ? data : [];
        else if (key === 'quick_notes') state.notes = Array.isArray(data) ? data : [];
        else return;
        renderHomeWidgets();
    });
}
