import { state, api } from '../../store';
import { $, escHtml } from '../../dom';
import type { Note } from '../../types';
import { renderHomeWidgets } from '../home-widgets';

// ===== 工具：便签（快捷便签 + 便签视图 + 展开视图互通）=====

function saveNotes(): void {
    api.setKv('quick_notes', state.notes);
    renderHomeWidgets();
}

const richTags = new Set(['P', 'BR', 'DIV', 'H1', 'H2', 'H3', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'A']);
function sanitizeRichHtml(html: string): string {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const clean = (node: Node): string => {
        if (node.nodeType === Node.TEXT_NODE) return escHtml(node.textContent || '');
        if (!(node instanceof HTMLElement)) return '';
        const children = Array.from(node.childNodes).map(clean).join('');
        if (!richTags.has(node.tagName)) return children;
        if (node.tagName === 'BR') return '<br>';
        if (node.tagName === 'A') {
            const href = node.getAttribute('href') || '';
            if (/^(https?:|mailto:)/i.test(href)) return `<a href="${escHtml(href)}" target="_blank" rel="noopener noreferrer">${children}</a>`;
            return children;
        }
        return `<${node.tagName.toLowerCase()}>${children}</${node.tagName.toLowerCase()}>`;
    };
    return Array.from(doc.body.childNodes).map(clean).join('');
}
function editorHtml(content: string): string {
    if (!content) return '';
    if (!/<[a-z][\s\S]*>/i.test(content)) return escHtml(content).replace(/\n/g, '<br>');
    return sanitizeRichHtml(content);
}
function notePlainText(content: string): string {
    const doc = new DOMParser().parseFromString(editorHtml(content).replace(/<\/(p|div|li|h[1-6]|blockquote|pre)>/gi, ' '), 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}
function richToolbarMarkup(): string {
    return `<div class="rich-note-toolbar" role="toolbar" aria-label="文本格式">
        <button type="button" data-command="bold" title="加粗"><b>B</b></button>
        <button type="button" data-command="italic" title="斜体"><i>I</i></button>
        <button type="button" data-command="underline" title="下划线"><u>U</u></button>
        <span class="rich-note-tool-separator"></span>
        <button type="button" data-command="formatBlock" data-value="h2" title="标题">H</button>
        <button type="button" data-command="insertUnorderedList" title="项目列表"><i class="fas fa-list-ul"></i></button>
        <button type="button" data-command="insertOrderedList" title="编号列表"><i class="fas fa-list-ol"></i></button>
        <button type="button" data-command="formatBlock" data-value="blockquote" title="引用"><i class="fas fa-quote-left"></i></button>
        <button type="button" data-command="removeFormat" title="清除格式"><i class="fas fa-eraser"></i></button>
    </div>`;
}
function richEditorMarkup(id: string, content: string, placeholder = '开始书写…'): string {
    return `${richToolbarMarkup()}<div class="notes-content-input rich-note-editor" id="${id}" contenteditable="true" data-placeholder="${escHtml(placeholder)}">${editorHtml(content)}</div>`;
}
function bindRichEditor(editor: HTMLElement, toolbar: HTMLElement, onInput: () => void): void {
    toolbar.querySelectorAll<HTMLButtonElement>('[data-command]').forEach(button => {
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', () => {
            editor.focus();
            document.execCommand(button.dataset.command!, false, button.dataset.value || undefined);
            editor.dispatchEvent(new Event('input', { bubbles: true }));
        });
    });
    editor.addEventListener('input', onInput);
}

// ===== 快捷便签（工具视图）=====

export async function initNotes(): Promise<void> {
    state.notes = await api.getKv('quick_notes') || [];
    // 兼容旧的单个 quick_note
    const legacy = await api.getKv('quick_note');
    if (state.notes.length === 0 && legacy) {
        state.notes = [{ id: 1, title: '我的便签', content: legacy, pinned: false, createdAt: Date.now(), updatedAt: Date.now() }];
        await api.setKv('quick_notes', state.notes);
        await api.setKv('quick_note', null);
    }
    $('#toolNoteNewBtn')?.addEventListener('click', () => createToolNote());
    renderPinnedNotes();
    renderToolNotesList();
}

