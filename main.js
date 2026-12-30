'use strict';

const utils = require('@iobroker/adapter-core');
const { normalizeConfig } = require('./lib/config');
const { Scheduler, isOn } = require('./lib/scheduler');
const { applyExtension } = require('./lib/extension');
const { parseIcalTable } = require('./lib/calendar');
const { inSeason, startOfDay, formatTs, MINUTE } = require('./lib/time');

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MODE_STATES = { 0: 'auto', 1: 'on', 2: 'off' };
const TARGET_CACHE_MS = 60 * 1000;

class HolidayLights extends utils.Adapter {
    /**
     * @param {Partial<utils.AdapterOptions>} [options] adapter options
     */
    constructor(options = {}) {
        super({ ...options, name: 'holiday-lights' });
        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));

        this.cfg = null;
        this.scheduler = null;
        this.stopped = false;
        this.running = false;
        this.pending = false;
        this.pendingForce = false;
        this.runTimer = null;

        this.paused = false;
        this.zoneModes = new Map();
        this.programEnabled = new Map();
        this.programActive = new Map();
        this.lastDesired = new Map();
        this.extStates = new Map();
        this.targetCache = new Map();
        this.watchedIds = new Set();
        this.stateCache = new Map();
        this.warned = new Set();
    }

    // ------------------------------------------------------------------
    // Lifecycle
    // ------------------------------------------------------------------

    async onReady() {
        this.cfg = normalizeConfig(this.config);
        for (const err of this.cfg.errors) {
            this.log.warn(`Configuration: ${err}`);
        }

        const coords = await this.readCoordinates();
        this.scheduler = new Scheduler(this.cfg, coords);

        await this.createObjects();
        await this.restoreControlStates();

        await this.subscribeStatesAsync('control.*');
        await this.subscribeStatesAsync('zones.*.mode');
        await this.subscribeStatesAsync('programs.*.enabled');

        const watch = [this.cfg.presenceState];
        for (const p of this.cfg.programs) {
            if (p.activation === 'state') {
                watch.push(p.activationState);
            }
        }
        for (const ex of this.cfg.exceptions) {
            watch.push(ex.sourceId);
        }
        for (const z of this.cfg.zones) {
            watch.push(z.extendState);
        }
        for (const id of watch.filter(Boolean)) {
            if (!this.watchedIds.has(id)) {
                this.watchedIds.add(id);
                await this.subscribeForeignStatesAsync(id);
            }
        }

        this.log.info(
            `Started with ${this.cfg.zones.length} zone(s), ${this.cfg.programs.length} program(s), ` +
                `${this.cfg.profiles.size} profile(s), ${this.cfg.exceptions.length} exception(s)`,
        );
        await this.run(true);
    }

    /**
     * @param {() => void} callback done
     */
    onUnload(callback) {
        try {
            this.stopped = true;
            if (this.runTimer) {
                this.clearTimeout(this.runTimer);
                this.runTimer = null;
            }
        } finally {
            callback();
        }
    }

    // ------------------------------------------------------------------
    // Objects
    // ------------------------------------------------------------------

    async readCoordinates() {
        try {
            const obj = await this.getForeignObjectAsync('system.config');
            const lat = Number(obj && obj.common && obj.common.latitude);
            const lon = Number(obj && obj.common && obj.common.longitude);
            if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) {
                return { latitude: lat, longitude: lon };
            }
        } catch (e) {
            this.log.debug(`Cannot read system.config: ${e.message}`);
        }
        this.log.warn('No location set in system settings - astro times (sunrise/sunset) are not available');
        return null;
    }

    /**
     * @param {string} id relative id
     * @param {string} type object type
     * @param {string} name name
     */
    async ensureStructure(id, type, name) {
        await this.setObjectNotExistsAsync(id, { type, common: { name }, native: {} });
        await this.extendObjectAsync(id, { common: { name } });
    }

    /**
     * @param {string} id relative id
     * @param {object} common common part
     */
    async ensureState(id, common) {
        await this.setObjectNotExistsAsync(id, { type: 'state', common: { read: true, ...common }, native: {} });
    }

    async createObjects() {
        await this.ensureStructure('info', 'channel', 'Information');
        await this.ensureState('info.today', { name: 'Today handled as', type: 'string', role: 'text', write: false });
        await this.ensureState('info.present', {
            name: 'Presence',
            type: 'boolean',
            role: 'indicator',
            write: false,
        });
        await this.ensureState('info.configErrors', {
            name: 'Configuration errors',
            type: 'string',
            role: 'text',
            write: false,
        });

        await this.ensureStructure('control', 'channel', 'Control');
        await this.ensureState('control.pause', {
            name: 'Pause all switching',
            type: 'boolean',
            role: 'switch',
            write: true,
            def: false,
        });
        await this.ensureState('control.resync', {
            name: 'Resynchronize all lights',
            type: 'boolean',
            role: 'button',
            read: false,
            write: true,
        });

        await this.ensureStructure('zones', 'folder', 'Zones');
        for (const z of this.cfg.zones) {
            const base = `zones.${z.id}`;
            await this.ensureStructure(base, 'channel', z.name);
            await this.ensureState(`${base}.mode`, {
                name: 'Mode',
                type: 'number',
                role: 'level',
                write: true,
                def: 0,
                min: 0,
                max: 2,
                states: MODE_STATES,
            });
            await this.ensureState(`${base}.active`, {
                name: 'Should be on',
                type: 'boolean',
                role: 'indicator',
                write: false,
            });
            await this.ensureState(`${base}.program`, {
                name: 'Controlling program',
                type: 'string',
                role: 'text',
                write: false,
            });
            await this.ensureState(`${base}.nextSwitch`, {
                name: 'Next scheduled change',
                type: 'string',
                role: 'text',
                write: false,
            });
            await this.ensureState(`${base}.extended`, {
                name: 'Extended by trigger',
                type: 'boolean',
                role: 'indicator',
                write: false,
            });
            await this.ensureState(`${base}.targets`, {
                name: 'Switched datapoints',
                type: 'string',
                role: 'json',
                write: false,
            });
        }

        await this.ensureStructure('programs', 'folder', 'Programs');
        for (const p of this.cfg.programs) {
            const base = `programs.${p.id}`;
            await this.ensureStructure(base, 'channel', p.name);
            await this.ensureState(`${base}.enabled`, {
                name: 'Enabled',
                type: 'boolean',
                role: 'switch.enable',
                write: true,
                def: true,
            });
            await this.ensureState(`${base}.active`, {
                name: 'Active',
                type: 'boolean',
                role: 'indicator',
                write: false,
            });
        }

        // Remove zones/programs that no longer exist in the configuration
        // Disabled entries keep their objects (saved mode, history settings)
        const keep = new Set(this.cfg.disabledIds || []);
        const zoneIds = new Set([
            ...this.cfg.zones.map(z => z.id),
            ...[...keep].filter(k => k.startsWith('zone:')).map(k => k.slice(5)),
        ]);
        const programIds = new Set([
            ...this.cfg.programs.map(p => p.id),
            ...[...keep].filter(k => k.startsWith('program:')).map(k => k.slice(8)),
        ]);
        const objects = await this.getAdapterObjectsAsync();
        for (const fullId of Object.keys(objects)) {
            const rel = fullId.substring(this.namespace.length + 1);
            const m = /^(zones|programs)\.([^.]+)$/.exec(rel);
            if (!m || objects[fullId].type !== 'channel') {
                continue;
            }
            const known = m[1] === 'zones' ? zoneIds : programIds;
            if (!known.has(m[2])) {
                const custom = Object.keys(objects).filter(
                    o =>
                        o.startsWith(`${fullId}.`) &&
                        objects[o].common &&
                        objects[o].common.custom &&
                        Object.keys(objects[o].common.custom).length,
                );
                if (custom.length) {
                    this.warnOnce(
                        `Objects of "${m[2]}" are not used any more but have custom settings (e.g. history) - not deleted: ${fullId}`,
                    );
                    continue;
                }
                this.log.info(`Removing objects of deleted ${m[1] === 'zones' ? 'zone' : 'program'} "${m[2]}"`);
                await this.delObjectAsync(rel, { recursive: true });
            }
        }

        await this.setStateAsync('info.configErrors', this.cfg.errors.join('\n'), true);
    }

    async restoreControlStates() {
        const pause = await this.getStateAsync('control.pause');
        this.paused = !!(pause && isOn(pause.val));
        for (const z of this.cfg.zones) {
            const st = await this.getStateAsync(`zones.${z.id}.mode`);
            this.zoneModes.set(z.id, this.parseMode(st && st.val));
        }
        for (const p of this.cfg.programs) {
            const st = await this.getStateAsync(`programs.${p.id}.enabled`);
            this.programEnabled.set(p.id, !st || st.val === null ? true : isOn(st.val));
        }
    }

    /**
     * @param {unknown} v mode value
     * @returns {number} 0 auto, 1 on, 2 off
     */
    parseMode(v) {
        if (v === 1 || v === '1' || v === 'on') {
            return 1;
        }
        if (v === 2 || v === '2' || v === 'off') {
            return 2;
        }
        return 0;
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    /**
     * @param {string} id state id
     * @param {ioBroker.State | null | undefined} state state
     */
    async onStateChange(id, state) {
        if (!state || this.stopped) {
            return;
        }
        try {
            await this.handleStateChange(id, state);
        } catch (e) {
            this.log.error(`Error handling ${id}: ${e.message}`);
        }
    }

    /**
     * @param {string} id state id
     * @param {ioBroker.State} state state
     */
    async handleStateChange(id, state) {
        if (id.startsWith(`${this.namespace}.`)) {
            if (state.ack) {
                return;
            }
            const rel = id.substring(this.namespace.length + 1);
            let m;
            if (rel === 'control.resync') {
                this.log.info('Resynchronization requested');
                await this.run(true);
                await this.setStateAsync(rel, state.val, true);
            } else if (rel === 'control.pause') {
                this.paused = isOn(state.val);
                await this.setStateAsync(rel, this.paused, true);
                this.log.info(this.paused ? 'Switching paused' : 'Switching resumed');
                await this.run(!this.paused);
            } else if ((m = /^zones\.([^.]+)\.mode$/.exec(rel))) {
                const mode = this.parseMode(state.val);
                this.zoneModes.set(m[1], mode);
                await this.setStateAsync(rel, mode, true);
                this.forgetZone(m[1]);
                await this.run(false);
            } else if ((m = /^programs\.([^.]+)\.enabled$/.exec(rel))) {
                const on = isOn(state.val);
                this.programEnabled.set(m[1], on);
                await this.setStateAsync(rel, on, true);
                await this.run(false);
            }
            return;
        }
        if (this.watchedIds.has(id)) {
            if (!state.ack && !this.cfg.acceptUnacknowledged) {
                return;
            }
            const back = id === this.cfg.presenceState && isOn(state.val);
            if (back) {
                this.log.info('Presence detected - resynchronizing lights');
            }
            await this.run(back);
        }
    }

    /**
     * Answers the admin UI with names for drop-downs.
     *
     * @param {ioBroker.Message} obj message
     */
    onMessage(obj) {
        if (!obj || !obj.command || !obj.callback) {
            return;
        }
        if (obj.command === 'getNames') {
            // Zone names from the (possibly unsaved) admin form plus the saved config
            const msg = obj.message && typeof obj.message === 'object' ? obj.message : {};
            const saved = Array.isArray(this.config.zones) ? this.config.zones.map(e => e && e.name) : [];
            const unique = new Set(
                [...(Array.isArray(msg.names) ? msg.names : []), ...saved]
                    .map(n => String(n || '').trim())
                    .filter(Boolean),
            );
            const names = [{ label: '-', value: '' }];
            unique.forEach(n => names.push({ label: n, value: n }));
            this.sendTo(obj.from, obj.command, names, obj.callback);
        }
    }

    // ------------------------------------------------------------------
    // Evaluation
    // ------------------------------------------------------------------

    /**
     * Runs an evaluation. Concurrent calls are merged.
     *
     * @param {boolean} force write all targets even if unchanged
     */
    async run(force) {
        if (this.stopped) {
            return;
        }
        this.pending = true;
        this.pendingForce = this.pendingForce || !!force;
        if (this.running) {
            return;
        }
        this.running = true;
        try {
            while (this.pending && !this.stopped) {
                const f = this.pendingForce;
                this.pending = false;
                this.pendingForce = false;
                await this.evaluate(f);
            }
        } catch (e) {
            this.log.error(`Evaluation failed: ${e.message}`);
        } finally {
            this.running = false;
            this.scheduleNext();
        }
    }

    /**
     * @param {string} text warning
     */
    warnOnce(text) {
        if (!this.warned.has(text)) {
            this.warned.add(text);
            this.log.warn(text);
        }
    }

    async readForeignStates() {
        const states = new Map();
        for (const id of this.watchedIds) {
            try {
                const st = await this.getForeignStateAsync(id);
                states.set(id, st && !st.ack && !this.cfg.acceptUnacknowledged ? null : st);
            } catch (e) {
                this.warnOnce(`Cannot read ${id}: ${e.message}`);
            }
        }
        return states;
    }

    /**
     * @param {boolean} force write all targets
     */
    async evaluate(force) {
        const now = Date.now();
        const nextTimes = [];
        const states = await this.readForeignStates();

        // Context for exceptions
        const stateValues = new Map();
        const calendars = new Map();
        for (const ex of this.cfg.exceptions) {
            const st = states.get(ex.sourceId);
            if (!st) {
                this.warnOnce(`Exception "${ex.name}": datapoint ${ex.sourceId} has no value`);
                continue;
            }
            if (ex.source === 'state') {
                stateValues.set(ex.sourceId, st.val);
            } else if (!calendars.has(ex.sourceId)) {
                try {
                    calendars.set(ex.sourceId, parseIcalTable(st.val));
                } catch (e) {
                    this.warnOnce(`Exception "${ex.name}": ${e.message}`);
                }
            }
        }
        const ctx = { stateValues, calendars };

        // Presence
        let present = true;
        let presenceLc = 0;
        if (this.cfg.presenceState) {
            const st = states.get(this.cfg.presenceState);
            if (st) {
                present = isOn(st.val);
                presenceLc = Number(st.lc) || now;
            } else {
                this.warnOnce(`Presence datapoint ${this.cfg.presenceState} has no value - assuming present`);
            }
        }
        await this.setIfChanged('info.present', present);

        // Programs
        const programStatus = new Map();
        for (const p of this.cfg.programs) {
            let active = this.programEnabled.get(p.id) !== false;
            let paused = false;
            if (active && p.activation === 'season') {
                active = inSeason(now, p.seasonStart, p.seasonEnd);
            } else if (active && p.activation === 'state') {
                const st = states.get(p.activationState);
                active = !!st && isOn(st.val);
            }
            if (active && p.presenceMode !== 'always') {
                const delayEnd = presenceLc + p.absenceDelay * MINUTE;
                if (p.presenceMode === 'present' && !present) {
                    if (now < delayEnd) {
                        nextTimes.push(delayEnd);
                    } else {
                        active = false;
                        paused = p.absenceAction === 'pause';
                    }
                } else if (p.presenceMode === 'absent') {
                    if (present) {
                        active = false;
                    } else if (now < delayEnd) {
                        active = false;
                        nextTimes.push(delayEnd);
                    }
                }
            }
            programStatus.set(p.id, { active, paused });
            if (this.programActive.get(p.id) !== active) {
                if (this.programActive.has(p.id)) {
                    this.log.info(`Program "${p.name}" ${active ? 'activated' : paused ? 'paused' : 'deactivated'}`);
                }
                this.programActive.set(p.id, active);
            }
            await this.setIfChanged(`programs.${p.id}.active`, active);
        }

        // Today info
        const today = startOfDay(now);
        const todayParts = [WEEKDAY_NAMES[today.getDay()]];
        for (const ex of this.cfg.exceptions) {
            if (this.scheduler.exceptionActive(ex, today, ctx)) {
                const target = ex.target === 'off' ? 'off' : `like ${WEEKDAY_NAMES[ex.target]}`;
                const scope = ex.zones.length ? ` (${ex.zones.join(', ')})` : '';
                todayParts.push(`${ex.name}: ${target}${scope}`);
            }
        }
        await this.setIfChanged('info.today', todayParts.join(' | '));

        // Zones
        const wanted = new Map();
        for (const zone of this.cfg.zones) {
            const mode = this.zoneModes.get(zone.id) || 0;
            let desired = null;
            let programName = '';
            let extended = false;
            let nextChange = null;

            if (mode === 1 || mode === 2) {
                desired = mode === 1;
                programName = `manual ${MODE_STATES[mode]}`;
            } else {
                const res = this.scheduler.evaluateZone(zone, now, ctx, programStatus);
                desired = res.desired;
                nextChange = res.nextChange;
                if (res.programId) {
                    const program = this.cfg.programs.find(p => p.id === res.programId);
                    programName = program ? program.name : res.programId;
                }
                if (res.programId && zone.extendState) {
                    const st = states.get(zone.extendState);
                    const trigger = st ? { on: isOn(st.val), lc: Number(st.lc) || now } : null;
                    const ext = applyExtension(zone, this.extStates.get(zone.id) || null, {
                        now,
                        scheduleOn: res.desired === true,
                        intervals: res.intervals,
                        trigger,
                    });
                    this.extStates.set(zone.id, ext.ext);
                    if (ext.started) {
                        this.log.info(`Zone "${zone.name}" stays on (trigger ${zone.extendState} active)`);
                    }
                    if (ext.ended) {
                        this.log.info(`Zone "${zone.name}": extension ended`);
                    }
                    extended = ext.on && res.desired !== true;
                    desired = ext.on;
                    if (ext.nextCheck) {
                        nextTimes.push(ext.nextCheck);
                    }
                } else {
                    this.extStates.delete(zone.id);
                }
            }
            if (nextChange) {
                nextTimes.push(nextChange);
            }

            await this.setIfChanged(`zones.${zone.id}.active`, desired === true);
            await this.setIfChanged(`zones.${zone.id}.program`, programName);
            await this.setIfChanged(`zones.${zone.id}.extended`, extended);
            await this.setIfChanged(`zones.${zone.id}.nextSwitch`, nextChange ? formatTs(nextChange) : '');

            const targets = await this.resolveTargets(zone);
            await this.setIfChanged(`zones.${zone.id}.targets`, JSON.stringify(targets));
            for (const id of targets) {
                const prev = wanted.get(id);
                if (prev && prev.conflict) {
                    continue;
                }
                if (prev && prev.desired !== desired && prev.desired !== null && desired !== null) {
                    this.warnOnce(
                        `Datapoint ${id} is used by zones "${prev.zone}" and "${zone.name}" with conflicting values`,
                    );
                    wanted.set(id, { desired: null, zone: zone.name, conflict: true });
                    continue;
                }
                if (!prev || prev.desired === null) {
                    wanted.set(id, { desired, zone: zone.name, conflict: false });
                }
            }
        }

        // Forget targets that are no longer assigned
        for (const id of [...this.lastDesired.keys()]) {
            if (!wanted.has(id)) {
                this.lastDesired.delete(id);
            }
        }

        if (!this.paused) {
            await this.switchTargets(wanted, force);
        }

        this.nextRunAt = nextTimes.length ? Math.min(...nextTimes) : null;
        this.scheduler.prune(now);
    }

    /**
     * @param {Map<string, {desired: boolean|null, zone: string}>} wanted target -> desired
     * @param {boolean} force write all
     */
    async switchTargets(wanted, force) {
        for (const [id, w] of wanted) {
            if (this.stopped) {
                return;
            }
            if (w.desired === null) {
                this.lastDesired.delete(id);
                continue;
            }
            if (!force && this.lastDesired.get(id) === w.desired) {
                continue;
            }
            try {
                const st = await this.getForeignStateAsync(id);
                if (!st || st.val !== w.desired) {
                    await this.setForeignStateAsync(id, w.desired, false);
                    this.log.info(`${w.zone} | ${w.desired ? 'ON' : 'OFF'} | ${id}`);
                }
                this.lastDesired.set(id, w.desired);
            } catch (e) {
                this.warnOnce(`Cannot switch ${id}: ${e.message}`);
            }
        }
    }

    /**
     * @param {string} zoneId zone
     */
    forgetZone(zoneId) {
        const cached = this.targetCache.get(zoneId);
        if (cached) {
            for (const id of cached.ids) {
                this.lastDesired.delete(id);
            }
        }
    }

    /**
     * Resolves switchable boolean datapoints of a zone (direct datapoints and
     * enum members). Devices/channels are resolved to their single switch state.
     *
     * @param {object} zone zone
     * @returns {Promise<string[]>} state ids
     */
    async resolveTargets(zone) {
        const cached = this.targetCache.get(zone.id);
        if (cached && Date.now() - cached.ts < TARGET_CACHE_MS) {
            return cached.ids;
        }
        const candidates = [...zone.stateIds];
        if (zone.enumId) {
            try {
                const en = await this.getForeignObjectAsync(zone.enumId);
                if (!en) {
                    this.warnOnce(`Zone "${zone.name}": function ${zone.enumId} not found - create it in the admin`);
                }
                const members = (en && en.common && en.common.members) || [];
                candidates.push(...members);
            } catch (e) {
                this.warnOnce(`Zone "${zone.name}": cannot read ${zone.enumId}: ${e.message}`);
            }
        }
        const result = [];
        for (const id of candidates) {
            if (result.includes(id)) {
                continue;
            }
            let obj;
            try {
                obj = await this.getForeignObjectAsync(id);
            } catch {
                obj = null;
            }
            if (!obj) {
                this.warnOnce(`Zone "${zone.name}": object ${id} not found`);
                continue;
            }
            if (obj.type === 'state') {
                if (obj.common && obj.common.type === 'boolean' && obj.common.write !== false) {
                    result.push(id);
                } else {
                    this.warnOnce(`Zone "${zone.name}": ${id} is not a writable boolean datapoint`);
                }
                continue;
            }
            if (['channel', 'device', 'folder'].includes(obj.type)) {
                const children = await this.getForeignObjectsAsync(`${id}.*`, 'state');
                const switches = Object.entries(children || {})
                    .filter(([, o]) => {
                        const c = (o && o.common) || {};
                        return c.type === 'boolean' && c.write !== false && /^switch(\.|$)/.test(c.role || '');
                    })
                    .map(([cid]) => cid);
                if (switches.length === 1) {
                    if (!result.includes(switches[0])) {
                        result.push(switches[0]);
                    }
                } else {
                    this.warnOnce(
                        `Zone "${zone.name}": no unique switch datapoint below ${id} (${switches.length} found${switches.length ? `: ${switches.join(', ')}` : ''}) - please assign the datapoint directly`,
                    );
                }
            }
        }
        this.targetCache.set(zone.id, { ts: Date.now(), ids: result });
        return result;
    }

    /**
     * @param {string} id relative id
     * @param {unknown} val value
     */
    async setIfChanged(id, val) {
        if (this.stateCache.get(id) === val) {
            return;
        }
        this.stateCache.set(id, val);
        await this.setStateAsync(id, val, true);
    }

    scheduleNext() {
        if (this.stopped) {
            return;
        }
        if (this.runTimer) {
            this.clearTimeout(this.runTimer);
        }
        const now = Date.now();
        // At least once per minute, aligned to the next full minute
        let at = Math.floor(now / MINUTE) * MINUTE + MINUTE + 500;
        if (this.nextRunAt && this.nextRunAt > now && this.nextRunAt < at) {
            at = this.nextRunAt + 50;
        }
        this.runTimer = this.setTimeout(
            () => {
                this.runTimer = null;
                this.run(false);
            },
            Math.max(200, at - now),
        );
    }
}

if (require.main !== module) {
    /**
     * @param {Partial<utils.AdapterOptions>} [options] adapter options
     */
    module.exports = options => new HolidayLights(options);
} else {
    new HolidayLights();
}
