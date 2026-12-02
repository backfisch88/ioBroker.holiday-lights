'use strict';

const SunCalc = require('suncalc');

const MINUTE = 60 * 1000;
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// SunCalc event names (lower case) -> SunCalc key
const ASTRO_NAMES = {
    sunrise: 'sunrise',
    sunriseend: 'sunriseEnd',
    goldenhourend: 'goldenHourEnd',
    solarnoon: 'solarNoon',
    goldenhour: 'goldenHour',
    sunsetstart: 'sunsetStart',
    sunset: 'sunset',
    dusk: 'dusk',
    nauticaldusk: 'nauticalDusk',
    night: 'night',
    nadir: 'nadir',
    nightend: 'nightEnd',
    nauticaldawn: 'nauticalDawn',
    dawn: 'dawn',
};

const TOKEN = '(\\d{1,2}(?::\\d{2}){0,2}|[a-zA-Z]+(?:\\s*[+-]\\s*\\d+)?)';
const WINDOW_RE = new RegExp(`^\\s*${TOKEN}\\s*-\\s*${TOKEN}\\s*$`);

/**
 * Parses a single time token like "07:30", "7", "sunset", "sunset+30", "sunrise - 15".
 *
 * @param {string} text token
 * @returns {{type: 'clock', minutes: number} | {type: 'astro', name: string, offset: number}} parsed token
 */
function parseToken(text) {
    const t = String(text).trim();
    let m = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?$/.exec(t);
    if (m) {
        const h = Number(m[1]);
        const min = Number(m[2] || 0);
        if (h > 24 || min > 59 || (h === 24 && min !== 0)) {
            throw new Error(`Invalid time "${t}"`);
        }
        return { type: 'clock', minutes: h * 60 + min };
    }
    m = /^([a-zA-Z]+)\s*(?:([+-])\s*(\d+))?$/.exec(t);
    if (m) {
        const name = ASTRO_NAMES[m[1].toLowerCase()];
        if (!name) {
            throw new Error(`Unknown astro event "${m[1]}"`);
        }
        const offset = m[2] ? Number(m[3]) * (m[2] === '-' ? -1 : 1) : 0;
        return { type: 'astro', name, offset };
    }
    throw new Error(`Invalid time "${t}"`);
}

/**
 * Parses a window list like "07:00-10:00, 13:00-19:00" or "sunset-30-22:00".
 *
 * @param {string} text window list
 * @returns {Array<{start: object, end: object}>} parsed windows
 */
function parseWindows(text) {
    const result = [];
    for (const part of String(text || '').split(/[,;]/)) {
        if (!part.trim()) {
            continue;
        }
        const m = WINDOW_RE.exec(part);
        if (!m) {
            throw new Error(`Invalid window "${part.trim()}" (expected e.g. 07:00-10:00)`);
        }
        result.push({ start: parseToken(m[1]), end: parseToken(m[2]) });
    }
    return result;
}

/**
 * Parses "HH:MM" into minutes of the day, or null for empty input.
 *
 * @param {string} text time
 * @returns {number|null} minutes
 */
function parseClock(text) {
    if (!text || !String(text).trim()) {
        return null;
    }
    const tok = parseToken(text);
    if (tok.type !== 'clock') {
        throw new Error(`Expected a clock time, got "${text}"`);
    }
    return tok.minutes;
}

/**
 * Local midnight of the given day plus a number of days.
 *
 * @param {number|Date} ts timestamp
 * @param {number} [days] days to add
 * @returns {Date} local midnight
 */
function startOfDay(ts, days = 0) {
    const d = new Date(ts);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 0, 0, 0, 0);
}

/**
 * @param {Date} date day
 * @returns {string} YYYY-MM-DD (local)
 */
