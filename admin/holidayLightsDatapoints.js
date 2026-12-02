// List of datapoints of a zone for the admin configuration (web component, no build step).
import { UiBase, iconButton, icon } from './holidayLightsBase.js';

class HolidayLightsDatapoints extends UiBase {
    constructor() {
        super();
        this._ids = [];
    }

    set value(v) {
        const list = Array.isArray(v) ? v.filter(Boolean) : [];
        if (JSON.stringify(list) !== JSON.stringify(this._ids)) {
            this._ids = list;
            this._render();
        }
    }
    get value() {
        return this._ids;
    }

    async _pick(current) {
        const result = await this._ask({
            title: this._t('Datapoint'),
            form: { type: 'panel', items: { id: { type: 'objectId', label: this._t('Datapoint') } } },
            data: { id: current || '' },
        });
        return result && result.id ? String(result.id) : null;
    }

    _build() {
        const root = document.createElement('div');
        this._ids.forEach((id, i) => {
            const row = document.createElement('div');
            row.className = 'row';
            const input = document.createElement('input');
            input.value = id;
            input.setAttribute('aria-label', this._t('Datapoint'));
            input.addEventListener('change', () => {
                const v = input.value.trim();
                this._ids = v ? this._ids.map((x, k) => (k === i ? v : x)) : this._ids.filter((_x, k) => k !== i);
                this._emit();
            });
            row.append(
                input,
                iconButton('', 'more', this._t('Select datapoint'), async () => {
                    const v = await this._pick(id);
                    if (v) {
                        this._ids = this._ids.map((x, k) => (k === i ? v : x));
                        this._emit();
                    }
                }),
                iconButton('del', 'delete', this._t('Delete datapoint'), () => {
                    this._ids = this._ids.filter((_x, k) => k !== i);
                    this._emit();
                }),
            );
            root.appendChild(row);
        });
        const add = document.createElement('button');
        add.className = 'add';
        add.append(icon('add'), this._t('Add datapoint'));
        add.addEventListener('click', async () => {
            const v = await this._pick('');
            if (v && !this._ids.includes(v)) {
                this._ids = [...this._ids, v];
                this._emit();
            }
        });
        root.appendChild(add);
        return root;
    }
}

if (!customElements.get('holiday-lights-datapoints')) {
    customElements.define('holiday-lights-datapoints', HolidayLightsDatapoints);
}
