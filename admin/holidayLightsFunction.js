// Function (enum) chooser of a zone for the admin configuration (web component, no build step).
import { UiBase } from './holidayLightsBase.js';

const NEW = '__new__';

class HolidayLightsFunction extends UiBase {
    constructor() {
        super();
        this._func = { id: '', name: '' };
        this._list = null;
        this._loading = false;
    }

    set value(v) {
        const next = v && typeof v === 'object' ? { id: String(v.id || ''), name: String(v.name || '') } : { id: '', name: '' };
        if (JSON.stringify(next) !== JSON.stringify(this._func)) {
            this._func = next;
            this._render();
        }
    }
    get value() {
        return this._func.id || this._func.name ? { ...this._func } : undefined;
    }

    set socket(v) {
        this._socket = v;
        this._load();
        this._render();
    }
    get socket() {
        return this._socket;
    }

    connectedCallback() {
        this._load();
        this._render();
    }

    async _load() {
        if (this._list || this._loading || !this._socket || !this._socket.getObjectViewSystem) {
            return;
        }
        this._loading = true;
        try {
            const res = await this._socket.getObjectViewSystem('enum', 'enum.functions.', 'enum.functions.香');
            const rows = Array.isArray(res) ? res : Object.values(res || {});
            const lang = this._lang();
            this._list = rows
                .map(o => {
                    const id = o._id || o.id;
                    const n = o.common && o.common.name;
                    const name = n && typeof n === 'object' ? n[lang] || n.en || Object.values(n)[0] : n;
                    return { value: id, label: name ? String(name) : id };
                })
                .filter(o => o.value)
                .sort((a, b) => a.label.localeCompare(b.label));
            // the id only where two functions have the same name
            for (const o of this._list) {
                if (this._list.filter(x => x.label === o.label).length > 1) {
                    o.label = `${o.label} (${o.value})`;
                }
            }
        } catch (e) {
            console.warn(`holiday-lights: cannot read functions: ${e && e.message}`);
            this._list = [];
        }
        this._loading = false;
        this._render(true);
    }

    _set(patch) {
        this._func = { ...this._func, ...patch };
        this._emit();
    }

    _build() {
        const root = document.createElement('div');
        root.className = 'body';
        root.style.border = '0';
        root.style.padding = '0';
        const options = [
            { value: '', label: '-' },
            { value: NEW, label: this._t('(new function)') },
            ...(this._list || []),
        ];
        root.appendChild(
            this._select(this._t('Function (enum)'), this._func.id, options, v =>
                this._set({ id: v, name: v === NEW ? this._func.name : '' }),
            ),
        );
        if (this._func.id === NEW) {
            const wrap = document.createElement('label');
            wrap.className = 'field';
            const span = document.createElement('span');
            span.textContent = this._t('Name of the new function');
            const input = document.createElement('input');
            input.value = this._func.name;
            input.addEventListener('change', () => this._set({ name: input.value.trim() }));
            wrap.append(span, input);
            root.appendChild(wrap);
        }
        return root;
    }
}

if (!customElements.get('holiday-lights-function')) {
    customElements.define('holiday-lights-function', HolidayLightsFunction);
}
