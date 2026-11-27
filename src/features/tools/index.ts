import { $ } from '../../dom';

import { initClock } from './clock';
import { initPomodoro } from './pomodoro';
import { initTodo, initExpandedTodo } from './todo';
import { initNotes } from './notes';
import { initRandom } from './random';
import { initCounter } from './counter';
import { initBase64 } from './base64';
import { initPassword } from './password';
import { initClipboard } from './clipboard';
import { initTimestamp } from './timestamp';
import { initJsonFormatter, initExpandedJson } from './json';
import { initMarkdown, initExpandedMarkdown } from './markdown';
import { initRegex, initExpandedRegex } from './regex';
import { initColorTool } from './color';
import { initDiff, initExpandedDiff } from './diff';
import { initLorem } from './lorem';
import { initExpandedNotes } from './notes';
import { initExtraTools } from './extra';

const expanders: Record<string, (container: HTMLElement) => void> = {
    markdown: initExpandedMarkdown,
    diff: initExpandedDiff,
    json: initExpandedJson,
    regex: initExpandedRegex,
    notes: initExpandedNotes,
    todo: initExpandedTodo
};

export async function initTools(): Promise<void> {
    initToolDirectory();
    initClock();
    initPomodoro();
    await initTodo();
    await initNotes();
    initRandom();
    initCounter();
    initBase64();
    initPassword();
    await initClipboard();
    initTimestamp();
    initJsonFormatter();
    initMarkdown();
    initRegex();
    initColorTool();
    initDiff();
    initLorem();
    initExtraTools();
}

function initToolDirectory(): void {
    const groups: Record<string, string> = {
        clock: 'focus', pomodoro: 'focus', todo: 'focus', notes: 'focus',
        counter: 'text', base64: 'text', markdown: 'text', diff: 'text', lorem: 'text',
        json: 'developer', regex: 'developer', timestamp: 'developer',
        random: 'utility', password: 'utility', clipboard: 'utility', color: 'utility', calculator: 'utility', uuid: 'utility', units: 'utility', url: 'text'
    };
    const cards = Array.from(document.querySelectorAll<HTMLElement>('#toolsSection .tool-card'));
    const descriptions: Record<string, string> = {
        clock: '本地时间与日期', pomodoro: '给专注留一段完整时间', todo: '把接下来要做的事记下来', notes: '随手记录灵感与备忘',
        random: '自定义范围，快速抽取', counter: '即时统计字符、单词与行数', base64: '文本编码与解码', password: '组合字符，生成随机密码',
        clipboard: '暂存常用文本片段', timestamp: '在时间戳与日期间转换', json: '格式化、压缩和检查 JSON',
        markdown: '边编辑边查看排版效果', regex: '用测试文本验证正则表达式', color: '查看并复制颜色值',
        diff: '比较两段文本的差异', lorem: '生成设计占位文本', calculator: '快速计算日常算式',
        uuid: '一键生成随机 UUID', url: '转换网址中的特殊字符', units: '在常见长度单位间换算'
    };
    cards.forEach(card => {
        const id = card.id.replace('tool-', '');
        card.dataset.toolGroup = groups[id] || 'utility';
        const header = card.querySelector('.tool-header');
        if (header && descriptions[id] && !card.querySelector('.tool-description')) {
            const description = document.createElement('p');
            description.className = 'tool-description';
            description.textContent = descriptions[id];
            header.insertAdjacentElement('afterend', description);
        }
    });
    const search = document.querySelector<HTMLInputElement>('#toolsSearch');
    const filters = Array.from(document.querySelectorAll<HTMLButtonElement>('.tools-filter'));
    const count = document.querySelector<HTMLElement>('#toolsResultCount');
    const total = document.querySelector<HTMLElement>('#toolsTotal');
    if (total) total.textContent = String(cards.length);
    let selected = 'all';
    const apply = () => {
        const query = (search?.value || '').trim().toLocaleLowerCase();
        let shown = 0;
        cards.forEach(card => {
            const title = card.querySelector('.tool-header')?.textContent?.toLocaleLowerCase() || '';
            const visible = (selected === 'all' || card.dataset.toolGroup === selected) && (!query || title.includes(query));
            card.classList.toggle('tool-filtered-out', !visible);
            if (visible) shown++;
        });
        if (count) count.textContent = query || selected !== 'all' ? `显示 ${shown} 个工具` : `${shown} 个工具`;
    };
    filters.forEach(button => button.addEventListener('click', () => {
        selected = button.dataset.toolFilter || 'all';
        filters.forEach(item => item.classList.toggle('active', item === button));
        apply();
    }));
    search?.addEventListener('input', apply);
    document.addEventListener('keydown', event => {
        if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && !['INPUT', 'TEXTAREA'].includes((event.target as HTMLElement)?.tagName || '')) {
            event.preventDefault(); search?.focus();
        }
        if (event.key === 'Escape' && document.activeElement === search) { search!.value = ''; search.blur(); apply(); }
    });
}

export function expandTool(toolId: string): void {
    const overlay = $('#toolOverlay');
    const card = $('#tool-' + toolId);
    if (!overlay || !card) return;
    const toolTitle = card.querySelector('.tool-header span')?.textContent || '';
    const expanded = document.createElement('div');
    expanded.className = 'tool-card-expanded';
    const largeTools = ['markdown', 'notes', 'json', 'regex', 'diff'];
    if (largeTools.includes(toolId)) expanded.classList.add('expanded-large');
    if (toolId === 'notes') expanded.classList.add('notes-expanded');
    const header = document.createElement('div');
    header.className = 'tool-overlay-header';
    header.innerHTML = `<span class="tool-overlay-title">${toolTitle}</span><button class="tool-overlay-close"><i class="fas fa-times"></i></button>`;
    expanded.appendChild(header);

    const clone = card.querySelector('.tool-body')!.cloneNode(true) as HTMLElement;
    clone.style.flex = '1';
    clone.style.overflow = largeTools.includes(toolId) ? 'hidden' : 'auto';
    expanded.appendChild(clone);

    overlay.innerHTML = '';
    overlay.appendChild(expanded);
    overlay.classList.add('active');

    header.querySelector('.tool-overlay-close')?.addEventListener('click', () => closeOverlay());
    expanders[toolId]?.(clone);
}

export function closeOverlay(): void {
    $('#toolOverlay')?.classList.remove('active');
}
