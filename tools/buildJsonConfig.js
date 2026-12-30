'use strict';

/**
 * Generates admin/jsonConfig.json. JSON Config cannot nest lists, so profile
 * windows and program zones are generated as numbered slots that appear one
 * after another (slot n+1 is shown once slot n is used).
 *
 * Usage: node tools/buildJsonConfig.js
 */

const fs = require('node:fs');
const path = require('node:path');

const MAX_WINDOWS = 6;

const FULL = { xs: 12, sm: 12, md: 12, lg: 12, xl: 12 };
const HALF = { xs: 12, sm: 6, md: 6, lg: 6, xl: 6 };
const THIRD = { xs: 12, sm: 6, md: 4, lg: 4, xl: 4 };
const QUARTER = { xs: 12, sm: 6, md: 3, lg: 3, xl: 3 };
const SIXTH = { xs: 12, sm: 4, md: 2, lg: 2, xl: 2 };

const ASTRO_OPTIONS = [
    { value: 'time', label: 'Time' },
    { value: 'nightEnd', label: 'Night end' },
    { value: 'nauticalDawn', label: 'Nautical dawn' },
    { value: 'dawn', label: 'Dawn' },
    { value: 'sunrise', label: 'Sunrise' },
    { value: 'sunriseEnd', label: 'Sunrise end' },
    { value: 'goldenHourEnd', label: 'Golden hour end' },
    { value: 'solarNoon', label: 'Solar noon' },
    { value: 'goldenHour', label: 'Golden hour' },
    { value: 'sunsetStart', label: 'Sunset start' },
    { value: 'sunset', label: 'Sunset' },
    { value: 'dusk', label: 'Dusk' },
    { value: 'nauticalDusk', label: 'Nautical dusk' },
    { value: 'night', label: 'Night' },
    { value: 'nadir', label: 'Nadir' },
];
const WEEKDAYS = [
    ['Mon', 'Monday'],
    ['Tue', 'Tuesday'],
    ['Wed', 'Wednesday'],
    ['Thu', 'Thursday'],
    ['Fri', 'Friday'],
    ['Sat', 'Saturday'],
    ['Sun', 'Sunday'],
];
const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

/**
 * selectSendTo listing names of a config list, including unsaved entries.
 *
 * @param {string} attr attribute
 * @param {string} label label
 * @param {string} kind zones | profiles | programs
 * @param {object} extra additional properties
 * @returns {object} item
 */
function nameSelect(attr, label, kind, extra = {}) {
    const off = kind === 'profiles' ? ',"off":true' : '';
    return {
        type: 'selectSendTo',
        attr,
        label,
        command: 'getNames',
        jsonData: `{"kind":"${kind}","names":\${JSON.stringify((globalData && globalData.${kind} || []).filter(e => e && e.name).map(e => e.name))}${off}}`,
        noTranslation: kind !== 'profiles',
        default: '',
        ...extra,
    };
}

/**
 * Fields for one time window of a profile.
 *
 * @param {number} i window number
 * @returns {object[]} items
 */
function windowItems(i) {
    const p = `w${i}`;
    const prevUnset = i > 1 ? `!data.w${i - 1}StartType` : 'false';
    const unset = `!data.${p}StartType`;
    const startOptions = i > 1 ? [{ value: '', label: '-' }, ...ASTRO_OPTIONS] : ASTRO_OPTIONS;
    return [
        {
            type: 'select',
            attr: `${p}StartType`,
            label: `Window ${i} from`,
            options: startOptions,
            default: i === 1 ? 'time' : '',
            hidden: prevUnset,
            newLine: true,
            ...SIXTH,
        },
        {
            type: 'timePicker',
            attr: `${p}Start`,
            label: 'Time',
            returnFormat: 'HH:mm:ss',
            format: 'HH:mm',
            views: ['hours', 'minutes'],
            timeSteps: { hours: 1, minutes: 5 },
            default: '',
            hidden: `${prevUnset} || data.${p}StartType !== 'time'`,
            ...SIXTH,
        },
        {
            type: 'number',
            attr: `${p}StartOffset`,
            label: 'Offset (min)',
            min: -720,
            max: 720,
            default: 0,
            hidden: `${prevUnset} || ${unset} || data.${p}StartType === 'time'`,
            ...SIXTH,
        },
        {
            type: 'select',
            attr: `${p}EndType`,
            label: 'to',
            options: ASTRO_OPTIONS,
            default: 'time',
            hidden: `${prevUnset} || ${unset}`,
            ...SIXTH,
        },
        {
            type: 'timePicker',
            attr: `${p}End`,
            label: 'Time',
            returnFormat: 'HH:mm:ss',
            format: 'HH:mm',
            views: ['hours', 'minutes'],
            timeSteps: { hours: 1, minutes: 5 },
            default: '',
            hidden: `${prevUnset} || ${unset} || data.${p}EndType !== 'time'`,
            ...SIXTH,
        },
        {
            type: 'number',
            attr: `${p}EndOffset`,
            label: 'Offset (min)',
            min: -720,
            max: 720,
            default: 0,
            hidden: `${prevUnset} || ${unset} || data.${p}EndType === 'time'`,
            ...SIXTH,
        },
    ];
}

