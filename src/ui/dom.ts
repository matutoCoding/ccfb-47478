/** 极简 DOM 构建辅助 */
export type Child = Node | string | number | false | null | undefined | Child[];

type Props = Record<string, unknown>;

function appendChild(parent: Node, child: Child) {
  if (child === false || child == null) return;
  if (Array.isArray(child)) {
    for (const c of child) appendChild(parent, c);
    return;
  }
  if (child instanceof Node) parent.appendChild(child);
  else parent.appendChild(document.createTextNode(String(child)));
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === false || value == null) continue;
      if (key === 'class' || key === 'className') el.className = String(value);
      else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value as CSSStyleDeclaration);
      else if (key === 'dataset' && typeof value === 'object') Object.assign(el.dataset, value as Record<string, string>);
      else if (key === 'html') el.innerHTML = String(value);
      else if (key === 'value') (el as HTMLInputElement).value = String(value);
      else if (key === 'checked') (el as HTMLInputElement).checked = Boolean(value);
      else if (key === 'disabled') (el as HTMLButtonElement).disabled = Boolean(value);
      else if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
      } else if (key === 'ref' && typeof value === 'function') {
        (value as (el: HTMLElement) => void)(el);
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  for (const c of children) appendChild(el, c);
  return el;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === false || value == null) continue;
      if (key === 'class') el.setAttribute('class', String(value));
      else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value as CSSStyleDeclaration);
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
      else el.setAttribute(key, String(value));
    }
  }
  for (const c of children) {
    if (c instanceof Node) el.appendChild(c);
    else if (c != null && c !== false) el.appendChild(document.createTextNode(String(c)));
  }
  return el;
}

let toastRoot: HTMLElement | null = null;
export function toast(message: string, kind: 'info' | 'ok' | 'err' = 'info', ms = 2600): void {
  if (!toastRoot) {
    toastRoot = h('div', { class: 'toast-root' });
    document.body.appendChild(toastRoot);
  }
  const t = h('div', { class: `toast toast-${kind}` }, message);
  toastRoot.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = h('div', { class: 'modal-overlay' });
    const close = (val: boolean) => {
      overlay.remove();
      resolve(val);
    };
    const btnOk = h('button', {
      class: `btn ${opts.danger ? 'btn-danger' : 'btn-primary'}`,
      onClick: () => close(true),
    }, opts.confirmText ?? '确定');
    const btnCancel = h('button', { class: 'btn btn-ghost', onClick: () => close(false) }, opts.cancelText ?? '取消');
    const modal = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
      h('h3', { class: 'modal-title' }, opts.title),
      h('p', { class: 'modal-msg' }, opts.message),
      h('div', { class: 'modal-actions' }, btnCancel, btnOk),
    );
    overlay.appendChild(modal);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
    });
    document.body.appendChild(overlay);
    setTimeout(() => btnOk.focus(), 50);
  });
}

/** 简易下拉选择 */
export function selectEl(options: { value: string; label: string }[], value: string, onchange: (v: string) => void, props: Props = {}): HTMLSelectElement {
  const sel = h('select', {
    class: 'input select',
    ...props,
    onChange: (e: Event) => onchange((e.target as HTMLSelectElement).value),
  }, options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  return sel;
}

export function formatMm(v: number): string {
  return `${Math.round(v * 10) / 10} mm`;
}