function renderToolNotesList(): void {
    const list = $('#toolNotesList');
    const pinnedArea = $('#toolNotesPinned');
    if (!list || !pinnedArea) return;
    const pinned = state.notes.filter(n => n.pinned);
    const unpinned = state.notes.filter(n => !n.pinned);

    if (pinned.length > 0) {
        list.style.display = 'none';
        pinnedArea.style.display = '';
        pinnedArea.innerHTML = pinned.map(n => {
            return `<div class="tool-pinned-card" data-id="${n.id}">
                <div class="tool-pinned-card-pin"><i class="fas fa-thumbtack"></i></div>
                ${n.title ? `<div class="tool-pinned-card-title">${escHtml(n.title)}</div>` : ''}
                <div class="tool-pinned-card-content">${editorHtml(n.content || '') || '<span class="tool-pinned-card-empty">空便签</span>'}</div>
            </div>`;
        }).join('');
        pinnedArea.querySelectorAll('.tool-pinned-card').forEach(card => {
            card.addEventListener('click', () => openToolNote((card as HTMLElement).dataset.id!));
        });
        return;
    }

    pinnedArea.style.display = 'none';
    list.style.display = '';

    const sorted = [...pinned, ...unpinned];
    if (sorted.length === 0) {
        list.innerHTML = '<div class="notes-empty">暂无便签<br><small>点击新建</small></div>';
        return;
    }

    list.innerHTML = sorted.map(n => {
        const preview = escHtml(notePlainText(n.content || '').slice(0, 80));
        const time = new Date(n.updatedAt).toLocaleDateString('zh-CN');
        return `<div class="note-item" data-id="${n.id}">
            <div class="note-item-info">
                <div class="note-item-title">${escHtml(n.title) || '无标题'}</div>
                <div class="note-item-preview">${preview || '空便签'}</div>
            </div>
            <span class="note-item-time">${time}</span>
        </div>`;
    }).join('');

    list.querySelectorAll('.note-item').forEach(item => {
        item.addEventListener('click', () => openToolNote((item as HTMLElement).dataset.id!));
    });
}

function createToolNote(): void {
    const note: Note = { id: Date.now(), title: '', content: '', pinned: false, createdAt: Date.now(), updatedAt: Date.now() };
    state.notes.unshift(note);
    saveNotes();
    openToolNote(note.id);
    renderNotesViewList();
}

function openToolNote(id: string | number): void {
    const note = state.notes.find(n => n.id == Number(id));
    if (!note) return;
    state.currentNoteId = note.id;

    const list = $('#toolNotesList');
    const editor = $('#toolNoteEditor');
    if (!editor) return;
    if (list) list.style.display = 'none';
    editor.style.display = '';

    let titleInput = $<HTMLInputElement>('#toolNoteTitle');
    let areaInput = $('#toolNoteArea');
    const pinBtn = $('#toolNotePinBtn');
    const deleteBtn = $('#toolNoteDeleteBtn');
    const backBtn = $('#toolNoteBackBtn');
    if (!titleInput || !areaInput || !pinBtn || !deleteBtn || !backBtn) return;

    const freshTitle = titleInput.cloneNode(true) as HTMLInputElement;
    titleInput.replaceWith(freshTitle); titleInput = freshTitle;
    const freshArea = areaInput.cloneNode(false) as HTMLElement;
    areaInput.replaceWith(freshArea); areaInput = freshArea;
    if (!editor.querySelector('.rich-note-toolbar')) areaInput.insertAdjacentHTML('beforebegin', richToolbarMarkup());
    const oldToolbar = editor.querySelector<HTMLElement>('.rich-note-toolbar');
    const richToolbar = oldToolbar?.cloneNode(true) as HTMLElement | undefined;
    if (oldToolbar && richToolbar) oldToolbar.replaceWith(richToolbar);

    titleInput.value = note.title || '';
    areaInput.innerHTML = editorHtml(note.content || '');
    pinBtn.classList.toggle('pinned', note.pinned);

    // 通过克隆移除旧监听器
    const newPinBtn = pinBtn.cloneNode(true) as HTMLElement;
    pinBtn.parentNode!.replaceChild(newPinBtn, pinBtn);
    const newDeleteBtn = (deleteBtn.cloneNode(true) as HTMLElement);
    deleteBtn.parentNode!.replaceChild(newDeleteBtn, deleteBtn);
    const newBackBtn = (backBtn.cloneNode(true) as HTMLElement);
    backBtn.parentNode!.replaceChild(newBackBtn, backBtn);

    newBackBtn.addEventListener('click', () => {
        const l = $('#toolNotesList');
        const ed = $('#toolNoteEditor');
        if (l) l.style.display = '';
        if (ed) ed.style.display = 'none';
        renderToolNotesList();
    });

    titleInput.addEventListener('input', () => {
        note.title = titleInput.value;
        note.updatedAt = Date.now();
        saveNotes();
        renderNotesViewList();
    });
    if (richToolbar) bindRichEditor(areaInput, richToolbar, () => {
        note.content = sanitizeRichHtml(areaInput.innerHTML);
        note.updatedAt = Date.now();
        saveNotes();
    });
    newPinBtn.addEventListener('click', () => {
        note.pinned = !note.pinned;
        note.updatedAt = Date.now();
        newPinBtn.classList.toggle('pinned', note.pinned);
        saveNotes();
        renderToolNotesList();
        renderNotesViewList();
        renderPinnedNotes();
    });
    newDeleteBtn.addEventListener('click', () => {
        if (!confirm('删除此便签？')) return;
        state.notes = state.notes.filter(n => n.id !== note.id);
        state.currentNoteId = null;
        saveNotes();
        const l = $('#toolNotesList');
        const ed = $('#toolNoteEditor');
        if (l) l.style.display = '';
        if (ed) ed.style.display = 'none';
        renderToolNotesList();
        renderNotesViewList();
        renderPinnedNotes();
    });

    renderToolNotesList();
}