function dateKey(date) {
    const d = new Date(date);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Resolves a token to a timestamp on the given day.
 *
 * @param {object} token parsed token
 * @param {Date} day local midnight
 * @param {{latitude: number, longitude: number}|null} coords coordinates
 * @returns {number|null} timestamp or null if not resolvable (e.g. polar night)
 */
function resolveToken(token, day, coords) {
    if (token.type === 'clock') {
        return new Date(
            day.getFullYear(),
            day.getMonth(),
            day.getDate(),
            Math.floor(token.minutes / 60),
            token.minutes % 60,
        ).getTime();
    }
    if (!coords) {
        return null;
    }
    const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12, 0, 0);
    const times = SunCalc.getTimes(noon, coords.latitude, coords.longitude);
    const t = times[token.name];
    if (!(t instanceof Date) || !Number.isFinite(t.getTime())) {
        return null;
    }
    return t.getTime() + token.offset * MINUTE;
}

/**
 * Resolves parsed windows to absolute intervals for one day. Windows ending
 * before (or at) their start continue past midnight.
 *
 * @param {Array<{start: object, end: object}>} windows parsed windows
 * @param {Date} day local midnight
 * @param {object|null} coords coordinates
 * @returns {Array<{start: number, end: number}>} intervals
 */
function resolveWindows(windows, day, coords) {
    const out = [];
    for (const w of windows) {
        const start = resolveToken(w.start, day, coords);
        let end = resolveToken(w.end, day, coords);
        if (start === null || end === null) {
            continue;
        }
        if (end <= start) {
            end = resolveToken(w.end, startOfDay(day, 1), coords);
            if (end === null || end <= start) {
                continue;
            }
        }
        out.push({ start, end });
    }
    return out;
}

/**
 * First Sunday of Advent of the given year.
 *
 * @param {number} year year
 * @returns {Date} date
 */
function firstAdvent(year) {
    const xmas = new Date(year, 11, 25);
    const dow = xmas.getDay();
    const fourth = 25 - (dow === 0 ? 7 : dow);
    return new Date(year, 11, fourth - 21);
}

/**
 * Parses a season date "DD.MM", "D.M." or "advent1".
 *
 * @param {string} text input
 * @returns {null | ((year: number) => Date)} resolver
 */
function parseSeasonDate(text) {
    const t = String(text || '')
        .trim()
        .toLowerCase();
    if (!t) {
        return null;
    }
    if (t === 'advent1' || t === 'advent') {
        return year => firstAdvent(year);
    }
    const m = /^(\d{1,2})\.(\d{1,2})\.?$/.exec(t);
    if (!m) {
        throw new Error(`Invalid season date "${text}" (expected DD.MM or advent1)`);
    }
    const d = Number(m[1]);
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) {
        throw new Error(`Invalid season date "${text}"`);
    }
    return year => new Date(year, mo - 1, d);
}

/**
 * Checks whether a timestamp is inside a (possibly year-wrapping) season.
 * Both borders are inclusive whole days.
 *
 * @param {number} ts timestamp
 * @param {((year: number) => Date)|null} start start resolver
 * @param {((year: number) => Date)|null} end end resolver
 * @returns {boolean} in season
 */
function inSeason(ts, start, end) {
    if (!start && !end) {
        return true;
    }
    const day = startOfDay(ts).getTime();
    const year = new Date(ts).getFullYear();
    const s = start ? start(year).getTime() : null;
    const e = end ? end(year).getTime() : null;
    if (s === null) {
        return day <= e;
    }
    if (e === null) {
        return day >= s;
    }
    if (s <= e) {
        return day >= s && day <= e;
    }
    return day >= s || day <= e;
}

/**
 * @param {number} ts timestamp
 * @returns {string} local "YYYY-MM-DD HH:MM:SS"
 */
function formatTs(ts) {
    const d = new Date(ts);
    const p = n => String(n).padStart(2, '0');
    return `${dateKey(d)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

module.exports = {
    MINUTE,
    DAY_KEYS,
    parseToken,
    parseWindows,
    parseClock,
    startOfDay,
    dateKey,
    resolveToken,
    resolveWindows,
    firstAdvent,
    parseSeasonDate,
    inSeason,
    formatTs,
};
