'use strict';

const { parseWindows, parseSeasonDate } = require('./time');
const { toId, toList, DAY_GROUPS, OFF, flatSlots, MAX_DATAPOINTS } = require('./config');

const MAX_WINDOWS = 6;
const DAY_FIELDS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']; // index = Date.getDay()

/**
 * @param {number} minutes minutes of the day
 * @returns {string} HH:mm:ss
 */
function clock(minutes) {
    const p = n => String(n).padStart(2, '0');
    return `${p(Math.floor(minutes / 60) % 24)}:${p(minutes % 60)}:00`;
}

/**
 * Converts text windows ("07:00-10:00, sunset-30-22:00") into admin fields.
 *
 * @param {string} text window list
 * @param {string[]} notes collected messages
 * @param {string} label for messages
 * @returns {object} w1StartType, w1Start, w1StartOffset, ...
 */
function windowFields(text, notes, label) {
    const out = {};
    let windows = [];
    try {
        windows = parseWindows(text);
    } catch (e) {
        notes.push(`${label}: ${e.message} - windows dropped`);
    }
    if (windows.length > MAX_WINDOWS) {
        notes.push(`${label}: only the first ${MAX_WINDOWS} windows kept`);
        windows = windows.slice(0, MAX_WINDOWS);
    }
    windows.forEach((w, i) => {
        for (const [key, tok] of [
            ['Start', w.start],
            ['End', w.end],
        ]) {
            const p = `w${i + 1}${key}`;
            if (tok.type === 'clock') {
                out[`${p}Type`] = 'time';
                out[p] = clock(tok.minutes);
            } else {
                out[`${p}Type`] = tok.name;
                out[`${p}Offset`] = tok.offset;
            }
        }
    });
    if (!windows.length) {
        out.w1StartType = '';
    }
    return out;
}

/**
 * Converts "advent1" / "DD.MM" into the season selects.
 *
 * @param {string} text season text
 * @param {'Start'|'End'} which boundary
 * @returns {object} fields
 */
function seasonFields(text, which) {
    const t = String(text || '').trim();
    if (!t || !parseSeasonDate(t)) {
        return {};
    }
    if (t.toLowerCase() === 'advent1') {
        return { [`season${which}Type`]: 'advent1' };
    }
    const d = parseSeasonDate(t)(2001);
    const out = { [`season${which}Day`]: d.getDate(), [`season${which}Month`]: d.getMonth() + 1 };
    if (which === 'Start') {
        out.seasonStartType = 'date';
    }
    return out;
}

/**
 * Converts a 0.1.0 configuration (text windows, schedule table) into the
 * admin format of 0.2.0. Returns null if nothing has to be changed.
 *
 * @param {object} native adapter native config
 * @returns {{native: object, notes: string[]} | null} migrated config
 */