// ===== 钉住便签（导航区卡片）=====

function renderPinnedNotes(): void {
    const pinned = state.notes.filter(n => n.pinned);
    let container = $('#pinnedNotes');
    const navGrid = $('#navGrid');
    if (!container && navGrid && navGrid.parentNode) {
        container = document.createElement('div');
        container.id = 'pinnedNotes';
        container.className = 'pinned-notes-section';
        navGrid.parentNode.insertBefore(container, navGrid);
    }
    if (!container) return;
    if (pinned.length === 0) { container.style.display = 'none'; return; }
    container.style.display = '';
    container.innerHTML = pinned.map(n => {
        return `<div class="pinned-note-card" data-id="${n.id}">
            ${n.title ? `<div class="pinned-note-title">${escHtml(n.title)}</div>` : ''}
            <div class="pinned-note-content">${editorHtml(n.content || '') || '<span style="opacity:0.3">空便签</span>'}</div>
        </div>`;
    }).join('');
    container.querySelectorAll('.pinned-note-card').forEach(card => {
        card.addEventListener('click', () => {
            const id = (card as HTMLElement).dataset.id!;
            const viewBtn = document.querySelector('.sidebar-btn[data-view="notes"]') as HTMLElement | null;
            viewBtn?.click();
            setTimeout(() => openViewNote(id), 100);
        });
    });
}

// ===== 便签视图（完整编辑器）=====

let notesViewInited = false;

export function initNotesView(): void {
    if (notesViewInited) { renderNotesViewList(); return; }
    notesViewInited = true;
    $('#viewNoteNewBtn')?.addEventListener('click', () => createViewNote());
    renderNotesViewList();
}

function createViewNote(): void {
    const note: Note = { id: Date.now(), title: '', content: '', pinned: false, createdAt: Date.now(), updatedAt: Date.now() };
    state.notes.unshift(note);
    saveNotes();
    renderNotesViewList();
    renderToolNotesList();
    openViewNote(note.id);
}

function renderNotesViewList(): void {
    const list = $('#viewNotesList');
    if (!list) return;
    const pinned = state.notes.filter(n => n.pinned);
    const unpinned = state.notes.filter(n => !n.pinned);
    const sorted = [...pinned, ...unpinned];

    if (sorted.length === 0) {
        list.innerHTML = '<div class="notes-empty">暂无便签<br><small>点击 + 新建</small></div>';
        return;
    }

    list.innerHTML = sorted.map(n => {
        const preview = escHtml(notePlainText(n.content || '').slice(0, 80));
        const time = new Date(n.updatedAt).toLocaleDateString('zh-CN');
        return `<div class="note-item ${state.currentNoteId === n.id ? 'active' : ''}" data-id="${n.id}">
            <div class="note-item-info">
                <div class="note-item-title">${escHtml(n.title) || '无标题'}</div>
                <div class="note-item-preview">${n.pinned ? '<i class="fas fa-thumbtack" style="color:var(--accent);font-size:9px;margin-right:4px;"></i>' : ''}${preview || '空便签'}</div>
            </div>
            <span class="note-item-time">${time}</span>
        </div>`;
    }).join('');

    list.querySelectorAll('.note-item').forEach(item => {
        item.addEventListener('click', () => openViewNote((item as HTMLElement).dataset.id!));
    });
}

