'use strict';

const MINUTE = 60 * 1000;
const SECOND = 1000;

/**
 * Deterministic 32-bit string hash (FNV-1a).
 *
 * @param {string} str input
 * @returns {number} hash
 */
function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

/**
 * Seeded PRNG (mulberry32), returns floats in [0, 1).
 *
 * @param {number} seed seed
 * @returns {() => number} generator
 */
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Normalizes random parameters and enforces sane bounds.
 *
 * @param {object} p raw profile settings
 * @returns {object} normalized parameters
 */
function normalizeRandomParams(p) {
    const num = (v, def, min, max) => {
        const n = Number(v);
        if (!Number.isFinite(n)) {
            return def;
        }
        return Math.min(max, Math.max(min, n));
    };
    const r = {
        jitter: num(p.jitter, 20, 0, 720),
        gapMin: num(p.gapMin, 10, 0.1, 1440),
        gapMax: num(p.gapMax, 30, 0.1, 1440),
        probability: num(p.probability, 70, 0, 100),
        onMin: num(p.onMin, 10, 1, 86400),
        onMax: num(p.onMax, 500, 1, 86400),
        countMin: Math.round(num(p.countMin, 1, 0, 1000)),
        countMax: Math.round(num(p.countMax, 10, 0, 1000)),
    };
    if (r.gapMax < r.gapMin) {
        [r.gapMin, r.gapMax] = [r.gapMax, r.gapMin];
    }
    if (r.onMax < r.onMin) {
        [r.onMin, r.onMax] = [r.onMax, r.onMin];
    }
    if (r.countMax > 0 && r.countMin > r.countMax) {
        r.countMin = r.countMax;
    }
    return r;
}

/**
 * Plans one random window. The window borders get a random offset of
 * +-jitter minutes. Starting at the window start, every opportunity switches
 * on with the given probability for a random duration; the next opportunity
 * follows a random gap after switching off. At least countMin hits are forced
 * towards the end of the window, no more than countMax hits are planned
 * (0 = unlimited).
 *
 * @param {{start: number, end: number}} window nominal window
 * @param {object} params normalized parameters
 * @param {string} seed deterministic seed (e.g. program|zone|date|index)
 * @returns {{start: number, end: number, events: Array<{start: number, end: number}>}} plan
 */
function planRandomWindow(window, params, seed) {
    const rnd = mulberry32(hashString(seed));
    const between = (a, b) => a + (b - a) * rnd();
    const jitterMs = params.jitter * MINUTE;

    const start = Math.round(window.start + between(-jitterMs, jitterMs));
    let end = Math.round(window.end + between(-jitterMs, jitterMs));
    if (end <= start) {
        end = start + MINUTE;
    }

    const gapMinMs = params.gapMin * MINUTE;
    const gapMaxMs = params.gapMax * MINUTE;
    const onMinMs = params.onMin * SECOND;
    const onMaxMs = params.onMax * SECOND;

    const events = [];
    let t = start;
    let guard = 0;
    while (t < end && guard++ < 100000) {
        if (params.countMax > 0 && events.length >= params.countMax) {
            break;
        }
        let hit = rnd() * 100 < params.probability;
        const missing = params.countMin - events.length;
        if (!hit && missing > 0) {
            // Would the remaining time still allow the missing hits?
            const needed = missing * (gapMaxMs + onMaxMs);
            if (t + needed > end) {
                hit = true;
            }
        }
        if (hit) {
            const off = Math.min(end, Math.round(t + between(onMinMs, onMaxMs)));
            if (off > t) {
                events.push({ start: t, end: off });
            }
            t = off;
        }
        t = Math.round(t + between(gapMinMs, gapMaxMs));
    }
    return { start, end, events };
}

module.exports = { hashString, mulberry32, normalizeRandomParams, planRandomWindow };
