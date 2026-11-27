import { api, registerRemoteHandler } from '../store';
import { $, $$, escHtml } from '../dom';

// ===== 壁纸模块 =====

// 统一应用壁纸背景：设为 fixed，使页面滚动时背景不动、内容动
function applyWallpaperStyle(url?: string): void {
    if (url) {
        document.body.style.backgroundImage = `url(${url})`;
        document.body.style.backgroundSize = 'cover';
        document.body.style.backgroundPosition = 'center';
        document.body.style.backgroundRepeat = 'no-repeat';
        document.body.style.backgroundAttachment = 'fixed';
        document.body.classList.add('wallpaper-active');
    } else {
        document.body.style.backgroundImage = '';
        document.body.style.backgroundSize = '';
        document.body.style.backgroundPosition = '';
        document.body.style.backgroundRepeat = '';
        document.body.style.backgroundAttachment = '';
        document.body.classList.remove('wallpaper-active', 'wallpaper-light');
    }
}

function detectWallpaperBrightness(url: string): void {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = 32;
        canvas.width = size; canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        let total = 0;
        for (let i = 0; i < data.length; i += 4) {
            total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
        const avg = total / (size * size);
        document.body.classList.toggle('wallpaper-light', avg > 140);
    };
    img.onerror = () => { document.body.classList.remove('wallpaper-light'); };
    img.src = url;
}

async function loadWallpaper(): Promise<void> {
    const wp = await api.getKv('wallpaper');
    if (wp && wp.url) {
        applyWallpaperStyle(wp.url);
        detectWallpaperBrightness(wp.url);
    }
}

function updateScrimLabel(s: number): void {
    const el = $('#scrimVal');
    if (el) el.textContent = Math.round(s * 100) + '%';
}

async function loadScrimStrength(): Promise<void> {
    const val = await api.getKv('wallpaper_scrim');
    const s = (typeof val === 'number' && val >= 0 && val <= 1) ? val : 0.35;
    document.documentElement.style.setProperty('--scrim-strength', String(s));
    const slider = $<HTMLInputElement>('#scrimStrength');
    if (slider) slider.value = String(s);
    updateScrimLabel(s);
}

async function updateWallpaperPreview(): Promise<void> {
    const wp = await api.getKv('wallpaper');
    const preview = $<HTMLImageElement>('#currentWallpaperPreview');
    if (!preview) return;
    preview.src = (wp && wp.url)
        ? wp.url
        : 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect fill="%23667eea" width="400" height="200"/><text fill="white" font-family="Arial" font-size="20" text-anchor="middle" x="200" y="105">默认背景</text></svg>');
}

async function fetchBingWallpaper(idx: number): Promise<void> {
    try {
        let url: string;
        let copyright = '';
        const res = await fetch(`https://bing.biturl.top/?resolution=1920&format=json&index=${idx}&mkt=zh-CN`);
        if (!res.ok) throw new Error('bad status ' + res.status);
        const data = await res.json();
        if (!data || !data.url) throw new Error('no url');
        url = data.url;
        copyright = data.copyright || '';
        applyWallpaperStyle(url);
        detectWallpaperBrightness(url);
        await api.setKv('wallpaper', { url, timestamp: Date.now() });
        const hist = await api.getKv('wallpaper_history') || [];
        hist.unshift({ url, name: copyright });
        if (hist.length > 12) hist.pop();
        await api.setKv('wallpaper_history', hist);
        await updateWallpaperPreview();
        await renderWallpaperHistory();
    } catch (e) { alert('获取壁纸失败'); }
}

export async function fetchBingWallpaperDefault(): Promise<void> { await fetchBingWallpaper(0); }
export async function fetchRandomBingWallpaper(): Promise<void> { await fetchBingWallpaper(Math.floor(Math.random() * 8)); }

// The data URL is stored both as the current wallpaper and in one history entry.
// Keep enough headroom for base64 expansion and the rest of the user's settings.
const WALLPAPER_SYNC_LIMIT = 220_000;

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('浏览器无法压缩该图片')), type, quality));
}

async function compressWallpaper(file: File): Promise<string> {
    const bitmap = await createImageBitmap(file);
    try {
        let scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
        for (let resize = 0; resize < 8; resize++, scale *= 0.82) {
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext('2d');
            if (!context) throw new Error('无法处理图片');
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            for (const quality of [0.82, 0.72, 0.62, 0.52, 0.42]) {
                const blob = await canvasBlob(canvas, 'image/webp', quality);
                if (blob.type === 'image/webp' && blob.size <= WALLPAPER_SYNC_LIMIT) {
                    return await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result as string);
                        reader.onerror = () => reject(new Error('读取压缩图片失败'));
                        reader.readAsDataURL(blob);
                    });
                }
            }
        }
        throw new Error('图片无法压缩到云端同步限制以内');
    } finally { bitmap.close(); }
}

