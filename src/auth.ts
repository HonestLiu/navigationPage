type AuthUser = { id: number; email: string; role: string };
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
async function readJson(response: Response): Promise<any> {
    const text = await response.text();
    try { return JSON.parse(text); }
    catch { throw new Error(`账号接口返回了非 JSON 内容（HTTP ${response.status}）。请确认已部署 Worker 最新版本；响应：${text.slice(0, 100)}`); }
}

export async function startAuth(): Promise<void> {
    if (!import.meta.env.PROD || (globalThis as any).chrome?.storage) return;
    const gate = $('#authGate');
    const form = $('#authForm') as HTMLFormElement;
    const title = $('#authTitle'); const description = $('#authDescription');
    const inviteField = $('#inviteField'); const invite = $('#authInvite') as HTMLInputElement;
    const password = $('#authPassword') as HTMLInputElement;
    const error = $('#authError'); const submit = $('#authSubmit') as HTMLButtonElement;
    const switchButton = $('#authSwitch') as HTMLButtonElement;
    let mode: 'setup' | 'login' | 'register' = 'login';
    const showGate = () => { gate.hidden = false; };
    const updateMode = () => {
        const initial = mode === 'setup';
        const registering = mode === 'register';
        title.textContent = initial ? '创建管理员账号' : registering ? '加入导航页' : '欢迎回来';
        description.textContent = initial ? '创建首个账号并管理邀请码' : registering ? '输入管理员提供的邀请码' : '登录后同步你的导航数据';
        inviteField.hidden = !registering;
        password.autocomplete = initial || registering ? 'new-password' : 'current-password';
        submit.textContent = initial ? '创建管理员' : registering ? '注册并登录' : '登录';
        switchButton.hidden = initial;
        switchButton.textContent = registering ? '返回登录' : '使用邀请码注册';
    };
    try {
        const response = await fetch('/api/auth/status');
        const status = await readJson(response);
        if (!response.ok) throw new Error([status.error, status.detail].filter(Boolean).join('：') || `账号接口请求失败（HTTP ${response.status}）`);
        if (status.user) { mountAccount(status.user); return; }
        mode = status.initialized ? 'login' : 'setup'; updateMode(); showGate();
    } catch (e) {
        mode = 'login'; updateMode(); showGate(); error.textContent = '账号服务暂不可用，请稍后刷新重试。';
        return;
    }
    switchButton.addEventListener('click', () => {
        mode = mode === 'register' ? 'login' : 'register'; error.textContent = ''; updateMode();
    });
    form.addEventListener('submit', async event => {
        event.preventDefault(); submit.disabled = true; error.textContent = '';
        try {
            const endpoint = mode === 'setup' ? 'setup' : mode === 'register' ? 'register' : 'login';
            const response = await fetch(`/api/auth/${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ($('#authEmail') as HTMLInputElement).value, password: password.value, invite: invite.value }) });
            const result = await readJson(response);
        if (!response.ok) throw new Error([result.error, result.detail].filter(Boolean).join('：') || '操作失败');
            gate.hidden = true;
            mountAccount(result.user);
            window.location.reload();
        } catch (e) { error.textContent = e instanceof Error ? e.message : '操作失败'; }
        finally { submit.disabled = false; }
    });
}

function mountAccount(user: AuthUser): void {
    const badge = document.createElement('div'); badge.className = 'account-badge';
    const name = document.createElement('span'); name.textContent = user.email;
    badge.appendChild(name);
    if (user.role === 'admin') {
        const invite = document.createElement('button'); invite.textContent = '生成邀请码';
        invite.addEventListener('click', async () => {
            const response = await fetch('/api/auth/invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
            const result = await response.json();
            if (!response.ok) { alert(result.error || '生成失败'); return; }
            let copied = false;
            try { await navigator.clipboard.writeText(result.code); copied = true; } catch { /* show code if clipboard is unavailable */ }
            alert(`邀请码：${result.code}\n72 小时内有效${copied ? '，已复制' : ''}`);
        }); badge.appendChild(invite);
    }
    const logout = document.createElement('button'); logout.textContent = '退出';
    logout.addEventListener('click', async () => { await fetch('/api/auth/logout', { method: 'POST' }); window.location.reload(); });
    badge.appendChild(logout); document.body.appendChild(badge);
}
