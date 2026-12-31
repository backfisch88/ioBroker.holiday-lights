![Logo](admin/holiday-lights.png)

# ioBroker.holiday-lights

[![NPM version](https://img.shields.io/npm/v/iobroker.holiday-lights.svg)](https://www.npmjs.com/package/iobroker.holiday-lights)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Zone-based light scheduling for ioBroker: Christmas lights, fairy lights in the kids' rooms, garden lights or a random presence simulation while on vacation.

## Features

- Zones switch independently. Targets are datapoints or an ioBroker function (enum); devices and channels are resolved to their switch datapoint
- Day profiles: named time windows (up to six per profile), borders as time or sun event with offset, windows may run past midnight
- Programs (e.g. Christmas, Vacation): active always, during a season (e.g. first Sunday of Advent until 6 January) or while a datapoint is true. The order is the priority
- Per program and zone: one profile daily, Mon–Fri / Sat–Sun or each weekday separately. Per day a profile, own time windows or off
- Exceptions: a datapoint (e.g. child is sick) or an iCal calendar entry (e.g. daycare closed) makes the day behave like another weekday or switches off, optionally only for some zones
- Presence per program: only when someone is home (switch off or pause on absence, optional delay), only when nobody is home (simulation) or ignore it
- Extension: keep a zone on after its window while a trigger datapoint (e.g. a switch) is active, with a run-on time
- Random mode: random window borders, random gaps, probability per switching opportunity, random on duration and min/max switch-ons per window
- A manual switch is kept until the next scheduled change

## Documentation

[English](docs/en/documentation.md) | [Deutsch](docs/de/documentation.md)

## Configuration

1. **Zones**: create zones, pick a function and/or add datapoints, optionally an extension trigger.
2. **Profiles**: create the time windows. The next window field appears once the previous one is set.
3. **Programs**: choose activation and presence behaviour, then add zones with *+ Zone* and open a zone card to set its profiles per day.
4. **Exceptions**: optional "handle day like …" rules.

Sun times use the location from the ioBroker system settings.

### Random mode

Example: window 10:00–16:00, offset ±20 min, gap 10–30 min, probability 70 %, on 10–500 s, 1–10 times.
The window starts e.g. at 09:52. At every opportunity the light is switched on with 70 % probability for a random duration; the next opportunity follows 10–30 minutes after switching off. If the minimum count has not been reached shortly before the window end, a switch-on is forced. The plan is generated once per day and window, so a restart does not change it.

## States

| State | Description |
| --- | --- |
| `info.today` | weekday and active exceptions |
| `info.present` | presence as used by the adapter |
| `info.configErrors` | invalid configuration rows |
| `control.pause` | pause all switching |
| `control.resync` | write all lights again |
| `zones.<zone>.mode` | 0 = auto, 1 = permanently on, 2 = permanently off |
| `zones.<zone>.active` | zone should be on |
| `zones.<zone>.program` | program controlling the zone |
| `zones.<zone>.nextSwitch` | next scheduled change |
| `zones.<zone>.extended` | kept on by the extension trigger |
| `zones.<zone>.targets` | resolved datapoints |
| `programs.<program>.enabled` | switch a program on/off at runtime |
| `programs.<program>.active` | program currently active |

## Requirements

- Node.js >= 22
- js-controller >= 6.0.11
- Admin >= 8.3.15

## Changelog

### **WORK IN PROGRESS**

### 0.1.2 (2026-12-30)
- (backfisch88) Foreign states need ack=true, option "Also accept unconfirmed values"
- (backfisch88) Disabled zones and programs keep their objects, objects with custom settings are never deleted
- (backfisch88) Added common.docs and translations, resync is acknowledged

### 0.1.1 (2026-12-18)
- (backfisch88) Repository checker fixes
- (backfisch88) Functions are no longer created by the adapter, legacy migration removed
- (backfisch88) Function list shows member count, log lists found datapoints


Older changes can be found in [CHANGELOG_OLD.md](CHANGELOG_OLD.md).

## License

MIT License

Copyright (c) 2026-2027 Henrik Schönhofen (backfisch88) <henrik.schoenhofen@icloud.com>

See [LICENSE](LICENSE) for the full license text.