const dayOptions = Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
const monthOptions = MONTHS.map((m, i) => ({ value: i + 1, label: m }));

const config = {
    i18n: true,
    type: 'tabs',
    items: {
        tabGeneral: {
            type: 'panel',
            label: 'General',
            items: {
                introText: {
                    type: 'staticText',
                    text: 'Create zones and profiles first, then assign them in the programs.',
                    ...FULL,
                },
                presenceState: {
                    type: 'objectId',
                    label: 'Presence datapoint (true = someone at home)',
                    help: 'Empty = always present',
                    newLine: true,
                    xs: 12,
                    sm: 12,
                    md: 8,
                    lg: 6,
                    xl: 6,
                },
                acceptUnacknowledged: {
                    type: 'checkbox',
                    label: 'Also accept unconfirmed values',
                    help: 'Values written by scripts or visualizations (ack=false) are used for presence, programs and exceptions',
                    newLine: true,
                    xs: 12,
                    sm: 12,
                    md: 8,
                    lg: 6,
                    xl: 6,
                },
            },
        },
        tabZones: {
            type: 'panel',
            label: 'Zones',
            items: {
                zones: {
                    type: 'accordion',
                    label: 'Zones',
                    titleAttr: 'name',
                    titleCheckbox: 'enabled',
                    clone: true,
                    ...FULL,
                    items: [
                        { type: 'checkbox', attr: 'enabled', label: 'Enabled', default: true, ...FULL },
                        { type: 'text', attr: 'name', label: 'Name', default: '', newLine: true, ...THIRD },
                        {
                            type: 'custom',
                            attr: 'func',
                            label: '',
                            webComponent: 'holidayLightsFunction.json',
                            height: 70,
                            help: 'All members are switched.',
                            newLine: true,
                            xs: 12,
                            sm: 12,
                            md: 8,
                            lg: 8,
                            xl: 8,
                        },
                        {
                            type: 'custom',
                            attr: 'dps',
                            label: 'Datapoints',
                            webComponent: 'holidayLightsDatapoints.json',
                            height: 60,
                            newLine: true,
                            ...FULL,
                        },
                        {
                            type: 'objectId',
                            attr: 'extendState',
                            label: 'Extension trigger (e.g. switch)',
                            default: '',
                            newLine: true,
                            ...HALF,
                        },
                        {
                            type: 'select',
                            attr: 'extendMode',
                            label: 'Extension mode',
                            default: 'atEnd',
                            options: [
                                { value: 'atEnd', label: 'Only if active at window end' },
                                { value: 'anytime', label: 'Also if switched on later' },
                            ],
                            hidden: '!data.extendState',
                            ...HALF,
                        },
                        {
                            type: 'number',
                            attr: 'extendMinutes',
                            label: 'Run-on time (minutes)',
                            default: 2,
                            min: 0,
                            max: 1440,
                            hidden: '!data.extendState',
                            newLine: true,
                            ...QUARTER,
                        },
                        {
                            type: 'timePicker',
                            attr: 'extendUntil',
                            label: 'Extend at most until',
                            returnFormat: 'HH:mm:ss',
                            format: 'HH:mm',
                            views: ['hours', 'minutes'],
                            timeSteps: { hours: 1, minutes: 5 },
                            default: '',
                            hidden: '!data.extendState',
                            ...QUARTER,
                        },
                    ],
                },
            },
        },
        tabProfiles: {
            type: 'panel',
            label: 'Profiles',
            items: {
                profiles: {
                    type: 'accordion',
                    label: 'Profiles',
                    titleAttr: 'name',
                    clone: true,
                    ...FULL,
                    items: [
                        {
                            type: 'staticText',
                            text: 'A window ending before its start continues after midnight. Sun times use the location from the system settings.',
                            ...FULL,
                        },
                        { type: 'text', attr: 'name', label: 'Name', default: '', newLine: true, ...THIRD },
                        {
                            type: 'select',
                            attr: 'mode',
                            label: 'Mode',
                            default: 'fixed',
                            options: [
                                { value: 'fixed', label: 'Fixed windows' },
                                { value: 'random', label: 'Random (presence simulation)' },
                            ],
                            ...THIRD,
                        },
                        ...Array.from({ length: MAX_WINDOWS }, (_, i) => windowItems(i + 1)).flat(),
                        {
                            type: 'divider',
                            attr: 'randomLine',
                            hidden: "data.mode !== 'random'",
                            newLine: true,
                            ...FULL,
                        },
                        ...[
                            ['jitter', 'Random offset of start/end (± min)', 20, 0, 720],
                            ['gapMin', 'Gap min (min)', 10, 0.1, 1440],
                            ['gapMax', 'Gap max (min)', 30, 0.1, 1440],
                            ['probability', 'Probability (%)', 70, 0, 100],
                            ['onMin', 'On duration min (s)', 10, 1, 86400],
                            ['onMax', 'On duration max (s)', 500, 1, 86400],
                            ['countMin', 'Switch on at least', 1, 0, 1000],
                            ['countMax', 'Switch on at most (0 = unlimited)', 10, 0, 1000],
                        ].map(([attr, label, def, min, max], idx) => ({
                            type: 'number',
                            attr,
                            label,
                            default: def,
                            min,
                            max,
                            hidden: "data.mode !== 'random'",
                            newLine: idx % 4 === 0,
                            ...QUARTER,
                        })),
                    ],
                },
            },
        },
        tabPrograms: {
            type: 'panel',
            label: 'Programs',
            items: {
                programsText: {
                    type: 'staticText',
                    text: 'Order = priority: if several active programs control the same zone, the upper one wins.',
                    ...FULL,
                },
                programs: {
                    type: 'accordion',
                    label: 'Programs',
                    titleAttr: 'name',
                    titleCheckbox: 'enabled',
                    clone: true,
                    ...FULL,
                    items: [
                        { type: 'checkbox', attr: 'enabled', label: 'Enabled', default: true, ...FULL },
                        { type: 'text', attr: 'name', label: 'Name', default: '', newLine: true, ...THIRD },
                        {
                            type: 'select',
                            attr: 'activation',
                            label: 'Active',
                            default: 'always',
                            options: [
                                { value: 'always', label: 'Always' },
                                { value: 'season', label: 'Season' },
                                { value: 'state', label: 'While datapoint is true' },
                            ],
                            ...THIRD,
                        },
                        {
                            type: 'objectId',
                            attr: 'activationState',
                            label: 'Activation datapoint',
                            default: '',
                            hidden: "data.activation !== 'state'",
                            ...THIRD,
                        },
                        {
                            type: 'select',
                            attr: 'seasonStartType',
                            label: 'Season start',
                            default: 'advent1',
                            options: [
                                { value: 'advent1', label: 'First Sunday of Advent' },
                                { value: 'date', label: 'Date' },
                            ],
                            hidden: "data.activation !== 'season'",
                            newLine: true,
                            ...QUARTER,
                        },
                        {
                            type: 'select',
                            attr: 'seasonStartDay',
                            label: 'Day',
                            default: 1,
                            options: dayOptions,
                            hidden: "data.activation !== 'season' || data.seasonStartType !== 'date'",
                            ...SIXTH,
                        },
                        {
                            type: 'select',
                            attr: 'seasonStartMonth',
                            label: 'Month',
                            default: 12,
                            options: monthOptions,
                            hidden: "data.activation !== 'season' || data.seasonStartType !== 'date'",
                            ...QUARTER,
                        },
                        {
                            type: 'select',
                            attr: 'seasonEndDay',
                            label: 'Season end',
                            default: 6,
                            options: dayOptions,
                            hidden: "data.activation !== 'season'",
                            newLine: true,
                            ...QUARTER,
                        },
                        {
                            type: 'select',
                            attr: 'seasonEndMonth',
                            label: 'Month',
                            default: 1,
                            options: monthOptions,
                            hidden: "data.activation !== 'season'",
                            ...QUARTER,
                        },
                        {
                            type: 'select',
                            attr: 'presenceMode',
                            label: 'Presence',
                            default: 'present',
                            options: [
                                { value: 'always', label: 'Ignore presence' },
                                { value: 'present', label: 'Only when someone is at home' },
                                { value: 'absent', label: 'Only when nobody is at home' },
                            ],
                            newLine: true,
                            ...THIRD,
                        },
                        {
                            type: 'select',
                            attr: 'absenceAction',
                            label: 'On absence',
                            default: 'off',
                            options: [
                                { value: 'off', label: 'Switch off' },
                                { value: 'pause', label: 'Pause' },
                            ],
                            hidden: "data.presenceMode !== 'present'",
                            ...THIRD,
                        },
                        {
                            type: 'number',
                            attr: 'absenceDelay',
                            label: 'Delay (minutes)',
                            default: 0,
                            min: 0,
                            max: 1440,
                            hidden: "data.presenceMode === 'always'",
                            ...THIRD,
                        },
                        {
                            type: 'custom',
                            attr: 'zones',
                            label: 'Zones',
                            webComponent: 'holidayLightsZones.json',
                            height: 80,
                            settings: {
                                zoneNames:
                                    '${JSON.stringify((globalData && globalData.zones || []).filter(e => e && e.name).map(e => e.name))}',
                                profileNames:
                                    '${JSON.stringify((globalData && globalData.profiles || []).filter(e => e && e.name).map(e => e.name))}',
                            },
                            newLine: true,
                            ...FULL,
                        },
                    ],
                },
            },
        },
        tabExceptions: {
            type: 'panel',
            label: 'Exceptions',
            items: {
                exceptionsText: {
                    type: 'staticText',
                    text: 'The day is handled like the selected weekday while the datapoint is true or a calendar entry containing all keywords covers the day. The first matching exception wins.',
                    ...FULL,
                },
                exceptions: {
                    type: 'table',
                    label: '',
                    ...FULL,
                    items: [
                        { type: 'checkbox', attr: 'enabled', title: 'Active', width: '6%', default: true },
                        { type: 'text', attr: 'name', title: 'Name', width: '14%', default: '' },
                        {
                            type: 'select',
                            attr: 'source',
                            title: 'Source',
                            width: '11%',
                            default: 'state',
                            options: [
                                { value: 'state', label: 'Datapoint' },
                                { value: 'calendar', label: 'Calendar (ical)' },
                            ],
                        },
                        {
                            type: 'objectId',
                            attr: 'sourceId',
                            title: 'Datapoint / ical data.table',
                            width: '24%',
                            default: '',
                        },
                        {
                            type: 'text',
                            attr: 'keywords',
                            title: 'Keywords (comma separated)',
                            width: '15%',
                            default: '',
                        },
                        {
                            type: 'select',
                            attr: 'target',
                            title: 'Handle like',
                            width: '12%',
                            default: 'sat',
                            options: [
                                ...WEEKDAYS.map(([key, label]) => ({ value: key.toLowerCase(), label })),
                                { value: 'off', label: 'Everything off' },
                            ],
                        },
                        nameSelect('zones', '', 'zones', {
                            title: 'Zones (empty = all)',
                            width: '18%',
                            multiple: true,
                            default: [],
                        }),
                    ],
                },
            },
        },
    },
};

const file = path.join(__dirname, '..', 'admin', 'jsonConfig.json');
fs.writeFileSync(file, `${JSON.stringify(config, null, 4)}\n`);
console.log(`Written ${file}`);
