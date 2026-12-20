// Function (enum) chooser of a zone for the admin configuration (web component, no build step).
import { UiBase } from './holidayLightsBase.js';

class HolidayLightsFunction extends UiBase {
    constructor() {
        super();
        this._func = { id: '' };
        this._list = null;
        this._loading = false;
    }

    set value(v) {
        const next = { id: v && typeof v === 'object' ? String(v.id || '') : '' };
        if (JSON.stringify(next) !== JSON.stringify(this._func)) {
            this._func = next;
            this._render();
        }
    }
    get value() {
        return this._func.id ? { ...this._func } : undefined;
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
                    const count = Array.isArray(o.common && o.common.members) ? o.common.members.length : 0;
                    return { value: id, label: name ? String(name) : id, count };
                })
                .filter(o => o.value)
                .sort((a, b) => a.label.localeCompare(b.label));
            // the id only where two functions have the same name
            for (const o of this._list) {
                if (this._list.filter(x => x.label === o.label).length > 1) {
                    o.label = `${o.label} (${o.value})`;
                }
                o.label = `${o.label} (${o.count})`;
            }
        } catch (e) {
            console.warn(`holiday-lights: cannot read functions: ${e && e.message}`);
            this._list = [];
        }
        this._loading = false;
        this._render(true);
    }

    _set(id) {
        this._func = { id };
        this._emit();
    }

    _build() {
        const root = document.createElement('div');
        root.className = 'body';
        root.style.border = '0';
        root.style.padding = '0';
        const options = [{ value: '', label: '-' }, ...(this._list || [])];
        root.appendChild(this._select(this._t('Function (enum)'), this._func.id, options, v => this._set(v)));
        return root;
    }
}

if (!customElements.get('holiday-lights-function')) {
    customElements.define('holiday-lights-function', HolidayLightsFunction);
}
