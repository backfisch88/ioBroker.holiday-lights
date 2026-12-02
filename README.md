<img src="admin/holiday-lights.png" width="96" alt="Holiday Lights logo">

# ioBroker.holiday-lights

Zone-based light scheduling for ioBroker: Christmas lights, fairy lights in the kids' rooms, garden lights or a random presence simulation while you are on vacation.

I started this as a JavaScript script for my Christmas lights (tree, hallway, the kids' rooms with a break while my son is at daycare, the tree staying on while the TV runs). This adapter turns it into something configurable.

## Features

- **Zones** – every zone switches independently. Assign datapoints directly or use a function (enum); devices/channels are resolved to their single switch datapoint.
- **Day profiles** – named time windows (up to six per profile, e.g. 07:00–07:30 and 13:00–19:00). Each border is a time or a sun event with an offset (sunrise, sunset, dusk, …); windows can run past midnight.
- **Programs** (e.g. *Christmas*, *Vacation*) – active always, during a season (e.g. first Sunday of Advent until 6 January) or while a datapoint is true. Order = priority.
- **Zones per program** – each program lists its zones: daily one profile, Mon–Fri / Sat–Sun, or every weekday separately. Per day: a profile, own time windows or *off*.
- **Exceptions** – a datapoint (e.g. "child is sick") or an ical calendar entry (e.g. daycare closed) makes the day behave like another weekday or switches everything off, optionally only for some zones.
- **Presence** – per program: only when someone is at home (switch off or pause on absence, optional delay), only when nobody is at home (simulation), or ignore presence.
- **Extension** – keep a zone on after its window while a trigger datapoint is active (e.g. a switch), plus a run-on time. Either only if the trigger was on at the window end, or also when switched on later (optionally limited to a time).
- **Random mode** – presence simulation with a random offset of the window borders, random gaps between switching opportunities, a probability per opportunity, random on duration (seconds) and a min/max number of switch-ons per window.
- Manual switching of a light is kept until the next scheduled change.

## Configuration

1. **Zones**: create zones, pick a function (or create a new one) and/or add datapoints, optionally an extension trigger.
2. **Profiles**: create the time windows. The next window field appears once the previous one is set.
3. **Programs**: choose activation and presence behaviour, then add zones with *+ Zone* and open a zone card to set its profiles per day.
4. **Exceptions**: optional "handle day like …" rules.

The drop-downs also show names that are not saved yet. If the instance is not running, they turn into text fields.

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

### 0.1.0 (2026-12-02)
- (backfisch88) Initial release

## License

MIT License

Copyright (c) 2026 backfisch88

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
