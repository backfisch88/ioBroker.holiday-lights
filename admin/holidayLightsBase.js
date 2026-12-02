// Shared plumbing of the holiday-lights web components (no build step).
import TEXTS from './holidayLightsI18n.js';

// Material Design icons (Apache 2.0, the same set the admin uses), 24x24 paths
const ICONS = {
    expand: 'M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z',
    collapse: 'M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z',
    delete: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
    more: 'M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
};

const THEME_VARS = {
    primary: '--iob-primary',
    primaryContrast: '--iob-primary-contrast',
    background: '--iob-background',
    paper: '--iob-paper',
    text: '--iob-text',
    textSecondary: '--iob-text-secondary',
    divider: '--iob-divider',
    error: '--iob-error',
    fontFamily: '--iob-font-family',
};

export const BASE_STYLE = `
:host { display: block; width: 100%; color: var(--iob-text, inherit); font-family: var(--iob-font-family, inherit); font-size: var(--iob-font-size, 14px); }
* { box-sizing: border-box; }
.card { border: 1px solid var(--iob-divider, #8884); border-radius: 8px; margin-bottom: 8px; background: var(--iob-paper, transparent); overflow: hidden; }
.head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; cursor: pointer; user-select: none; }
.arrow { width: 20px; display: inline-flex; color: var(--iob-text-secondary, inherit); }
.title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.title.empty { font-weight: 400; font-style: italic; color: var(--iob-text-secondary, inherit); }
.summary { flex: 1; min-width: 0; color: var(--iob-text-secondary, inherit); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.body { display: flex; flex-wrap: wrap; gap: 12px; padding: 12px 12px 14px; border-top: 1px solid var(--iob-divider, #8884); }
.field { display: flex; flex-direction: column; gap: 2px; flex: 1 1 180px; min-width: 150px; }
.field.wide { flex: 1 1 100%; }
.field > span { font-size: 0.8em; color: var(--iob-text-secondary, inherit); }
select, input { width: 100%; padding: 8px 6px; color: inherit; background: var(--iob-paper, transparent); border: 0; border-bottom: 1px solid var(--iob-text-secondary, #888); font: inherit; border-radius: 4px 4px 0 0; color-scheme: light dark; }
select option { color: #000; background: #fff; }
button { font: inherit; cursor: pointer; border: 0; border-radius: 6px; color: inherit; background: transparent; padding: 6px; display: inline-flex; align-items: center; }
button.icon:hover { color: var(--iob-primary, #39c); }
button.icon.del:hover { color: var(--iob-error, #d33); }
button.add { gap: 6px; background: var(--iob-primary, #3399cc); color: var(--iob-primary-contrast, #fff); padding: 8px 14px; }
button.link { gap: 4px; color: var(--iob-primary, #39c); padding: 4px 2px; }
.row { display: flex; align-items: flex-end; gap: 6px; margin-bottom: 6px; }
.row input { flex: 1; min-width: 0; }
.times { display: flex; flex-direction: column; gap: 6px; padding: 4px 0 0; }
.win { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 6px; }
.win > * { flex: 1 1 90px; min-width: 80px; }
.win > .sep { flex: 0 0 auto; min-width: 0; padding-bottom: 8px; color: var(--iob-text-secondary, inherit); }
.win > button { flex: 0 0 auto; min-width: 0; }
`;

/**
 * @param {string} name icon name
 * @returns {SVGElement} icon
 */
export function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.appendChild(path);
    return svg;
}

/**
 * @param {string} className class
 * @param {string} iconName icon
 * @param {string} title tooltip
 * @param {() => void} onClick handler
 * @returns {HTMLButtonElement} button
 */
export function iconButton(className, iconName, title, onClick) {
    const b = document.createElement('button');
    b.className = `icon ${className}`;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.appendChild(icon(iconName));
    b.addEventListener('click', e => {
        e.stopPropagation();
        onClick();
    });
    return b;
}