function openViewNote(id: string | number): void {
    const note = state.notes.find(n => n.id == Number(id));
    if (!note) return;
    state.currentNoteId = note.id;
    const editorArea = $('#viewNoteEditor');
    if (!editorArea) return;
    editorArea.innerHTML = `<div class="notes-editor-inner">
        <div class="notes-editor-toolbar">
            <input type="text" class="notes-title-input" id="viewNoteTitle" value="${escHtml(note.title)}" placeholder="标题" autocomplete="off">
            <div class="notes-toolbar-actions">
                <button class="note-pin-btn ${note.pinned ? 'pinned' : ''}" id="viewNotePinBtn" title="固定"><i class="fas fa-thumbtack"></i></button>
                <button class="note-delete-btn" id="viewNoteDeleteBtn" title="删除"><i class="fas fa-trash"></i></button>
            </div>
        </div>
        ${richEditorMarkup('viewNoteArea', note.content || '')}
    </div>`;

    const titleInput = $<HTMLInputElement>('#viewNoteTitle');
    const areaInput = $('#viewNoteArea');
    const toolbar = editorArea.querySelector<HTMLElement>('.rich-note-toolbar');
    const pinBtn = $('#viewNotePinBtn');
    const deleteBtn = $('#viewNoteDeleteBtn');
    if (!titleInput || !areaInput || !pinBtn || !deleteBtn) return;

    titleInput.addEventListener('input', () => {
        note.title = titleInput.value;
        note.updatedAt = Date.now();
        saveNotes();
        renderNotesViewList();
        renderToolNotesList();
    });
    if (toolbar) bindRichEditor(areaInput, toolbar, () => {
        note.content = sanitizeRichHtml(areaInput.innerHTML);
        note.updatedAt = Date.now();
        saveNotes();
    });
    pinBtn.addEventListener('click', () => {
        note.pinned = !note.pinned;
        note.updatedAt = Date.now();
        pinBtn.classList.toggle('pinned', note.pinned);
        saveNotes();
        renderNotesViewList();
        renderToolNotesList();
        renderPinnedNotes();
    });
    deleteBtn.addEventListener('click', () => {
        if (!confirm('删除此便签？')) return;
        state.notes = state.notes.filter(n => n.id !== note.id);
        state.currentNoteId = null;
        saveNotes();
        editorArea.innerHTML = '<div class="notes-editor-empty"><i class="fas fa-pen-to-square"></i><span>选择或新建便签</span></div>';
        renderNotesViewList();
        renderToolNotesList();
        renderPinnedNotes();
    });

    document.querySelectorAll('#viewNotesList .note-item').forEach(i => i.classList.toggle('active', (i as HTMLElement).dataset.id == id));
}

// ===== 展开视图里的便签 =====

export function initExpandedNotes(container: HTMLElement): void {
    container.innerHTML = `<div class="notes-expanded">
        <div class="notes-sidebar">
            <div class="notes-sidebar-header">
        <span>便签</span>
                <button class="notes-new-btn" id="overlayNoteNew"><i class="fas fa-plus"></i></button>
            </div>
            <div class="notes-sidebar-list" id="overlayNotesList"></div>
        </div>
        <div class="notes-editor-area" id="overlayNoteEditor">
        <div class="notes-editor-empty"><i class="fas fa-pen-to-square"></i><span>选择或新建便签</span></div>
        </div>
    </div>`;

    const list = container.querySelector('#overlayNotesList') as HTMLElement;
    const editorArea = container.querySelector('#overlayNoteEditor') as HTMLElement;

    container.querySelector('#overlayNoteNew')?.addEventListener('click', () => {
        const note: Note = { id: Date.now(), title: '', content: '', pinned: false, createdAt: Date.now(), updatedAt: Date.now() };
        state.notes.unshift(note);
        saveNotes();
        openOverlayNote(note.id, list, editorArea);
        renderOverlayNotesList(list);
        renderToolNotesList();
        renderNotesViewList();
    });

    renderOverlayNotesList(list);

    if (state.currentNoteId) openOverlayNote(state.currentNoteId, list, editorArea);
}

