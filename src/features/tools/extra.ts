import { $ } from '../../dom';

function evaluate(expression: string): number {
    const normalized = expression.replace(/[×✕]/g, '*').replace(/[÷]/g, '/');
    const tokens = normalized.match(/\d*\.?\d+|[()+\-*/]/g) || [];
    if (!tokens.length || tokens.join('') !== normalized.replace(/\s+/g, '')) throw new Error('请检查算式');
    let index = 0;
    const factor = (): number => {
        const token = tokens[index++];
        if (token === '+') return factor();
        if (token === '-') return -factor();
        if (token === '(') {
            const result = sum();
            if (tokens[index++] !== ')') throw new Error('括号不匹配');
            return result;
        }
        const value = Number(token);
        if (!Number.isFinite(value)) throw new Error('请检查算式');
        return value;
    };
    const product = (): number => {
        let value = factor();
        while (tokens[index] === '*' || tokens[index] === '/') {
            const operator = tokens[index++]; const next = factor();
            value = operator === '*' ? value * next : value / next;
        }
        return value;
    };
    const sum = (): number => {
        let value = product();
        while (tokens[index] === '+' || tokens[index] === '-') {
            const operator = tokens[index++]; const next = product();
            value = operator === '+' ? value + next : value - next;
        }
        return value;
    };
    const result = sum();
    if (index !== tokens.length || !Number.isFinite(result)) throw new Error('算式无效或结果超出范围');
    return Number(result.toPrecision(12));
}

async function copyText(value: string): Promise<void> {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); }
    catch {
        const input = document.createElement('textarea'); input.value = value; input.style.position = 'fixed'; input.style.opacity = '0';
        document.body.appendChild(input); input.select(); document.execCommand('copy'); input.remove();
    }
}

export function initExtraTools(): void {
    const calcInput = $<HTMLInputElement>('#calculatorInput');
    const calcResult = $('#calculatorResult');
    const calculate = () => {
        if (!calcInput || !calcResult || !calcInput.value.trim()) return;
        try { calcResult.textContent = `= ${evaluate(calcInput.value)}`; calcResult.classList.remove('invalid'); }
        catch (error) { calcResult.textContent = error instanceof Error ? error.message : '算式无效'; calcResult.classList.add('invalid'); }
    };
    $('#calculatorRun')?.addEventListener('click', calculate);
    calcInput?.addEventListener('keydown', event => { if (event.key === 'Enter') calculate(); });

    const uuidResult = $('#uuidResult');
    const makeUuid = () => {
        if (!uuidResult) return;
        uuidResult.textContent = globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
            const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
        });
    };
    $('#uuidGenerate')?.addEventListener('click', makeUuid);
    $('#uuidCopy')?.addEventListener('click', () => void copyText(uuidResult?.textContent || ''));
    makeUuid();

    const urlInput = $<HTMLTextAreaElement>('#urlInput'); const urlOutput = $<HTMLTextAreaElement>('#urlOutput');
    const convertUrl = (decode: boolean) => {
        if (!urlInput || !urlOutput) return;
        try { urlOutput.value = decode ? decodeURIComponent(urlInput.value) : encodeURIComponent(urlInput.value); urlOutput.classList.remove('invalid'); }
        catch { urlOutput.value = '编码格式无效，请检查输入'; urlOutput.classList.add('invalid'); }
    };
    $('#urlEncode')?.addEventListener('click', () => convertUrl(false));
    $('#urlDecode')?.addEventListener('click', () => convertUrl(true));
    $('#urlCopy')?.addEventListener('click', () => void copyText(urlOutput?.value || ''));

    const unitValue = $<HTMLInputElement>('#unitValue');
    const unitFrom = $<HTMLSelectElement>('#unitFrom'); const unitTo = $<HTMLSelectElement>('#unitTo');
    const unitResult = $<HTMLOutputElement>('#unitResult');
    const meters: Record<string, number> = { mm: .001, cm: .01, m: 1, km: 1000, in: .0254, ft: .3048, mi: 1609.344 };
    const convertUnit = () => {
        if (!unitValue || !unitFrom || !unitTo || !unitResult) return;
        const value = Number(unitValue.value);
        const result = value * meters[unitFrom.value] / meters[unitTo.value];
        unitResult.textContent = Number.isFinite(result) ? Number(result.toPrecision(9)).toLocaleString() : '—';
    };
    [unitValue, unitFrom, unitTo].forEach(control => control?.addEventListener('input', convertUnit));
    convertUnit();
}
