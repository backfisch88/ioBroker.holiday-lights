// Foldable zone list of a program for the admin configuration (web component, no build step).
import { UiBase, iconButton, icon } from './holidayLightsBase.js';

const OFF = '__off__';
const TIME = '__time__';
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_TEXT = {
    mon: 'Monday',
    tue: 'Tuesday',
    wed: 'Wednesday',
    thu: 'Thursday',
    fri: 'Friday',
    sat: 'Saturday',
    sun: 'Sunday',
};
const TYPES = [
    ['time', 'Time'],
    ['sunrise', 'Sunrise'],
    ['sunset', 'Sunset'],
    ['dawn', 'Dawn'],
    ['dusk', 'Dusk'],
];
const MAX_WINDOWS = 6;

class HolidayLightsZones extends UiBase {
    constructor() {
        super();
        this._items = [];
        this._uid = 0;
        this._open = new Set();
    }

    set value(v) {
        const list = Array.isArray(v) ? v : [];
        if (JSON.stringify(list) !== JSON.stringify(this.value)) {
            this._items = list.map((data, i) => ({ uid: this._items[i] ? this._items[i].uid : ++this._uid, data }));
            this._render();
        }
    }
    get value() {
        return this._items.map(i => i.data);
    }

    _keyParts() {
        return [[...this._open]];
    }

    _names(key) {
        try {
            const list = JSON.parse(this._settings[key] || '[]');
            return Array.isArray(list) ? list.filter(Boolean) : [];
        } catch {
            return [];
        }
    }

    _update(uid, patch) {
        const item = this._items.find(i => i.uid === uid);
        if (item) {
            item.data = { ...item.data, ...patch };
            this._emit();
        }
    }

    _windowText(w) {
        const part = (type, time, offset) =>
            type === 'time'
                ? time || '--:--'
                : `${this._t(TYPES.find(t => t[0] === type)[1])}${offset ? `${offset > 0 ? '+' : ''}${offset}` : ''}`;
        return `${part(w.st || 'time', w.s, w.so)}-${part(w.et || 'time', w.e, w.eo)}`;
    }

    _summary(d) {
        const p = (v, field) =>
            v === OFF
                ? this._t('(off)')
                : v === TIME
                  ? (d[`${field}Times`] || []).map(w => this._windowText(w)).join(', ') || '-'
                  : v || '-';
        if (d.days === 'split') {
            return `${this._t('Mon-Fri')}: ${p(d.weekdays, 'weekdays')} · ${this._t('Sat-Sun')}: ${p(d.weekend, 'weekend')}`;
        }
        if (d.days === 'single') {
            return DAYS.map(k => `${this._t(DAY_TEXT[k]).slice(0, 2)}: ${p(d[k], k)}`).join(' · ');
        }
        return `${this._t('Daily')}: ${p(d.daily, 'daily')}`;
    }

    /** Editor of the own time windows of one day field */
    _timesEditor(uid, d, field) {
        const key = `${field}Times`;
        const list = Array.isArray(d[key]) ? d[key] : [];
        const wrap = document.createElement('div');
        wrap.className = 'times';
        const save = next => this._update(uid, { [key]: next });
        const side = (w, i, prefix) => {
            const type = w[`${prefix}t`] || 'time';
            const frag = document.createDocumentFragment();
            frag.appendChild(
                this._select(
                    '',
                    type,
                    TYPES.map(([v, l]) => ({ value: v, label: this._t(l) })),
                    v => save(list.map((x, k) => (k === i ? { ...x, [`${prefix}t`]: v } : x))),
                ),
            );
            const input = document.createElement('input');
            if (type === 'time') {
                input.type = 'time';
                input.value = w[prefix] || '';
                input.setAttribute('aria-label', this._t('Time'));
                input.addEventListener('change', () =>
                    save(list.map((x, k) => (k === i ? { ...x, [prefix]: input.value } : x))),
                );
            } else {
                input.type = 'number';
                input.min = '-720';
                input.max = '720';
                input.value = String(w[`${prefix}o`] || 0);
                input.title = this._t('Offset (min)');
                input.setAttribute('aria-label', this._t('Offset (min)'));
                input.addEventListener('change', () =>
                    save(list.map((x, k) => (k === i ? { ...x, [`${prefix}o`]: Number(input.value) || 0 } : x))),
                );
            }
            frag.appendChild(input);
            return frag;
        };
        list.forEach((w, i) => {
            const row = document.createElement('div');
            row.className = 'win';
            const sep = document.createElement('span');
            sep.className = 'sep';
            sep.textContent = '–';
            row.append(
                side(w, i, 's'),
                sep,
                side(w, i, 'e'),
                iconButton('del', 'delete', this._t('Delete window'), () => save(list.filter((_x, k) => k !== i))),
            );
            wrap.appendChild(row);
        });
        if (list.length < MAX_WINDOWS) {
            const add = document.createElement('button');
            add.className = 'link';
            add.append(icon('add'), this._t('Add window'));
            add.addEventListener('click', e => {
                e.stopPropagation();
                save([...list, { st: 'time', s: '07:00', et: 'time', e: '19:00' }]);
            });
            wrap.appendChild(add);
        }
        return wrap;
    }

