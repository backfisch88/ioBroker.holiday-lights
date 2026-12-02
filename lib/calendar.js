'use strict';

/**
 * Normalizes text for keyword matching (lower case, no umlauts/accents, only a-z0-9).
 *
 * @param {unknown} text input
 * @returns {string} normalized text
 */
function normalizeText(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/ß/g, 'ss')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]/g, '');
}

/**
 * Parses the value of an ical adapter "data.table" state into a list of
 * events with title, start and end.
 *
 * @param {unknown} raw state value (JSON string or array)
 * @returns {Array<{title: string, start: number, end: number}>} events
 */
function parseIcalTable(raw) {
    let list = raw;
    if (typeof raw === 'string') {
        list = raw.trim() ? JSON.parse(raw) : [];
    }
    if (!Array.isArray(list)) {
        throw new Error('Calendar state does not contain an event list');
    }
    const events = [];
    for (const ev of list) {
        if (!ev) {
            continue;
        }
        const title = ev.event || ev.summary || (ev._object && ev._object.summary) || '';
        const start = new Date(ev._date ?? (ev._object && ev._object.start)).getTime();
        const end = new Date(ev._end ?? (ev._object && ev._object.end)).getTime();
        if (!Number.isFinite(start) || !Number.isFinite(end)) {
            continue;
        }
        events.push({ title: normalizeText(title), start, end });
    }
    return events;
}

/**
 * Checks whether an event matching all keywords overlaps the given day.
 *
 * @param {Array<{title: string, start: number, end: number}>} events events
 * @param {string[]} keywords keywords (all must match; empty = any event)
 * @param {Date} dayStart local midnight
 * @param {Date} dayEnd next local midnight
 * @returns {boolean} matched
 */
function calendarMatches(events, keywords, dayStart, dayEnd) {
    const keys = keywords.map(normalizeText).filter(Boolean);
    return events.some(
        ev => keys.every(k => ev.title.includes(k)) && ev.start < dayEnd.getTime() && ev.end > dayStart.getTime(),
    );
}

module.exports = { normalizeText, parseIcalTable, calendarMatches };