async function uploadWallpaper(e: Event): Promise<void> {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const progress = $('#wallpaperProgress');
    if (progress) progress.style.display = 'flex';
    try {
        const dataUrl = await compressWallpaper(file);
        applyWallpaperStyle(dataUrl);
        detectWallpaperBrightness(dataUrl);
        await api.setKv('wallpaper', { url: dataUrl, timestamp: Date.now() });
        const hist = (await api.getKv('wallpaper_history') || []).filter((item: { url?: string }) => !item.url?.startsWith('data:image/'));
        hist.unshift({ url: dataUrl, name: file.name });
        if (hist.length > 8) hist.splice(8);
        await api.setKv('wallpaper_history', hist);
        await updateWallpaperPreview();
        await renderWallpaperHistory();
    } catch (err) { alert(err instanceof Error ? `壁纸保存失败：${err.message}` : '壁纸保存失败'); }
    if (progress) progress.style.display = 'none';
    (e.target as HTMLInputElement).value = '';
}

export async function resetWallpaper(): Promise<void> {
    applyWallpaperStyle();
    await api.setKv('wallpaper', null);
    await updateWallpaperPreview();
}

async function renderWallpaperHistory(): Promise<void> {
    const hist = await api.getKv('wallpaper_history') || [];
    const cur = await api.getKv('wallpaper');
    const grid = $('.history-grid');
    const historyEl = $('#wallpaperHistory');
    if (!grid) return;
    if (hist.length === 0) { if (historyEl) historyEl.style.display = 'none'; return; }
    if (historyEl) historyEl.style.display = 'block';
    grid.innerHTML = hist.map(item => `<div class="history-item ${cur && cur.url === item.url ? 'active' : ''}" data-url="${escHtml(item.url)}"><img src="${escHtml(item.url)}" alt="${escHtml(item.name || '')}"></div>`).join('');
    grid.querySelectorAll('.history-item').forEach(item => item.addEventListener('click', async () => {
        const url = (item as HTMLElement).dataset.url!;
        applyWallpaperStyle(url);
        detectWallpaperBrightness(url);
        await api.setKv('wallpaper', { url, timestamp: Date.now() });
        await renderWallpaperHistory();
        await updateWallpaperPreview();
    }));
}

export function toggleWallpaperPanel(): void {
    const p = $('#wallpaperPanel');
    if (!p) return;
    p.classList.toggle('active');
    if (p.classList.contains('active')) { updateWallpaperPreview(); renderWallpaperHistory(); }
}

export function initWallpaper(): void {
    loadWallpaper();
    loadScrimStrength();
    updateWallpaperPreview();
    renderWallpaperHistory();

    $('#wallpaperFab')?.addEventListener('click', () => toggleWallpaperPanel());
    $('#closeWallpaper')?.addEventListener('click', () => toggleWallpaperPanel());
    $('#bingWallpaper')?.addEventListener('click', () => fetchBingWallpaperDefault());
    $('#uploadWallpaper')?.addEventListener('click', () => $('#wallpaperFileInput')?.click());
    $('#wallpaperFileInput')?.addEventListener('change', (e) => uploadWallpaper(e));
    $('#randomBing')?.addEventListener('click', () => fetchRandomBingWallpaper());
    $('#resetWallpaper')?.addEventListener('click', () => resetWallpaper());

    const scrimSlider = $<HTMLInputElement>('#scrimStrength');
    scrimSlider?.addEventListener('input', (e) => {
        const s = parseFloat((e.target as HTMLInputElement).value);
        document.documentElement.style.setProperty('--scrim-strength', String(s));
        updateScrimLabel(s);
        api.setKv('wallpaper_scrim', s);
    });

    registerRemoteHandler((type, key, data) => {
        if (type === 'kv' && key === 'wallpaper') {
            if (data && data.url) {
                applyWallpaperStyle(data.url);
                detectWallpaperBrightness(data.url);
            } else {
                applyWallpaperStyle();
            }
            updateWallpaperPreview();
        } else if (type === 'kv' && key === 'wallpaper_history') {
            renderWallpaperHistory();
        }
    });
}
