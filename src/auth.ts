type AuthUser = { id: number; email: string; role: string };
type AccountUser = AuthUser & { nickname?: string; avatar_url?: string };
import { selectGuestMode, selectCloudUser, isGuestMode } from './store';
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
async function readJson(response: Response): Promise<any> {
    const text = await response.text();
    try { return JSON.parse(text); }
    catch { throw new Error(`账号接口返回了非 JSON 内容（HTTP ${response.status}）。请确认已部署 Worker 最新版本；响应：${text.slice(0, 100)}`); }
}

let authInitialized = true;
let modalMode: 'setup' | 'login' | 'register' = 'login';
let syncGuestAuthMode: ((initialized: boolean) => void) | null = null;
const CACHED_ACCOUNT_KEY = 'nav_cached_account';

function readCachedAccount(): AccountUser | null {
    try {
        const user = JSON.parse(localStorage.getItem(CACHED_ACCOUNT_KEY) || 'null') as AccountUser | null;
        return user && Number.isFinite(user.id) && user.id > 0 ? user : null;
    } catch { return null; }
}

export async function startAuth(): Promise<boolean> {
    if (!import.meta.env.PROD || (globalThis as any).chrome?.storage) return true;
    const cachedUser = readCachedAccount();
    if (cachedUser) {
        selectCloudUser(cachedUser.id);
        mountAccount(cachedUser);
    } else {
        selectGuestMode();
        configureModal();
        mountAccount({ id: 0, email: '访客模式', role: 'guest', nickname: localStorage.getItem('nav_guest_nickname') || '访客', avatar_url: localStorage.getItem('nav_guest_avatar') || '' });
    }
    try {
        const response = await fetch('/api/auth/status');
        const status = await readJson(response);
        if (!response.ok) throw new Error([status.error, status.detail].filter(Boolean).join('：') || `账号接口请求失败（HTTP ${response.status}）`);
        authInitialized = !!status.initialized;
        if (status.user) {
            const user = status.user as AccountUser;
            localStorage.setItem(CACHED_ACCOUNT_KEY, JSON.stringify(user));
            localStorage.removeItem('nav_guest_mode');
            if (cachedUser?.id !== user.id) {
                selectCloudUser(user.id);
                mountAccount(user);
                // First authenticated visit (or account switch): start once more with
                // the correct per-account cache as the synchronous boot source.
                if (!cachedUser) window.location.reload();
            } else mountAccount(user);
            return true;
        }
        syncGuestAuthMode?.(authInitialized);
        localStorage.removeItem(CACHED_ACCOUNT_KEY);
        if (cachedUser) {
            selectGuestMode();
            configureModal();
            mountAccount({ id: 0, email: '访客模式', role: 'guest', nickname: localStorage.getItem('nav_guest_nickname') || '访客', avatar_url: localStorage.getItem('nav_guest_avatar') || '' });
            window.location.reload();
        }
    } catch {
        // When offline, keep the cached account identity and its local data visible.
        // With no account cache, the page is already running in guest mode.
    }
    return true;
}

function showLoginModal(): void {
    modalMode = authInitialized ? 'login' : 'setup';
    updateLoginForm($('#authForm'), '#authTitle', '#authDescription', '#inviteField', '#authInvite', '#authPassword', '#authSubmit', '#authSwitch', modalMode);
    $('#authError').textContent = '';
    $('#authGate').hidden = false;
    ($('#authEmail') as HTMLInputElement).focus();
}

function updateLoginForm(form: HTMLFormElement, titleSelector: string, descriptionSelector: string, inviteSelector: string, inviteInputSelector: string, passwordSelector: string, submitSelector: string, switchSelector: string, mode: 'setup' | 'login' | 'register'): void {
    const modal = form.id === 'authForm';
    const registering = mode === 'register'; const setup = mode === 'setup';
    const title = document.querySelector<HTMLElement>(titleSelector);
    const description = document.querySelector<HTMLElement>(descriptionSelector);
    if (title) title.textContent = setup ? '创建管理员账号' : registering ? '加入导航页' : '登录并同步';
    if (description) description.textContent = setup ? '创建首个账号' : registering ? '输入管理员提供的邀请码' : '使用账号同步你的导航数据';
    const inviteField = document.querySelector<HTMLElement>(inviteSelector); if (inviteField) inviteField.hidden = !registering;
    const invite = document.querySelector<HTMLInputElement>(inviteInputSelector);
    if (invite) { invite.required = registering; if (!registering) invite.value = ''; }
    const password = document.querySelector<HTMLInputElement>(passwordSelector); if (password) password.autocomplete = setup || registering ? 'new-password' : 'current-password';
    const submit = document.querySelector<HTMLButtonElement>(submitSelector); if (submit) submit.textContent = setup ? '创建管理员' : registering ? '注册并登录' : '登录';
    const switchButton = document.querySelector<HTMLButtonElement>(switchSelector);
    if (switchButton) { switchButton.hidden = setup; switchButton.textContent = registering ? '返回登录' : '使用邀请码注册'; }
    if (!modal) form.dataset.mode = mode;
}

