'use strict';

const { startOfDay, dateKey, resolveWindows, DAY_KEYS } = require('./time');
const { planRandomWindow } = require('./random');
const { calendarMatches } = require('./calendar');

/**
 * @param {unknown} v value
 * @returns {boolean} truthy in ioBroker sense
 */
function isOn(v) {
    return v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
}

/**
 * Computes the desired zone states from the normalized config. Pure apart
 * from an internal cache for planned random windows.
 */
class Scheduler {
    /**
     * @param {object} cfg normalized config
     * @param {{latitude: number, longitude: number}|null} coords coordinates
     */
    constructor(cfg, coords) {
        this.cfg = cfg;
        this.coords = coords;
        this.randomCache = new Map();
    }

    /**
     * Effective weekday of a day for a zone, taking exceptions into account.
     *
     * @param {string} zoneId zone
     * @param {Date} day local midnight
     * @param {object} ctx context with stateValues and calendars
     * @returns {{day: number|'off', exception: string|null}} effective day
     */
    dayInfo(zoneId, day, ctx) {
        for (const ex of this.cfg.exceptions) {
            if (ex.zones.length && !ex.zones.includes(zoneId)) {
                continue;
            }
            if (this.exceptionActive(ex, day, ctx)) {
                return { day: ex.target, exception: ex.name };
            }
        }
        return { day: day.getDay(), exception: null };
    }

    /**
     * Whether an exception applies to a day. Datapoint exceptions use the
     * current value, calendar exceptions the events overlapping the day.
     *
     * @param {object} ex exception
     * @param {Date} day local midnight
     * @param {object} ctx context
     * @returns {boolean} active
     */
    exceptionActive(ex, day, ctx) {
        if (ex.source === 'state') {
            return isOn(ctx.stateValues.get(ex.sourceId));
        }
        const events = ctx.calendars.get(ex.sourceId);
        return Array.isArray(events) && calendarMatches(events, ex.keywords, day, startOfDay(day, 1));
    }

    /**
     * Most specific schedule row of a program/zone for a weekday.
     *
     * @param {string} programId program
     * @param {string} zoneId zone
     * @param {number} weekday 0 = Sunday
     * @returns {object|null} schedule row
     */
    scheduleFor(programId, zoneId, weekday) {
        let best = null;
        for (const row of this.cfg.schedules) {
            if (row.programId !== programId || row.zoneId !== zoneId || !row.days.includes(weekday)) {
                continue;
            }
            if (!best || row.rank > best.rank) {
                best = row;
            }
        }
        return best;
    }

    /**
     * On-intervals of a program/zone that belong to the given day.
     *
     * @param {string} programId program
     * @param {string} zoneId zone
     * @param {Date} day local midnight
     * @param {object} ctx context
     * @returns {Array<{start: number, end: number}>} intervals
     */
    intervals(programId, zoneId, day, ctx) {
        const info = this.dayInfo(zoneId, day, ctx);
        if (info.day === 'off') {
            return [];
        }
        const row = this.scheduleFor(programId, zoneId, info.day);
        if (!row) {
            return [];
        }
        if (!row.profileId) {
            return resolveWindows(row.windows, day, this.coords);
        }
        const profile = this.cfg.profiles.get(row.profileId);
        if (!profile) {
            return [];
        }
        if (profile.mode === 'fixed') {
            return resolveWindows(profile.windows, day, this.coords);
        }
        const out = [];
        profile.windows.forEach((w, idx) => {
            const nominal = resolveWindows([w], day, this.coords)[0];
            if (!nominal) {
                return;
            }
            const key = `${programId}|${zoneId}|${dateKey(day)}|${idx}|${profile.id}|${DAY_KEYS[info.day]}`;
            let plan = this.randomCache.get(key);
            if (!plan || plan.nominalStart !== nominal.start || plan.nominalEnd !== nominal.end) {
                plan = planRandomWindow(nominal, profile.random, key);
                plan.nominalStart = nominal.start;
                plan.nominalEnd = nominal.end;
                this.randomCache.set(key, plan);
            }
            out.push(...plan.events);
        });
        return out;
    }

    /**
     * Desired state of a zone at a point in time. The first active program
     * (config order) with a schedule for the zone wins. If none is active, the
     * zone is switched off - unless a covering program is paused because of
     * absence, then no command is sent (null).
     *
     * @param {object} zone zone
     * @param {number} now timestamp
     * @param {object} ctx context
     * @param {Map<string, {active: boolean, paused: boolean}>} programStatus program status
     * @returns {{desired: boolean|null, programId: string|null, intervals: Array, nextChange: number|null, covered: boolean}} result
     */
    evaluateZone(zone, now, ctx, programStatus) {
        const days = [startOfDay(now, -1), startOfDay(now, 0), startOfDay(now, 1)];
        let covered = false;
        let hold = false;
        for (const program of this.cfg.programs) {
            if (!this.cfg.schedules.some(r => r.programId === program.id && r.zoneId === zone.id)) {
                continue;
            }
            covered = true;
            const status = programStatus.get(program.id) || { active: false, paused: false };
            if (status.active) {
                const ints = days.flatMap(d => this.intervals(program.id, zone.id, d, ctx));
                const on = ints.some(i => i.start <= now && now < i.end);
                let nextChange = null;
                for (const i of ints) {
                    for (const t of [i.start, i.end]) {
                        if (t > now && (nextChange === null || t < nextChange)) {
                            nextChange = t;
                        }
                    }
                }
                return { desired: on, programId: program.id, intervals: ints, nextChange, covered };
            }
            if (status.paused) {
                hold = true;
            }
        }
        return {
            desired: covered && !hold ? false : null,
            programId: null,
            intervals: [],
            nextChange: null,
            covered,
        };
    }

    /**
     * Removes cached random plans older than two days.
     *
     * @param {number} now timestamp
     */
    prune(now) {
        const limit = dateKey(startOfDay(now, -2));
        for (const key of this.randomCache.keys()) {
            if (key.split('|')[2] < limit) {
                this.randomCache.delete(key);
            }
        }
    }
}

module.exports = { Scheduler, isOn };
