# Documentation

[Deutsch](../de/documentation.md)

## Structure

The configuration consists of three building blocks, created in this order:

- **Zones**: what is switched
- **Profiles**: when it is switched
- **Programs**: which zone uses which profile and when

Plus **General** (presence) and **Exceptions**.

## General

| Setting | Description |
|---|---|
| Presence datapoint (true = someone at home) | `true` = someone is at home. Empty = always present |
| Also accept unconfirmed values | Off: only values confirmed by the writing adapter (`ack=true`) count for presence, programs and exceptions. On: values written by scripts or visualizations (`ack=false`) count too |

## Zones

Every zone switches independently.

| Setting | Description |
|---|---|
| Enabled | Switch the zone on/off |
| Name | Name of the zone, selected in the programs |
| Function (enum) | Pick an existing function. All members are switched. The function is not created by the adapter, create it in the admin first |
| Datapoints | Single datapoints. Devices and channels are resolved to their single switch |
| Extension trigger (e.g. switch) | Datapoint that keeps the zone on after its window |
| Extension mode | *Only if active at window end* or *Also if switched on later* |
| Run-on time (minutes) | How long the zone stays on after the window end |
| Extend at most until | Latest time for the extension |

Function and datapoints can be combined.

## Profiles

A profile is a named set of time windows.

| Setting | Description |
|---|---|
| Name | Name of the profile |
| Mode | *Fixed windows* or *Random (presence simulation)* |
| Window 1–6 from / to | Start and end, each a time or a sun event with offset (min). The next window appears once the previous one is set |

A window that ends before its start runs past midnight. Sun times use the location from the ioBroker system settings. Available sun events: Night end, Nautical dawn, Dawn, Sunrise, Sunrise end, Golden hour end, Solar noon, Golden hour, Sunset start, Sunset, Dusk, Nautical dusk, Night and Nadir.

### Random mode

| Setting | Description |
|---|---|
| Random offset of start/end (± min) | Start and end of the window are shifted randomly |
| Gap min / max (min) | Random gap between switching opportunities |
| Probability (%) | Chance that the light is switched on at an opportunity |
| On duration min / max (s) | Random duration of a switch-on |
| Switch on at least | If the minimum is not reached shortly before the window end, a switch-on is forced |
| Switch on at most (0 = unlimited) | 0 = unlimited |

The plan is generated once per day and window, so a restart does not change it. Example: window 10:00–16:00, offset ±20 min, gap 10–30 min, probability 70 %, duration 10–500 s, 1–10 times.

## Programs

A program defines when it is active and which zone gets which profile. **The order is the priority**: if several active programs control the same zone, the topmost wins.

| Setting | Description |
|---|---|
| Active | *Always*, *Season* or *While datapoint is true* |
| Activation datapoint | For *While datapoint is true* |
| Season start / Season end | Date, or *First Sunday of Advent* as start |
| Presence | *Ignore presence*, *Only when someone is at home* or *Only when nobody is at home* |
| On absence | *Switch off* or *Pause* |
| Delay (minutes) | Wait time before reacting to absence |

### Zones in a program

Add a zone with **Add zone**. The zone card can be folded and unfolded. Per zone choose *daily*, *Mon–Fri / Sat–Sun* or *every weekday separately*. Per day there is:

- a **profile**
- **Own times**: up to six windows directly on the zone, no profile needed
- **(off)**: the zone stays off that day
- **-**: nothing set, the zone also stays off that day. If nothing is set on any day, the program does not control the zone at all

## Exceptions

A day is handled like another weekday while the source applies. The first matching exception wins.

| Setting | Description |
|---|---|
| Source | *Datapoint* or *Calendar (ical)* |
| Datapoint / ical data.table | Datapoint or `data.table` of the ical adapter |
| Keywords (comma separated) | For the calendar, all must appear in the entry |
| Handle like | A weekday or *Everything off* |
| Zones (empty = all) | Limit to single zones |

## Adapter states

| State | Description |
|---|---|
| `info.today` | Weekday and active exceptions |
| `info.present` | Presence as used by the adapter |
| `info.configErrors` | Invalid configuration rows |
| `control.pause` | Pause all switching |
| `control.resync` | Write all lights again |
| `zones.<zone>.mode` | 0 = auto, 1 = permanently on, 2 = permanently off |
| `zones.<zone>.active` | Zone should be on |
| `zones.<zone>.program` | Program controlling the zone |
| `zones.<zone>.nextSwitch` | Next scheduled change |
| `zones.<zone>.extended` | Kept on by the extension |
| `zones.<zone>.targets` | Resolved datapoints |
| `programs.<program>.enabled` | Switch a program on/off at runtime |
| `programs.<program>.active` | Program is currently active |

A manual switch is kept until the next scheduled change.

## Example: tree and outdoor lights

- **Zones**: *Tree* and *Outdoor*, each with a function or datapoints
- **Profiles**: *Tree* with window 1 `06:30`–`08:00` and window 2 `Sunset`–`22:00`, *Outdoor* with `Sunset`–`23:00`, *Simulation* in random mode with `Sunset`–`23:00`
- **Program Christmas**: *Season* from First Sunday of Advent to 6 January, presence *Only when someone is at home*, tree with profile *Tree*, outdoor with profile *Outdoor*
- **Program Vacation**: *While datapoint is true* (vacation switch), presence *Only when nobody is at home*, both zones with profile *Simulation*. Placed above Christmas in the order