async function submitAuth(mode: 'setup' | 'login' | 'register', email: string, password: string, invite: string): Promise<any> {
    const endpoint = mode === 'setup' ? 'setup' : mode === 'register' ? 'register' : 'login';
    const response = await fetch(`/api/auth/${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, invite }) });
    const result = await readJson(response);
    if (!response.ok) throw new Error([result.error, result.detail].filter(Boolean).join('：') || '操作失败');
    return result;
}

function configureModal(): void {
    const gate = $('#authGate'); const form = $('#authForm') as HTMLFormElement;
    gate.addEventListener('click', event => { if (event.target === gate) gate.hidden = true; });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !gate.hidden) gate.hidden = true; });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const submit = $('#authSubmit') as HTMLButtonElement; const error = $('#authError');
        submit.disabled = true; error.textContent = '';
        try {
            const result = await submitAuth(modalMode, ($('#authEmail') as HTMLInputElement).value, ($('#authPassword') as HTMLInputElement).value, ($('#authInvite') as HTMLInputElement).value);
            if (result.user) localStorage.setItem(CACHED_ACCOUNT_KEY, JSON.stringify(result.user));
            localStorage.removeItem('nav_guest_mode'); gate.hidden = true; window.location.reload();
        } catch (e) { error.textContent = e instanceof Error ? e.message : '登录失败'; }
        finally { submit.disabled = false; }
    });
    ($('#authSwitch') as HTMLButtonElement).addEventListener('click', () => {
        modalMode = modalMode === 'register' ? 'login' : 'register';
        updateLoginForm(form, '#authTitle', '#authDescription', '#inviteField', '#authInvite', '#authPassword', '#authSubmit', '#authSwitch', modalMode);
        $('#authError').textContent = '';
    });
    $('#guestModeBtn').addEventListener('click', () => { gate.hidden = true; });
}

function mountAccount(user: AccountUser): void {
    document.querySelector('.account-badge')?.remove();
    const badge = document.createElement('button'); badge.className = 'account-badge'; badge.type = 'button'; badge.title = '账号设置';
    const avatar = document.createElement('span'); avatar.className = 'account-avatar';
    if (user.avatar_url) { const img = document.createElement('img'); img.src = user.avatar_url; img.alt = ''; avatar.appendChild(img); }
    else avatar.textContent = (user.nickname || user.email || '访').trim().slice(0, 1).toUpperCase();
    const name = document.createElement('span'); name.className = 'account-name'; name.textContent = user.nickname || user.email;
    badge.append(avatar, name);
    badge.addEventListener('click', () => {
        if (user.role === 'guest') { showLoginModal(); return; }
        openAccountSettings();
    });
    document.body.appendChild(badge);
    bindAccountSettings(user);
}

async function bindAccountSettings(user: AccountUser): Promise<void> {
    const profile = document.querySelector<HTMLElement>('#accountProfileForm');
    if (!profile || profile.dataset.bound) return;
    profile.dataset.bound = 'true';
    const accountPanel = profile.parentElement!;
    const isGuest = user.role === 'guest' || isGuestMode;
    const logoutButton = profile.querySelector<HTMLButtonElement>('#accountLogoutBtn');
    if (logoutButton && isGuest) logoutButton.textContent = '退出访客模式';
    accountPanel.querySelectorAll<HTMLElement>('.account-sync-only').forEach(element => { element.hidden = isGuest; });
    accountPanel.querySelectorAll<HTMLElement>('.account-guest-only').forEach(element => { element.hidden = !isGuest; });
    accountPanel.querySelectorAll<HTMLElement>('.account-admin-section').forEach(element => { element.hidden = user.role !== 'admin'; });
    accountPanel.querySelectorAll<HTMLElement>('.account-member-only').forEach(element => { element.hidden = isGuest || user.role === 'admin'; });
    const logout = accountPanel.querySelector<HTMLButtonElement>('#accountLogoutBtn');
    if (logout) logout.hidden = isGuest;
    const guestAuth = accountPanel.querySelector<HTMLElement>('.account-inline-auth');
    if (guestAuth) guestAuth.hidden = !isGuest;
    const emailRow = profile.querySelector<HTMLElement>('.account-email-label');
    if (emailRow) emailRow.textContent = isGuest ? '访客模式' : user.email;
    const nicknameInput = profile.querySelector<HTMLInputElement>('#accountNickname')!;
    nicknameInput.value = user.nickname || (isGuest ? localStorage.getItem('nav_guest_nickname') || '访客' : '');
    const fileInput = profile.querySelector<HTMLInputElement>('#accountAvatarFile')!;
    let avatarData = user.avatar_url || '';
    const preview = profile.querySelector<HTMLImageElement>('#accountAvatarPreview')!;
    const updateAvatar = () => {
        preview.src = avatarData || '';
        preview.hidden = !avatarData;
        profile.querySelector<HTMLElement>('#accountAvatarFallback')!.textContent = (nicknameInput.value || user.email || '访').slice(0, 1).toUpperCase();
        const badgeAvatar = document.querySelector<HTMLElement>('.account-avatar')!;
        badgeAvatar.replaceChildren();
        if (avatarData) { const img = document.createElement('img'); img.src = avatarData; img.alt = ''; badgeAvatar.appendChild(img); }
        else badgeAvatar.textContent = (nicknameInput.value || user.email || '访').slice(0, 1).toUpperCase();
        document.querySelector('.account-name')!.textContent = nicknameInput.value || user.email;
    };
    if (avatarData) { preview.src = avatarData; preview.hidden = false; }
    nicknameInput.addEventListener('input', updateAvatar);
    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0]; if (!file) return;
        if (!file.type.startsWith('image/')) { alert('请选择图片文件'); return; }
        try {
            const bitmap = await createImageBitmap(file); const canvas = document.createElement('canvas');
            canvas.width = 160; canvas.height = 160;
            const ctx = canvas.getContext('2d')!; const side = Math.min(bitmap.width, bitmap.height);
            ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 160, 160); bitmap.close();
            avatarData = await new Promise<string>((resolve, reject) => canvas.toBlob(blob => {
                if (!blob || blob.size > 100_000) return reject(new Error('头像压缩失败'));
                const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(new Error('读取失败')); reader.readAsDataURL(blob);
            }, 'image/webp', 0.78)); updateAvatar();
        } catch (error) { alert(error instanceof Error ? error.message : '头像处理失败'); }
    });
    const saveProfile = async () => {
        const nickname = nicknameInput.value.trim();
        try {
            if (isGuest) {
                localStorage.setItem('nav_guest_nickname', nickname || '访客');
                localStorage.setItem('nav_guest_avatar', avatarData);
            } else {
                const response = await fetch('/api/auth/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname, avatar_url: avatarData }) });
                const result = await readJson(response); if (!response.ok) throw new Error(result.error || result.detail || '保存失败');
                if (result.user) localStorage.setItem(CACHED_ACCOUNT_KEY, JSON.stringify(result.user));
            }
            alert('账号资料已保存');
        } catch (error) { alert(error instanceof Error ? error.message : '保存失败'); }
    };
    profile.querySelector('#accountSaveProfileBtn')?.addEventListener('click', saveProfile);
    profile.querySelector('#accountSaveGuestBtn')?.addEventListener('click', saveProfile);
    accountPanel.querySelector<HTMLFormElement>('#accountPasswordForm')?.addEventListener('submit', async event => {
        event.preventDefault();
        if (isGuest) return;
        const oldPassword = (profile.querySelector<HTMLInputElement>('#accountOldPassword')!).value;
        const newPassword = (profile.querySelector<HTMLInputElement>('#accountNewPassword')!).value;
        try {
            const response = await fetch('/api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oldPassword, newPassword }) });
            const result = await readJson(response); if (!response.ok) throw new Error(result.error || '修改密码失败');
            (event.target as HTMLFormElement).reset(); alert('密码已更新');
        } catch (error) { alert(error instanceof Error ? error.message : '修改密码失败'); }
    });
    accountPanel.querySelector<HTMLButtonElement>('#accountInviteBtn')?.addEventListener('click', async event => {
        const button = event.currentTarget as HTMLButtonElement;
        button.disabled = true;
        try {
            const response = await fetch('/api/auth/invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
            const result = await readJson(response);
            if (!response.ok) throw new Error(result.error || '生成失败');
            accountPanel.querySelector<HTMLElement>('#accountInviteCode')!.textContent = result.code;
            accountPanel.querySelector<HTMLElement>('#accountInviteResult')!.hidden = false;
            try { await navigator.clipboard.writeText(result.code); } catch { /* code remains visible for manual copy */ }
        } catch (error) { alert(error instanceof Error ? error.message : '邀请码生成失败'); }
        finally { button.disabled = false; }
    });
    accountPanel.querySelector<HTMLButtonElement>('#accountInviteCopyBtn')?.addEventListener('click', async () => {
        const code = accountPanel.querySelector<HTMLElement>('#accountInviteCode')?.textContent || '';
        try { await navigator.clipboard.writeText(code); alert('邀请码已复制'); }
        catch { alert('无法自动复制，请手动选择邀请码'); }
    });
    accountPanel.querySelector<HTMLButtonElement>('#accountLogoutBtn')?.addEventListener('click', async () => {
        await fetch('/api/auth/logout', { method: 'POST' });
        localStorage.removeItem(CACHED_ACCOUNT_KEY);
        localStorage.setItem('nav_guest_mode', '1');
        window.location.reload();
    });
    if (isGuest) configureGuestAccountLogin();
}

function openAccountSettings(): void {
    document.querySelector<HTMLButtonElement>('#sidebarSettings')?.click();
    window.setTimeout(() => document.querySelector<HTMLButtonElement>('.settings-nav-item[data-tab="account"]')?.click(), 0);
}

function configureGuestAccountLogin(): void {
    const form = document.querySelector<HTMLFormElement>('#accountGuestAuthForm'); if (!form || form.dataset.bound) return;
    form.dataset.bound = 'true';
    let mode: 'setup' | 'login' | 'register' = authInitialized ? 'login' : 'setup';
    let userSelectedMode = false;
    const update = () => {
        const registering = mode === 'register'; const setup = mode === 'setup';
        form.querySelector<HTMLElement>('.account-inline-invite')!.hidden = !registering;
        const invite = form.querySelector<HTMLInputElement>('#accountGuestInvite')!;
        invite.required = registering;
        if (!registering) invite.value = '';
        form.querySelector<HTMLInputElement>('#accountGuestPassword')!.autocomplete = setup || registering ? 'new-password' : 'current-password';
        form.querySelector<HTMLButtonElement>('#accountGuestSubmit')!.textContent = setup ? '创建管理员' : registering ? '注册并登录' : '登录';
        form.querySelector<HTMLButtonElement>('#accountGuestSwitch')!.hidden = setup;
        form.querySelector<HTMLButtonElement>('#accountGuestSwitch')!.textContent = registering ? '返回登录' : '使用邀请码注册';
    };
    update();
    syncGuestAuthMode = initialized => {
        if (!userSelectedMode) { mode = initialized ? 'login' : 'setup'; update(); }
    };
    form.querySelector<HTMLButtonElement>('#accountGuestSwitch')!.addEventListener('click', () => { userSelectedMode = true; mode = mode === 'register' ? 'login' : 'register'; update(); });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const error = form.querySelector<HTMLElement>('#accountGuestError')!; error.textContent = '';
        try {
            const result = await submitAuth(mode, form.querySelector<HTMLInputElement>('#accountGuestEmail')!.value, form.querySelector<HTMLInputElement>('#accountGuestPassword')!.value, form.querySelector<HTMLInputElement>('#accountGuestInvite')!.value);
            if (result.user) localStorage.setItem(CACHED_ACCOUNT_KEY, JSON.stringify(result.user));
            localStorage.removeItem('nav_guest_mode'); window.location.reload();
        } catch (e) { error.textContent = e instanceof Error ? e.message : '登录失败'; }
    });
}