function migrateNative(native) {
    const n = native || {};
    const notes = [];
    let changed = false;

    const profiles = (Array.isArray(n.profiles) ? n.profiles : []).map(raw => {
        if (!raw || typeof raw.windows !== 'string' || 'w1StartType' in raw) {
            return raw;
        }
        changed = true;
        const { windows, ...rest } = raw;
        return { ...rest, ...windowFields(windows, notes, `Profile "${raw.name}"`) };
    });
    const profileNames = new Set(profiles.filter(p => p && p.name).map(p => toId(p.name)));

    const programs = (Array.isArray(n.programs) ? n.programs : []).map(raw => {
        if (!raw || !('seasonStart' in raw || 'seasonEnd' in raw) || 'seasonStartType' in raw) {
            return raw && { ...raw };
        }
        changed = true;
        const { seasonStart, seasonEnd, ...rest } = raw;
        return { ...rest, ...seasonFields(seasonStart, 'Start'), ...seasonFields(seasonEnd, 'End') };
    });

    // Schedule table -> zone slots of the programs
    const schedules = Array.isArray(n.schedules) ? n.schedules.filter(Boolean) : [];
    if (schedules.length) {
        changed = true;
        const groups = new Map();
        for (const row of schedules) {
            if (row.enabled === false || !row.program || !row.zone) {
                continue;
            }
            const key = `${toId(row.program)}|${toId(row.zone)}`;
            if (!groups.has(key)) {
                groups.set(key, { program: row.program, zone: row.zone, rows: [] });
            }
            groups.get(key).rows.push(row);
        }
        for (const g of groups.values()) {
            // effective profile name per weekday (higher rank wins, later row wins on tie)
            const perDay = new Array(7).fill('');
            const rankOf = new Array(7).fill(-1);
            for (const row of g.rows) {
                const group = DAY_GROUPS[row.days] || DAY_GROUPS.daily;
                let value = row.profile ? String(row.profile).trim() : '';
                if (!value) {
                    if (String(row.times || '').trim()) {
                        value = `${g.program} ${g.zone}`;
                        for (let k = 2; profileNames.has(toId(value)); k++) {
                            value = `${g.program} ${g.zone} ${k}`;
                        }
                        profileNames.add(toId(value));
                        profiles.push({
                            name: value,
                            mode: 'fixed',
                            ...windowFields(row.times, notes, `Schedule "${value}"`),
                        });
                    } else {
                        value = OFF;
                    }
                }
                for (const d of group.days) {
                    if (group.rank >= rankOf[d]) {
                        rankOf[d] = group.rank;
                        perDay[d] = value;
                    }
                }
            }
            const weekdays = perDay.slice(1, 6);
            const weekend = [perDay[6], perDay[0]];
            const entry = { zone: g.zone };
            if (perDay.every(v => v === perDay[0])) {
                Object.assign(entry, { days: 'daily', daily: perDay[0] });
            } else if (weekdays.every(v => v === weekdays[0]) && weekend[0] === weekend[1]) {
                Object.assign(entry, { days: 'split', weekdays: weekdays[0], weekend: weekend[0] });
            } else {
                entry.days = 'single';
                perDay.forEach((v, d) => (entry[DAY_FIELDS[d]] = v));
            }
            const program = programs.find(p => p && toId(p.name) === toId(g.program));
            if (!program) {
                notes.push(`Schedule ${g.program}/${g.zone}: unknown program - dropped`);
                continue;
            }
            program.zones = [...(Array.isArray(program.zones) ? program.zones : []), entry];
        }
    }

    // flat zone fields of 0.2.0 - 0.2.3 -> zones array
    for (const program of programs) {
        if (program && !Array.isArray(program.zones) && Object.keys(program).some(k => /^z\d+Zone$/.test(k))) {
            changed = true;
            program.zones = flatSlots(program);
        }
        if (program) {
            for (const k of Object.keys(program)) {
                if (/^z\d+[A-Z]/.test(k) || k === 'editZone') {
                    delete program[k];
                    changed = true;
                }
            }
        }
    }

    const exceptions = (Array.isArray(n.exceptions) ? n.exceptions : []).map(raw => {
        if (!raw || Array.isArray(raw.zones) || raw.zones === undefined) {
            return raw;
        }
        changed = true;
        return { ...raw, zones: toList(raw.zones) };
    });

    const zones = (Array.isArray(n.zones) ? n.zones : []).map(raw => {
        if (!raw || !/^\d{1,2}:\d{2}$/.test(String(raw.extendUntil || '').trim())) {
            return raw && { ...raw };
        }
        changed = true;
        return { ...raw, extendUntil: `${String(raw.extendUntil).trim().padStart(5, '0')}:00` };
    });

    // enumId / enumName -> func
    for (const zone of zones) {
        if (zone && ('enumId' in zone || 'enumName' in zone) && !zone.func) {
            changed = true;
            zone.func = { id: String(zone.enumId || ''), name: String(zone.enumName || '') };
        }
        if (zone && ('enumId' in zone || 'enumName' in zone)) {
            changed = true;
            delete zone.enumId;
            delete zone.enumName;
        }
    }

    // direct datapoint table and fields dp1..dp8 -> datapoint list of the zones
    const targets = Array.isArray(n.targets) ? n.targets.filter(t => t && t.zone && t.stateId) : [];
    if (targets.length) {
        changed = true;
        for (const t of targets) {
            const zone = zones.find(z => z && toId(z.name) === toId(t.zone));
            if (!zone) {
                notes.push(`Datapoint ${t.stateId}: unknown zone "${t.zone}" - dropped`);
                continue;
            }
            zone.dps = [...(Array.isArray(zone.dps) ? zone.dps : []), t.stateId];
        }
    }
    for (const zone of zones) {
        if (zone && Object.keys(zone).some(k => /^dp\d+$/.test(k))) {
            changed = true;
            const list = [...(Array.isArray(zone.dps) ? zone.dps : [])];
            for (let i = 1; i <= MAX_DATAPOINTS; i++) {
                list.push(zone[`dp${i}`]);
                delete zone[`dp${i}`];
            }
            zone.dps = list.filter(Boolean);
        }
        if (zone && Array.isArray(zone.dps)) {
            zone.dps = zone.dps.filter((id, i, all) => id && all.indexOf(id) === i);
        }
    }

    if (!changed) {
        return null;
    }
    return { native: { ...n, zones, profiles, programs, exceptions, schedules: [], targets: [] }, notes };
}

module.exports = { migrateNative };
