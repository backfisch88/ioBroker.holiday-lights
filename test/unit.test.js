'use strict';

const assert = require('node:assert');
const time = require('../lib/time');
const { planRandomWindow, normalizeRandomParams } = require('../lib/random');
const { normalizeConfig, toId, OFF, TIME, timesText } = require('../lib/config');
const { Scheduler } = require('../lib/scheduler');
const { applyExtension } = require('../lib/extension');
const { parseIcalTable, calendarMatches } = require('../lib/calendar');

const MIN = 60 * 1000;
const at = (y, mo, d, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
const COORDS = { latitude: 50.02, longitude: 8.69 };

const win = (from, to) => ({ StartType: 'time', Start: from, EndType: 'time', End: to });
/**
 * @param {...Array} windows window definitions
 * @returns {object} admin fields w1StartType, w1Start, ...
 */
function windowFields(...windows) {
    const out = {};
    windows.forEach((w, i) => Object.entries(w).forEach(([k, v]) => (out[`w${i + 1}${k}`] = v)));
    return out;
}

// Henrik's setup as test fixture (admin format since 0.2.0)
const NATIVE = {
    presenceState: 'presence.present',
    zones: [
        {
            enabled: true,
            name: 'Baum',
            dps: ['plug.baum'],
            extendState: 'tv.active',
            extendMinutes: 2,
            extendMode: 'atEnd',
        },
        { enabled: true, name: 'Flur' },
        { enabled: true, name: 'Kayo' },
        { enabled: true, name: 'Alex' },
    ],
    targets: [],
    profiles: [
        { name: 'Kita-Tag', mode: 'fixed', ...windowFields(win('07:00:00', '07:30:00'), win('13:00:00', '19:00:00')) },
        { name: 'Frei', mode: 'fixed', ...windowFields(win('07:00:00', '19:00:00')) },
        {
            name: 'Tagsüber',
            mode: 'fixed',
            ...windowFields({ StartType: 'sunrise', StartOffset: 0, EndType: 'sunset', EndOffset: 0 }),
        },
        { name: 'Baum', mode: 'fixed', ...windowFields(win('07:00:00', '22:00:00')) },
        { name: 'Abends', mode: 'fixed', ...windowFields(win('18:00:00', '23:00:00')) },
    ],
    programs: [
        {
            enabled: true,
            name: 'Urlaub',
            activation: 'state',
            activationState: 'vacation',
            presenceMode: 'absent',
            zones: [{ zone: 'Kayo', days: 'daily', daily: 'Abends' }],
        },
        {
            enabled: true,
            name: 'Weihnachten',
            activation: 'season',
            seasonStartType: 'advent1',
            seasonEndDay: 6,
            seasonEndMonth: 1,
            presenceMode: 'present',
            absenceAction: 'pause',
            zones: [
                { zone: 'Baum', days: 'daily', daily: 'Baum' },
                { zone: 'Flur', days: 'daily', daily: 'Tagsüber' },
                { zone: 'Kayo', days: 'daily', daily: 'Frei' },
                { zone: 'Alex', days: 'split', weekdays: 'Kita-Tag', weekend: 'Frei' },
            ],
        },
    ],
    exceptions: [
        {
            enabled: true,
            name: 'Kita-Urlaub',
            source: 'calendar',
            sourceId: 'ical.3.data.table',
            keywords: 'Schließzeit, Kita am Lachengraben',
            target: 'sat',
            zones: [],
        },
        { enabled: true, name: 'Alex krank', source: 'state', sourceId: 'sick', target: 'sat', zones: ['Alex'] },
    ],
};

/**
 * @param {object} [o] overrides
 * @returns {object} context
 */
function ctxWith(o = {}) {
    return {
        stateValues: new Map(Object.entries(o.states || {})),
        calendars: new Map([['ical.3.data.table', o.events || []]]),
    };
}

describe('time', () => {
    it('parses window lists including astro offsets', () => {
        const w = time.parseWindows('07:00-10:00, 13:00-19:00');
        assert.strictEqual(w.length, 2);
        assert.deepStrictEqual(w[0].start, { type: 'clock', minutes: 420 });
        const a = time.parseWindows('sunset-30-22:00');
        assert.deepStrictEqual(a[0].start, { type: 'astro', name: 'sunset', offset: -30 });
        assert.deepStrictEqual(a[0].end, { type: 'clock', minutes: 1320 });
        const b = time.parseWindows('sunrise-sunset+15');
        assert.deepStrictEqual(b[0].end, { type: 'astro', name: 'sunset', offset: 15 });
        assert.strictEqual(time.parseWindows('7-10')[0].end.minutes, 600);
        assert.throws(() => time.parseWindows('07:00'));
        assert.throws(() => time.parseWindows('moonrise-22:00'));
    });

    it('resolves windows across midnight', () => {
        const day = time.startOfDay(at(2026, 12, 1));
        const [i] = time.resolveWindows(time.parseWindows('22:00-01:00'), day, null);
        assert.strictEqual(i.start, at(2026, 12, 1, 22));
        assert.strictEqual(i.end, at(2026, 12, 2, 1));
    });

    it('computes the first Sunday of Advent', () => {
        assert.strictEqual(time.firstAdvent(2026).getTime(), at(2026, 11, 29));
        assert.strictEqual(time.firstAdvent(2027).getTime(), at(2027, 11, 28));
    });

    it('handles seasons wrapping the year end', () => {
        const s = time.parseSeasonDate('advent1');
        const e = time.parseSeasonDate('06.01');
        assert.strictEqual(time.inSeason(at(2026, 12, 1, 12), s, e), true);
        assert.strictEqual(time.inSeason(at(2027, 1, 6, 23), s, e), true);
        assert.strictEqual(time.inSeason(at(2027, 1, 7, 0, 1), s, e), false);
        assert.strictEqual(time.inSeason(at(2026, 11, 28, 12), s, e), false);
        assert.strictEqual(time.inSeason(at(2026, 6, 1), null, null), true);
    });
});

describe('random', () => {
    const win = { start: at(2026, 12, 1, 10), end: at(2026, 12, 1, 16) };
    const params = normalizeRandomParams({
        jitter: 20,
        gapMin: 10,
        gapMax: 30,
        probability: 70,
        onMin: 10,
        onMax: 500,
        countMin: 1,
        countMax: 10,
    });

    it('is deterministic per seed and respects all bounds', () => {
        for (let i = 0; i < 200; i++) {
            const plan = planRandomWindow(win, params, `seed${i}`);
            assert.deepStrictEqual(plan, planRandomWindow(win, params, `seed${i}`));
            assert.ok(Math.abs(plan.start - win.start) <= 20 * MIN);
            assert.ok(Math.abs(plan.end - win.end) <= 20 * MIN);
            assert.ok(plan.events.length >= 1 && plan.events.length <= 10);
            let last = 0;
            for (const ev of plan.events) {
                assert.ok(ev.start >= plan.start && ev.end <= plan.end);
                assert.ok(ev.end - ev.start <= 500 * 1000);
                assert.ok(ev.start >= last + 10 * MIN || last === 0);
                last = ev.end;
            }
        }
    });

    it('forces the minimum count even with probability 0', () => {
        const p = normalizeRandomParams({ ...params, probability: 0, countMin: 2, countMax: 5 });
        for (let i = 0; i < 50; i++) {
            assert.strictEqual(planRandomWindow(win, p, `x${i}`).events.length, 2);
        }
    });

    it('stops at the maximum count', () => {
        const p = normalizeRandomParams({ ...params, probability: 100, countMax: 3 });
        assert.strictEqual(planRandomWindow(win, p, 'max').events.length, 3);
    });
});

describe('config', () => {
    it('reads time windows from the admin fields', () => {
        const cfg = normalizeConfig(NATIVE);
        assert.deepStrictEqual(cfg.errors, []);
        const kita = cfg.profiles.get('kita_tag');
        assert.strictEqual(kita.windows.length, 2);
        assert.deepStrictEqual(kita.windows[1].end, { type: 'clock', minutes: 19 * 60 });
        const sim = normalizeConfig({
            profiles: [
                {
                    name: 'Sim',
                    mode: 'random',
                    ...windowFields({ StartType: 'sunset', StartOffset: -30, EndType: 'time', End: '23:00:00' }),
                    w2StartType: '',
                    w2Start: '10:00:00',
                },
            ],
        }).profiles.get('sim');
        assert.strictEqual(sim.windows.length, 1);
        assert.deepStrictEqual(sim.windows[0].start, { type: 'astro', name: 'sunset', offset: -30 });
        const broken = normalizeConfig({ profiles: [{ name: 'X', w1StartType: 'time', w1EndType: 'time' }] });
        assert.strictEqual(broken.errors.length, 1);
    });

    it('builds schedules from the zone slots of a program', () => {
        const cfg = normalizeConfig(NATIVE);
        const alex = cfg.schedules.filter(r => r.zoneId === 'alex');
        assert.deepStrictEqual(
            alex.map(r => [r.profileId, r.days.join(''), r.rank]),
            [
                ['kita_tag', '12345', 1],
                ['frei', '06', 1],
            ],
        );
        const off = normalizeConfig({
            zones: [{ name: 'A' }],
            profiles: [{ name: 'P', ...windowFields(win('07:00:00', '08:00:00')) }],
            programs: [
                // empty slots are skipped
                {
                    name: 'Prog',
                    zones: [
                        { zone: '', daily: 'P' },
                        { zone: 'A', daily: 'P' },
                    ],
                },
                { name: 'Single', zones: [{ zone: 'A', days: 'single', mon: 'P', sun: OFF }] },
            ],
        });
        assert.deepStrictEqual(off.errors, []);
        assert.deepStrictEqual(
            off.schedules.map(r => [r.programId, r.days.join(''), r.profileId, r.windows && r.windows.length]),
            [
                ['prog', '0123456', 'p', null],
                ['single', '1', 'p', null],
                ['single', '0', null, 0],
            ],
        );
    });

    it('reads the season from the selects', () => {
        const cfg = normalizeConfig(NATIVE);
        const xmas = cfg.programs.find(p => p.id === 'weihnachten');
        assert.strictEqual(time.inSeason(at(2026, 11, 29, 8), xmas.seasonStart, xmas.seasonEnd), true);
        assert.strictEqual(time.inSeason(at(2027, 1, 7, 8), xmas.seasonStart, xmas.seasonEnd), false);
        const dated = normalizeConfig({
            programs: [{ name: 'P', seasonStartType: 'date', seasonStartDay: 1, seasonStartMonth: 12 }],
        }).programs[0];
        assert.strictEqual(dated.seasonStart(2026).getTime(), at(2026, 12, 1));
    });

    it('normalizes names to ids', () => {
        assert.strictEqual(toId('Tagsüber Flur'), 'tagsueber_flur');
        assert.strictEqual(toId(' Weihnachten! '), 'weihnachten');
    });

    it('reports invalid rows without failing', () => {
        const cfg = normalizeConfig({
            zones: [{ name: 'A' }, { name: 'a' }],
        });
        assert.strictEqual(cfg.zones.length, 1);
        assert.strictEqual(cfg.errors.length, 1);
    });
});

describe('foreign state options', () => {
    it('accepts unconfirmed values only when switched on', () => {
        assert.strictEqual(normalizeConfig({}).acceptUnacknowledged, false);
        assert.strictEqual(normalizeConfig({ acceptUnacknowledged: true }).acceptUnacknowledged, true);
    });

    it('lists disabled zones and programs so that their objects are kept', () => {
        const c = normalizeConfig({
            zones: [{ name: 'Tree', enabled: false }, { name: 'Porch' }],
            programs: [{ name: 'Old', enabled: false }],
        });
        assert.deepStrictEqual(c.disabledIds.sort(), ['program:old', 'zone:tree']);
        assert.deepStrictEqual(
            c.zones.map(z => z.id),
            ['porch'],
        );
    });
});

describe('datapoints, functions and own times', () => {
    it('reads the datapoint list and the function id', () => {
        const z = normalizeConfig({
            zones: [
                { name: 'A', dps: ['a.b', ' a.b ', 'c.d', ''], func: { id: 'enum.functions.tree' } },
                { name: 'B', dps: { 0: 'x.y' } },
                { name: 'C', func: { id: '' } },
            ],
        }).zones;
        assert.deepStrictEqual(z[0].stateIds, ['a.b', 'c.d']);
        assert.strictEqual(z[0].enumId, 'enum.functions.tree');
        assert.deepStrictEqual(z[1].stateIds, ['x.y']);
        assert.strictEqual(z[1].enumId, '');
        assert.strictEqual(z[2].enumId, '');
    });

    it('uses own time windows of a zone instead of a profile', () => {
        const cfg = normalizeConfig({
            zones: [{ name: 'A' }],
            programs: [
                {
                    name: 'P',
                    zones: [
                        {
                            zone: 'A',
                            days: 'split',
                            weekdays: TIME,
                            weekdaysTimes: [
                                { st: 'time', s: '07:00', et: 'time', e: '07:30' },
                                { st: 'sunset', so: -30, et: 'time', e: '22:00' },
                            ],
                            weekend: TIME,
                            weekendTimes: [{ st: 'sunrise', so: 0, et: 'sunset', eo: 15 }],
                        },
                    ],
                },
            ],
        });
        assert.deepStrictEqual(cfg.errors, []);
        assert.deepStrictEqual(
            cfg.schedules.map(r => [r.days.join(''), r.windows.length]),
            [
                ['12345', 2],
                ['06', 1],
            ],
        );
        assert.deepStrictEqual(cfg.schedules[0].windows[1].start, { type: 'astro', name: 'sunset', offset: -30 });
        assert.strictEqual(timesText([{ st: 'time', s: '07:00', et: 'dusk', eo: 0 }]), '07:00-dusk');
        // no window set: reported, not switched on
        assert.strictEqual(
            normalizeConfig({ zones: [{ name: 'A' }], programs: [{ name: 'P', zones: [{ zone: 'A', daily: TIME }] }] })
                .schedules.length,
            1,
        );
    });
});

describe('scheduler (Henrik setup)', () => {
    const cfg = normalizeConfig(NATIVE);
    const sched = new Scheduler(cfg, COORDS);
    const zone = id => cfg.zones.find(z => z.id === id);
    const xmasActive = new Map([
        ['weihnachten', { active: true, paused: false }],
        ['urlaub', { active: false, paused: false }],
    ]);

    it('has no configuration errors', () => {
        assert.deepStrictEqual(cfg.errors, []);
    });

    it('interrupts Alex on kita days', () => {
        // Tue 2026-12-01
        assert.strictEqual(
            sched.evaluateZone(zone('alex'), at(2026, 12, 1, 7, 15), ctxWith(), xmasActive).desired,
            true,
        );
        assert.strictEqual(sched.evaluateZone(zone('alex'), at(2026, 12, 1, 10), ctxWith(), xmasActive).desired, false);
        assert.strictEqual(sched.evaluateZone(zone('alex'), at(2026, 12, 1, 14), ctxWith(), xmasActive).desired, true);
        assert.strictEqual(sched.evaluateZone(zone('kayo'), at(2026, 12, 1, 10), ctxWith(), xmasActive).desired, true);
    });

    it('treats the day like Saturday on weekends, kita closure or sickness', () => {
        assert.strictEqual(sched.evaluateZone(zone('alex'), at(2026, 12, 5, 10), ctxWith(), xmasActive).desired, true);
        const events = parseIcalTable(
            JSON.stringify([
                {
                    event: 'Schließzeit Kita am Lachengraben',
                    _date: new Date(at(2026, 11, 30)).toISOString(),
                    _end: new Date(at(2026, 12, 3)).toISOString(),
                },
            ]),
        );
        assert.strictEqual(
            sched.evaluateZone(zone('alex'), at(2026, 12, 1, 10), ctxWith({ events }), xmasActive).desired,
            true,
        );
        const sick = ctxWith({ states: { sick: true } });
        assert.strictEqual(sched.evaluateZone(zone('alex'), at(2026, 12, 1, 10), sick, xmasActive).desired, true);
        assert.strictEqual(sched.dayInfo('kayo', time.startOfDay(at(2026, 12, 1)), sick).day, 2);
    });

    it('switches the hallway by daylight', () => {
        assert.strictEqual(sched.evaluateZone(zone('flur'), at(2026, 12, 1, 12), ctxWith(), xmasActive).desired, true);
        assert.strictEqual(sched.evaluateZone(zone('flur'), at(2026, 12, 1, 20), ctxWith(), xmasActive).desired, false);
    });

    it('uses program priority and absence pause', () => {
        const both = new Map([
            ['weihnachten', { active: false, paused: true }],
            ['urlaub', { active: true, paused: false }],
        ]);
        const kayo = sched.evaluateZone(zone('kayo'), at(2026, 12, 1, 19), ctxWith(), both);
        assert.strictEqual(kayo.programId, 'urlaub');
        assert.strictEqual(kayo.desired, true);
        const alex = sched.evaluateZone(zone('alex'), at(2026, 12, 1, 19), ctxWith(), both);
        assert.strictEqual(alex.desired, null);
        const off = new Map([['weihnachten', { active: false, paused: false }]]);
        assert.strictEqual(sched.evaluateZone(zone('alex'), at(2026, 12, 1, 19), ctxWith(), off).desired, false);
    });

    it('reports the next change', () => {
        const r = sched.evaluateZone(zone('alex'), at(2026, 12, 1, 10), ctxWith(), xmasActive);
        assert.strictEqual(r.nextChange, at(2026, 12, 1, 13));
    });
});

describe('extension (TV)', () => {
    const base = {
        extendState: 'tv',
        extendMinutes: 2,
        extendMode: 'atEnd',
        extendUntil: null,
    };
    const intervals = [
        { start: at(2026, 12, 1, 7), end: at(2026, 12, 1, 22) },
        { start: at(2026, 12, 2, 7), end: at(2026, 12, 2, 22) },
    ];
    const step = (zone, ext, now, trigger) => applyExtension(zone, ext, { now, scheduleOn: false, intervals, trigger });

    it('keeps the tree on while the TV runs and switches off after the run-on', () => {
        let r = step(base, null, at(2026, 12, 1, 22, 30), { on: true, lc: at(2026, 12, 1, 21) });
        assert.strictEqual(r.on, true);
        assert.strictEqual(r.started, true);
        r = step(base, r.ext, at(2026, 12, 1, 22, 41), { on: false, lc: at(2026, 12, 1, 22, 40) });
        assert.strictEqual(r.on, true);
        assert.strictEqual(r.nextCheck, at(2026, 12, 1, 22, 42));
        r = step(base, r.ext, at(2026, 12, 1, 22, 42), { on: false, lc: at(2026, 12, 1, 22, 40) });
        assert.strictEqual(r.on, false);
        assert.strictEqual(r.ended, true);
        r = step(base, r.ext, at(2026, 12, 1, 22, 50), { on: true, lc: at(2026, 12, 1, 22, 50) });
        assert.strictEqual(r.on, false);
    });

    it('does not extend when the TV was off at window end (mode atEnd)', () => {
        const r = step(base, null, at(2026, 12, 1, 22, 30), { on: true, lc: at(2026, 12, 1, 22, 20) });
        assert.strictEqual(r.on, false);
    });

    it('survives a restart during the run-on', () => {
        const r = step(base, null, at(2026, 12, 1, 22, 1), { on: false, lc: at(2026, 12, 1, 22, 0, 30) });
        assert.strictEqual(r.on, true);
    });

    it('switches on again later in mode anytime, limited by extendUntil', () => {
        const zone = { ...base, extendMode: 'anytime', extendUntil: 60 };
        let r = step(zone, null, at(2026, 12, 1, 23), { on: true, lc: at(2026, 12, 1, 22, 50) });
        assert.strictEqual(r.on, true);
        r = step(zone, r.ext, at(2026, 12, 2, 1, 0), { on: true, lc: at(2026, 12, 1, 22, 50) });
        assert.strictEqual(r.on, false);
    });
});

describe('calendar', () => {
    it('matches keywords normalized and by day overlap', () => {
        const events = parseIcalTable([
            {
                event: 'Schließzeit Kita am Lachengraben',
                _date: new Date(at(2026, 12, 24)).toISOString(),
                _end: new Date(at(2026, 12, 25)).toISOString(),
            },
        ]);
        const kw = ['schliesszeit', 'Kita am Lachengraben'];
        assert.strictEqual(calendarMatches(events, kw, new Date(at(2026, 12, 24)), new Date(at(2026, 12, 25))), true);
        assert.strictEqual(calendarMatches(events, kw, new Date(at(2026, 12, 25)), new Date(at(2026, 12, 26))), false);
        assert.strictEqual(
            calendarMatches(events, ['Urlaub'], new Date(at(2026, 12, 24)), new Date(at(2026, 12, 25))),
            false,
        );
    });
});