    _build() {
        const zoneOptions = [{ value: '', label: '-' }, ...this._names('zoneNames').map(n => ({ value: n, label: n }))];
        const profileOptions = [
            { value: '', label: '-' },
            { value: OFF, label: this._t('(off)') },
            { value: TIME, label: this._t('Own times') },
            ...this._names('profileNames').map(n => ({ value: n, label: n })),
        ];

        const root = document.createElement('div');
        for (const item of this._items) {
            const d = item.data;
            const open = this._open.has(item.uid);
            const card = document.createElement('div');
            card.className = 'card';

            const head = document.createElement('div');
            head.className = 'head';
            head.addEventListener('click', () => {
                if (open) {
                    this._open.delete(item.uid);
                } else {
                    this._open.add(item.uid);
                }
                this._render(true);
            });
            const arrow = document.createElement('span');
            arrow.className = 'arrow';
            arrow.appendChild(icon(open ? 'collapse' : 'expand'));
            const title = document.createElement('span');
            title.className = d.zone ? 'title' : 'title empty';
            title.textContent = d.zone || this._t('(new zone)');
            const summary = document.createElement('span');
            summary.className = 'summary';
            summary.textContent = d.zone ? this._summary(d) : '';
            head.append(
                arrow,
                title,
                summary,
                iconButton('del', 'delete', this._t('Delete zone'), () => {
                    this._items = this._items.filter(i => i.uid !== item.uid);
                    this._open.delete(item.uid);
                    this._emit();
                }),
            );
            card.appendChild(head);

            if (open) {
                const body = document.createElement('div');
                body.className = 'body';
                body.append(
                    this._select(this._t('Zone'), d.zone, zoneOptions, v => this._update(item.uid, { zone: v })),
                    this._select(
                        this._t('Days'),
                        d.days || 'daily',
                        [
                            { value: 'daily', label: this._t('Daily') },
                            { value: 'split', label: this._t('Mon-Fri / Sat-Sun') },
                            { value: 'single', label: this._t('Each day separately') },
                        ],
                        v => this._update(item.uid, { days: v }),
                    ),
                );
                const prof = (label, field) => {
                    const sel = this._select(label, d[field], profileOptions, v => this._update(item.uid, { [field]: v }));
                    if (d[field] === TIME) {
                        sel.appendChild(this._timesEditor(item.uid, d, field));
                    }
                    return sel;
                };
                if (d.days === 'split') {
                    body.append(prof(this._t('Mon-Fri'), 'weekdays'), prof(this._t('Sat-Sun'), 'weekend'));
                } else if (d.days === 'single') {
                    for (const k of DAYS) {
                        body.append(prof(this._t(DAY_TEXT[k]), k));
                    }
                } else {
                    body.append(prof(this._t('Profile'), 'daily'));
                }
                card.appendChild(body);
            }
            root.appendChild(card);
        }

        const add = document.createElement('button');
        add.className = 'add';
        add.append(icon('add'), this._t('Add zone'));
        add.addEventListener('click', () => {
            const uid = ++this._uid;
            this._items = [...this._items, { uid, data: { zone: '', days: 'daily', daily: '' } }];
            this._open.add(uid);
            this._emit();
        });
        root.appendChild(add);
        return root;
    }
}

if (!customElements.get('holiday-lights-zones')) {
    customElements.define('holiday-lights-zones', HolidayLightsZones);
}
