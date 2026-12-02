'use strict';

const MINUTE = 60 * 1000;

/**
 * Next occurrence of a time of day (minutes) after a timestamp.
 *
 * @param {number} after timestamp
 * @param {number} minutes minutes of the day
 * @returns {number} timestamp
 */
function nextClock(after, minutes) {
    const d = new Date(after);
    let t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(minutes / 60), minutes % 60).getTime();
    if (t <= after) {
        const n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, Math.floor(minutes / 60), minutes % 60);
        t = n.getTime();
    }
    return t;
}

/**
 * Keeps a zone on after the end of its window while a trigger datapoint
 * (e.g. the TV) is active, followed by a run-on time.
 *
 * Mode "atEnd": only if the trigger was already active when the window ended
 * (or was switched off less than the run-on time before). Switching the
 * trigger on again during the run-on keeps the zone on.
 * Mode "anytime": switching the trigger on at any time after the window end
 * (until "extendUntil" or the next window) switches the zone on again.
 *
 * The decision is derived from the trigger's last-change timestamp, so it
 * survives adapter restarts.
 *
 * @param {object} zone normalized zone
 * @param {object|null} ext previous extension state of the zone
 * @param {object} p parameters
 * @param {number} p.now timestamp
 * @param {boolean} p.scheduleOn schedule result
 * @param {Array<{start: number, end: number}>} p.intervals intervals of the active program
 * @param {{on: boolean, lc: number}|null} p.trigger trigger state
 * @returns {{on: boolean, ext: object|null, nextCheck: number|null, started: boolean, ended: boolean}} result
 */
function applyExtension(zone, ext, { now, scheduleOn, intervals, trigger }) {
    const none = { on: scheduleOn, ext: null, nextCheck: null, started: false, ended: false };
    if (!zone.extendState || scheduleOn || !trigger) {
        return none;
    }
    let lastEnd = null;
    let nextStart = null;
    for (const i of intervals) {
        if (i.end <= now && (lastEnd === null || i.end > lastEnd)) {
            lastEnd = i.end;
        }
        if (i.start > now && (nextStart === null || i.start < nextStart)) {
            nextStart = i.start;
        }
    }
    if (lastEnd === null) {
        return none;
    }
    const runOn = zone.extendMinutes * MINUTE;
    const wasActive = !!(ext && ext.active);
    let state = ext;
    if (!state || state.windowEnd !== lastEnd) {
        state = { windowEnd: lastEnd, active: false, deadline: 0 };
        if (trigger.on && trigger.lc <= lastEnd) {
            state.active = true;
        } else if (!trigger.on && trigger.lc >= lastEnd - runOn && now < trigger.lc + runOn) {
            state.active = true;
            state.deadline = trigger.lc + runOn;
        }
    }

    let until = Infinity;
    if (zone.extendUntil !== null) {
        until = nextClock(lastEnd, zone.extendUntil);
    } else if (zone.extendMode === 'anytime') {
        until = nextStart !== null ? nextStart : lastEnd + 24 * 60 * MINUTE;
    }

    const finish = () => {
        const wasOn = state.active;
        state.active = false;
        state.deadline = 0;
        return { on: false, ext: state, nextCheck: null, started: false, ended: wasOn };
    };

    if (now >= until) {
        return finish();
    }
    if (zone.extendMode === 'anytime' && !state.active && trigger.on) {
        state.active = true;
        state.deadline = 0;
    }
    if (!state.active) {
        return { on: false, ext: state, nextCheck: null, started: false, ended: false };
    }

    const limit = Number.isFinite(until) ? until : null;
    if (trigger.on) {
        if (zone.extendMode === 'atEnd' && state.deadline > 0 && trigger.lc >= state.deadline) {
            return finish();
        }
        state.deadline = 0;
        return { on: true, ext: state, nextCheck: limit, started: !wasActive, ended: false };
    }
    if (state.deadline === 0) {
        state.deadline = Math.max(trigger.lc, lastEnd) + runOn;
    }
    if (now >= state.deadline) {
        return finish();
    }
    const nextCheck = limit !== null ? Math.min(limit, state.deadline) : state.deadline;
    return { on: true, ext: state, nextCheck, started: !wasActive, ended: false };
}

module.exports = { applyExtension, nextClock };