function renderOverlayNotesList(listEl: HTMLElement): void {
    const sorted = [...state.notes.filter(n => n.pinned), ...state.notes.filter(n => !n.pinned)];
    if (sorted.length === 0) {
        listEl.innerHTML = '<div class="notes-empty">暂无便签<br><small>点击 + 新建</small></div>';
        return;
    }
    listEl.innerHTML = sorted.map(n => {
        const preview = escHtml(notePlainText(n.content || '').slice(0, 80));
        const time = new Date(n.updatedAt).toLocaleDateString('zh-CN');
        return `<div class="note-item ${state.currentNoteId === n.id ? 'active' : ''}" data-id="${n.id}">
            <div class="note-item-info">
                <div class="note-item-title">${escHtml(n.title) || '无标题'}</div>
                <div class="note-item-preview">${n.pinned ? '<i class="fas fa-thumbtack" style="color:var(--accent);font-size:9px;margin-right:4px;"></i>' : ''}${preview || '空便签'}</div>
            </div>
            <span class="note-item-time">${time}</span>
        </div>`;
    }).join('');
    listEl.querySelectorAll('.note-item').forEach(item => item.addEventListener('click', () => {
        const expanded = (item.closest('.notes-expanded') as HTMLElement)?.querySelector('.notes-editor-area') as HTMLElement;
        openOverlayNote((item as HTMLElement).dataset.id!, listEl, expanded);
        listEl.querySelectorAll('.note-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
    }));
}

function openOverlayNote(id: string | number, _list: HTMLElement, editorArea: HTMLElement): void {
    const note = state.notes.find(n => n.id == Number(id));
    if (!note) return;
    state.currentNoteId = note.id;
    editorArea.innerHTML = `<div class="notes-editor-inner">
        <div class="notes-editor-toolbar">
            <input type="text" class="notes-title-input" id="overlayNoteTitle" value="${escHtml(note.title)}" placeholder="标题" autocomplete="off">
            <div class="notes-toolbar-actions">
                <button class="note-pin-btn ${note.pinned ? 'pinned' : ''}" id="overlayNotePin" title="固定"><i class="fas fa-thumbtack"></i></button>
                <button class="note-delete-btn" id="overlayNoteDelete" title="删除"><i class="fas fa-trash"></i></button>
            </div>
        </div>
        ${richEditorMarkup('overlayNoteArea', note.content || '')}
    </div>`;
    const titleInput = $<HTMLInputElement>('#overlayNoteTitle');
    const areaInput = $('#overlayNoteArea');
    const toolbar = editorArea.querySelector<HTMLElement>('.rich-note-toolbar');
    const pinBtn = $('#overlayNotePin');
    const deleteBtn = $('#overlayNoteDelete');
    titleInput?.addEventListener('input', () => { note.title = titleInput.value; note.updatedAt = Date.now(); saveNotes(); renderToolNotesList(); });
    if (areaInput && toolbar) bindRichEditor(areaInput, toolbar, () => { note.content = sanitizeRichHtml(areaInput.innerHTML); note.updatedAt = Date.now(); saveNotes(); });
    pinBtn?.addEventListener('click', () => {
        note.pinned = !note.pinned;
        note.updatedAt = Date.now();
        pinBtn.classList.toggle('pinned', note.pinned);
        saveNotes();
        renderToolNotesList();
        renderNotesViewList();
        renderOverlayNotesList(_list);
        renderPinnedNotes();
    });
    deleteBtn?.addEventListener('click', () => {
        if (!confirm('删除此便签？')) return;
        state.notes = state.notes.filter(n => n.id !== note.id);
        state.currentNoteId = null;
        saveNotes();
        editorArea.innerHTML = '<div class="notes-editor-empty"><i class="fas fa-pen-to-square"></i><span>选择或新建便签</span></div>';
        renderToolNotesList();
        renderNotesViewList();
        renderOverlayNotesList(_list);
        renderPinnedNotes();
    });
}