export class UiBase extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._settings = {};
        this._socket = null;
        this._theme = null;
        this._dialogs = null;
        this._renderKey = '';
        this._resizer = null;
    }

    set socket(v) {
        this._socket = v;
        this._render();
    }
    get socket() {
        return this._socket;
    }
    set theme(v) {
        this._theme = v;
        if (v) {
            for (const [key, cssVar] of Object.entries(THEME_VARS)) {
                if (v[key]) {
                    this.style.setProperty(cssVar, v[key]);
                }
            }
            if (v.fontSize) {
                this.style.setProperty('--iob-font-size', `${v.fontSize}px`);
            }
        }
        this._render();
    }
    get theme() {
        return this._theme;
    }
    set settings(v) {
        this._settings = v || {};
        this._render();
    }
    get settings() {
        return this._settings;
    }
    set dialogs(v) {
        this._dialogs = v;
    }
    set editMode(_v) {}

    connectedCallback() {
        this._render();
    }
    disconnectedCallback() {
        if (this._resizer) {
            this._resizer.disconnect();
            this._resizer = null;
        }
    }

    _lang() {
        const raw = String(
            (this._socket && this._socket.systemLang) || document.documentElement.lang || 'en',
        ).toLowerCase();
        return TEXTS[raw] ? raw : TEXTS[raw.slice(0, 2)] ? raw.slice(0, 2) : 'en';
    }
    _t(key) {
        return (TEXTS[this._lang()] || {})[key] || (TEXTS.en || {})[key] || key;
    }

    /** @returns {Promise<object|null>} values of a form dialog of the host, null if cancelled or unavailable */
    async _ask(request) {
        if (this._dialogs && this._dialogs.open) {
            return this._dialogs.open(request);
        }
        return null;
    }

    _emit() {
        this.dispatchEvent(
            new CustomEvent('iob-change', { detail: this.value, bubbles: true, composed: true, cancelable: true }),
        );
        this._render();
    }

    /** Subclasses: extra values that must trigger a new drawing */
    _keyParts() {
        return [];
    }
    /** Subclasses: build the content */
    _build() {
        return document.createElement('div');
    }

    _render(force) {
        if (!this.isConnected) {
            return;
        }
        const key = JSON.stringify([this.value, this._settings, this._lang(), this._theme && this._theme.type, this._keyParts()]);
        if (key === this._renderKey && !force) {
            return;
        }
        this._renderKey = key;
        const root = this._build();
        const style = document.createElement('style');
        style.textContent = BASE_STYLE;
        this.shadowRoot.replaceChildren(style, root);
        // the host gives a fixed height: follow the content
        if (this._resizer) {
            this._resizer.disconnect();
        }
        const fit = () => {
            const parent = this.parentElement;
            if (parent) {
                parent.style.height = `${root.offsetHeight + 4}px`;
            }
        };
        this._resizer = new ResizeObserver(fit);
        this._resizer.observe(root);
        fit();
    }

    /**
     * @param {string} label label
     * @param {string} value current value
     * @param {Array<{value: string, label: string}>} options options
     * @param {(v: string) => void} onChange handler
     * @returns {HTMLElement} field
     */
    _select(label, value, options, onChange) {
        const wrap = document.createElement('label');
        wrap.className = 'field';
        if (label) {
            const span = document.createElement('span');
            span.textContent = label;
            wrap.appendChild(span);
        }
        const sel = document.createElement('select');
        const all = value && !options.some(o => o.value === value) ? [...options, { value, label: value }] : options;
        for (const o of all) {
            const opt = document.createElement('option');
            opt.value = o.value;
            opt.textContent = o.label;
            opt.selected = o.value === (value || '');
            sel.appendChild(opt);
        }
        sel.value = value || '';
        sel.addEventListener('change', () => onChange(sel.value));
        wrap.appendChild(sel);
        return wrap;
    }
}
