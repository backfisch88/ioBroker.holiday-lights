'use strict';

const { parseWindows, parseToken, parseClock, parseSeasonDate, DAY_KEYS } = require('./time');
const { normalizeRandomParams } = require('./random');

const DAY_GROUPS = {
    daily: { days: [0, 1, 2, 3, 4, 5, 6], rank: 0 },
    weekdays: { days: [1, 2, 3, 4, 5], rank: 1 },
    weekend: { days: [0, 6], rank: 1 },
};
DAY_KEYS.forEach((key, idx) => (DAY_GROUPS[key] = { days: [idx], rank: 2 }));

const MAX_WINDOWS = 6;
const MAX_ZONES = 12;
const MAX_DATAPOINTS = 8;
/** Value of the profile drop-down meaning "off on this day". */
const OFF = '__off__';
/** Value of the profile drop-down meaning "own time windows". */
const TIME = '__time__';
/** Value of the function drop-down meaning "create a new function". */
const NEW_ENUM = '__new__';
const SLOT_DAYS = { Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat', Sun: 'sun' };

/**
 * Converts a display name into a stable object id part.
 *
 * @param {string} name display name
 * @returns {string} id
 */
function toId(name) {
    return String(name || '')
        .trim()
        .toLowerCase()
        .replace(/ä/g, 'ae')
        .replace(/ö/g, 'oe')
        .replace(/ü/g, 'ue')
        .replace(/ß/g, 'ss')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

/**
 * @param {unknown} v value
 * @param {number} def default
 * @param {number} min minimum
 * @param {number} max maximum
 * @returns {number} bounded number
 */
function bounded(v, def, min, max) {
    const n = Number(v);
    if (v === '' || v === null || v === undefined || !Number.isFinite(n)) {
        return def;
    }
    return Math.min(max, Math.max(min, n));
}

/**
 * @param {unknown} v list or comma separated string
 * @returns {string[]} list
 */
function toList(v) {
    if (Array.isArray(v)) {
        return v.map(s => String(s).trim()).filter(Boolean);
    }
    return String(v || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
}

/**
 * Builds one window boundary from the admin fields (type + time or offset).
 *
 * @param {object} raw profile row
 * @param {string} key e.g. "w1Start"
 * @returns {object} parsed token
 */
function windowToken(raw, key) {
    const type = raw[`${key}Type`] || 'time';
    if (type === 'time') {
        if (!raw[key]) {
            throw new Error(`${key}: time missing`);
        }
        return parseToken(raw[key]);
    }
    const offset = Math.round(bounded(raw[`${key}Offset`], 0, -720, 720));
    return parseToken(`${type}${offset < 0 ? '-' : '+'}${Math.abs(offset)}`);
}

/**
 * Time windows of a profile: numbered fields (admin) or legacy text.
 *
 * @param {object} raw profile row
 * @returns {Array<{start: object, end: object}>} windows
 */
function profileWindows(raw) {
    if (!('w1StartType' in raw) && typeof raw.windows === 'string') {
        return parseWindows(raw.windows);
    }
    const windows = [];
    for (let i = 1; i <= MAX_WINDOWS; i++) {
        if (!raw[`w${i}StartType`]) {
            break;
        }
        windows.push({ start: windowToken(raw, `w${i}Start`), end: windowToken(raw, `w${i}End`) });
    }
    return windows;
}

/**
 * Season boundary from the admin selects or legacy text.
 *
 * @param {object} raw program row
 * @param {'Start'|'End'} which boundary
 * @returns {null | ((year: number) => Date)} resolver
 */
function seasonBoundary(raw, which) {
    const type = raw[`season${which}Type`];
    const day = raw[`season${which}Day`];
    const month = raw[`season${which}Month`];
    if (type === 'advent1') {
        return parseSeasonDate('advent1');
    }
    if (day && month) {
        return parseSeasonDate(`${day}.${month}`);
    }
    return parseSeasonDate(raw[`season${which}`]);
}

/**
 * Datapoints of a zone: list `dps` (admin), legacy fields dp1..dp8.
 *
 * @param {object} raw zone row
 * @returns {string[]} ids
 */
function datapointList(raw) {
    const list = Array.isArray(raw.dps)
        ? raw.dps
        : raw.dps && typeof raw.dps === 'object'
          ? Object.values(raw.dps)
          : [];
    for (let i = 1; i <= MAX_DATAPOINTS; i++) {
        list.push(raw[`dp${i}`]);
    }
    return list.map(id => String(id || '').trim()).filter((id, i, all) => id && all.indexOf(id) === i);
}

/**
 * @param {object} raw zone row
 * @returns {string} display name of a new function
 */
function enumName(raw) {
    return String(raw.func && typeof raw.func === 'object' ? raw.func.name || '' : raw.enumName || '').trim();
}

/**
 * Function (enum) of a zone: an id, or a new function created from `enumName`.
 *
 * @param {object} raw zone row
 * @returns {string} enum id or ''
 */
function enumId(raw) {
    const id = String(raw.func && typeof raw.func === 'object' ? raw.func.id || '' : raw.enumId || '').trim();
    if (id !== NEW_ENUM) {
        return id;
    }
    const name = toId(enumName(raw));
    return name ? `enum.functions.${name}` : '';
}

/**
 * Own time windows of the admin ({st, s, so, et, e, eo}) as window text.
 *
 * @param {unknown} list windows
 * @returns {string} text like "07:00-sunset-30"
 */
function timesText(list) {
    const side = (type, time, offset) => {
        if (!type || type === 'time') {
            return String(time || '').trim();
        }
        const o = Math.round(bounded(offset, 0, -720, 720));
        return o ? `${type}${o < 0 ? '-' : '+'}${Math.abs(o)}` : type;
    };
    const items = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.values(list) : [];
    return items
        .filter(Boolean)
        .map(w => `${side(w.st, w.s, w.so)}-${side(w.et, w.e, w.eo)}`)
        .join(', ');
}

/**
 * Zone entries of a program written as flat fields (z1Zone, z1Days, ... of 0.2.x).
 *
 * @param {object} raw program row
 * @returns {object[]} entries {zone, days, daily, weekdays, weekend, mon..sun}
 */
function flatSlots(raw) {
    const entries = [];
    for (let n = 1; n <= MAX_ZONES; n++) {
        const p = `z${n}`;
        if (!raw[`${p}Zone`]) {
            continue;
        }
        const entry = {
            zone: raw[`${p}Zone`],
            days: raw[`${p}Days`] || 'daily',
            daily: raw[`${p}Daily`] || '',
            weekdays: raw[`${p}Weekdays`] || '',
            weekend: raw[`${p}Weekend`] || '',
        };
        for (const [key, day] of Object.entries(SLOT_DAYS)) {
            entry[day] = raw[`${p}${key}`] || '';
        }
        entries.push(entry);
    }
    return entries;
}

/**
 * Converts the zones of a program into schedule rows (legacy schedule format).
 *
 * @param {object} raw program row
 * @returns {object[]} rows {program, zone, days, profile, times}
 */
function programSlots(raw) {
    const rows = [];
    // a merge of the config by tools can turn the array into {"0": ...}
    const list = Array.isArray(raw.zones)
        ? raw.zones
        : raw.zones && typeof raw.zones === 'object'
          ? Object.values(raw.zones)
          : flatSlots(raw);
    for (const entry of list) {
        if (!entry || !entry.zone) {
            continue;
        }
        const mode = entry.days || 'daily';
        const entries =
            mode === 'split'
                ? [
                      ['weekdays', entry.weekdays],
                      ['weekend', entry.weekend],
                  ]
                : mode === 'single'
                  ? Object.values(SLOT_DAYS).map(day => [day, entry[day]])
                  : [['daily', entry.daily]];
        for (const [days, profile] of entries) {
            if (!profile) {
                continue;
            }
            if (profile === TIME) {
                rows.push({
                    program: raw.name,
                    zone: entry.zone,
                    days,
                    profile: '',
                    times: timesText(entry[`${days}Times`]),
                });
            } else {
                rows.push({
                    program: raw.name,
                    zone: entry.zone,
                    days,
                    profile: profile === OFF ? '' : profile,
                    times: '',
                });
            }
        }
    }
    return rows;
}

/**
 * Validates and normalizes the native configuration. Invalid entries are
 * skipped and reported in `errors`, so a broken row never stops the adapter.
 *
 * @param {object} native adapter native config
 * @returns {object} normalized config
 */
function normalizeConfig(native) {
    const n = native || {};
    const errors = [];

    // Zones
    const zones = [];
    const zoneIds = new Set();
    const disabled = new Set();
    for (const raw of Array.isArray(n.zones) ? n.zones : []) {
        if (raw && raw.enabled === false) {
            disabled.add(`zone:${toId(raw.name)}`);
        }
        if (!raw || raw.enabled === false) {
            continue;
        }
        const id = toId(raw.name);
        if (!id) {
            errors.push('Zone without name ignored');
            continue;
        }
        if (zoneIds.has(id)) {
            errors.push(`Duplicate zone "${raw.name}" ignored`);
            continue;
        }
        let extendUntil = null;
        try {
            extendUntil = parseClock(raw.extendUntil);
        } catch (e) {
            errors.push(`Zone "${raw.name}": ${e.message}`);
        }
        zoneIds.add(id);
        zones.push({
            id,
            name: String(raw.name).trim(),
            enumId: enumId(raw),
            enumName: enumName(raw),
            stateIds: datapointList(raw),
            extendState: String(raw.extendState || '').trim(),
            extendMinutes: bounded(raw.extendMinutes, 2, 0, 1440),
            extendMode: raw.extendMode === 'anytime' ? 'anytime' : 'atEnd',
            extendUntil,
        });
    }
    const zoneById = new Map(zones.map(z => [z.id, z]));

    // Direct target datapoints
    for (const raw of Array.isArray(n.targets) ? n.targets : []) {
        if (!raw || raw.enabled === false) {
            continue;
        }
        const zone = zoneById.get(toId(raw.zone));
        const stateId = String(raw.stateId || '').trim();
        if (!stateId) {
            continue;
        }
        if (!zone) {
            if (disabled.has(`zone:${toId(raw.zone)}`)) {
                continue;
            }
            errors.push(`Datapoint ${stateId}: unknown zone "${raw.zone}"`);
            continue;
        }
        if (!zone.stateIds.includes(stateId)) {
            zone.stateIds.push(stateId);
        }
    }

    // Profiles
    const profiles = new Map();
    for (const raw of Array.isArray(n.profiles) ? n.profiles : []) {
        if (!raw) {
            continue;
        }
        const id = toId(raw.name);
        if (!id) {
            continue;
        }
        if (profiles.has(id)) {
            errors.push(`Duplicate profile "${raw.name}" ignored`);
            continue;
        }
        try {
            profiles.set(id, {
                id,
                name: String(raw.name).trim(),
                mode: raw.mode === 'random' ? 'random' : 'fixed',
                windows: profileWindows(raw),
                random: normalizeRandomParams(raw),
            });
        } catch (e) {
            errors.push(`Profile "${raw.name}": ${e.message}`);
        }
    }

    // Programs (order = priority)
    const programs = [];
    const programIds = new Set();
    for (const raw of Array.isArray(n.programs) ? n.programs : []) {
        if (raw && raw.enabled === false) {
            disabled.add(`program:${toId(raw.name)}`);
        }
        if (!raw || raw.enabled === false) {
            continue;
        }
        const id = toId(raw.name);
        if (!id || programIds.has(id)) {
            errors.push(`Program "${raw && raw.name}" ignored (empty or duplicate name)`);
            continue;
        }
        let seasonStart = null;
        let seasonEnd = null;
        try {
            seasonStart = seasonBoundary(raw, 'Start');
            seasonEnd = seasonBoundary(raw, 'End');
        } catch (e) {
            errors.push(`Program "${raw.name}": ${e.message}`);
        }
        programIds.add(id);
        programs.push({
            id,
            name: String(raw.name).trim(),
            activation: ['season', 'state'].includes(raw.activation) ? raw.activation : 'always',
            seasonStart,
            seasonEnd,
            activationState: String(raw.activationState || '').trim(),
            presenceMode: ['present', 'absent'].includes(raw.presenceMode) ? raw.presenceMode : 'always',
            absenceAction: raw.absenceAction === 'pause' ? 'pause' : 'off',
            absenceDelay: bounded(raw.absenceDelay, 0, 0, 1440),
        });
    }

    // Schedules: zone slots of the programs, plus the legacy schedule table
    const scheduleRows = [];
    for (const raw of Array.isArray(n.programs) ? n.programs : []) {
        if (raw && raw.enabled !== false) {
            scheduleRows.push(...programSlots(raw));
        }
    }
    if (Array.isArray(n.schedules)) {
        scheduleRows.push(...n.schedules);
    }
    const schedules = [];
    for (const raw of scheduleRows) {
        if (!raw || raw.enabled === false) {
            continue;
        }
        const programId = toId(raw.program);
        const zoneId = toId(raw.zone);
        const label = `Program "${raw.program}", zone "${raw.zone}"`;
        if (disabled.has(`program:${programId}`) || disabled.has(`zone:${zoneId}`)) {
            continue;
        }
        if (!programIds.has(programId)) {
            errors.push(`${label}: unknown program`);
            continue;
        }
        if (!zoneById.has(zoneId)) {
            errors.push(`${label}: unknown zone`);
            continue;
        }
        const group = DAY_GROUPS[raw.days] || DAY_GROUPS.daily;
        const profileId = toId(raw.profile);
        let windows = null;
        if (profileId) {
            if (!profiles.has(profileId)) {
                errors.push(`${label}: unknown profile "${raw.profile}"`);
                continue;
            }
        } else {
            try {
                windows = parseWindows(raw.times);
            } catch (e) {
                errors.push(`${label}: ${e.message}`);
                continue;
            }
        }
        schedules.push({
            programId,
            zoneId,
            days: group.days,
            rank: group.rank,
            profileId: profileId || null,
            windows,
        });
    }

    // Exceptions (order = priority)
    const exceptions = [];
    for (const raw of Array.isArray(n.exceptions) ? n.exceptions : []) {
        if (!raw || raw.enabled === false) {
            continue;
        }
        const sourceId = String(raw.sourceId || '').trim();
        if (!sourceId) {
            continue;
        }
        const target = raw.target === 'off' ? 'off' : DAY_KEYS.indexOf(raw.target);
        if (target === -1) {
            errors.push(`Exception "${raw.name}": invalid target day`);
            continue;
        }
        exceptions.push({
            name: String(raw.name || sourceId).trim(),
            source: raw.source === 'calendar' ? 'calendar' : 'state',
            sourceId,
            keywords: toList(raw.keywords),
            target,
            zones: toList(raw.zones).map(toId),
        });
    }

    return {
        presenceState: String(n.presenceState || '').trim(),
        zones,
        profiles,
        programs,
        schedules,
        exceptions,
        errors,
    };
}

module.exports = {
    TIME,
    NEW_ENUM,
    timesText,
    MAX_DATAPOINTS,
    normalizeConfig,
    toId,
    toList,
    DAY_GROUPS,
    OFF,
    MAX_ZONES,
    SLOT_DAYS,
    flatSlots,
};
