'use strict';

const path = require('node:path');
const assert = require('node:assert');
const { tests } = require('@iobroker/testing');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Start the adapter in a test environment
tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('Switching', getHarness => {
            it('switches an assigned datapoint on according to the schedule', async function () {
                this.timeout(60000);
                const harness = getHarness();
                const targetId = '0_userdata.0.testLight';
                await harness.objects.setObjectAsync(targetId, {
                    type: 'state',
                    common: { name: 'Test light', type: 'boolean', role: 'switch', read: true, write: true },
                    native: {},
                });
                await harness.states.setStateAsync(targetId, { val: false, ack: true });

                await harness.changeAdapterConfig('holiday-lights', {
                    native: {
                        presenceState: '',
                        zones: [{ enabled: true, name: 'Test Zone', dps: [targetId] }],
                        profiles: [
                            {
                                name: 'All day',
                                mode: 'fixed',
                                w1StartType: 'time',
                                w1Start: '00:00:00',
                                w1EndType: 'time',
                                w1End: '00:00:00',
                            },
                        ],
                        programs: [
                            {
                                enabled: true,
                                name: 'Test',
                                activation: 'always',
                                presenceMode: 'always',
                                zones: [{ zone: 'Test Zone', days: 'daily', daily: 'All day' }],
                            },
                        ],
                        exceptions: [],
                    },
                });
                await harness.startAdapterAndWait();
                await wait(3000);

                const target = await harness.states.getStateAsync(targetId);
                assert.strictEqual(target && target.val, true);
                const active = await harness.states.getStateAsync('holiday-lights.0.zones.test_zone.active');
                assert.strictEqual(active && active.val, true);
                const errors = await harness.states.getStateAsync('holiday-lights.0.info.configErrors');
                assert.strictEqual(errors && errors.val, '');
            });

            it('answers the name requests of the admin', async () => {
                const harness = getHarness();
                await harness.enableSendTo();
                const ask = (command, message) =>
                    new Promise(resolve => harness.sendTo('holiday-lights.0', command, message, resolve));
                const names = await ask('getNames', { kind: 'zones', names: ['Extra'] });
                assert.ok(names.some(n => n.value === 'Extra'));
            });
        });
    },
});
