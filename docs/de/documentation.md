# Dokumentation

[English](../en/documentation.md)

## Aufbau

Die Konfiguration besteht aus drei Bausteinen, die du in dieser Reihenfolge anlegst:

- **Zonen**: was geschaltet wird
- **Profile**: wann geschaltet wird
- **Programme**: welche Zone wann welches Profil nutzt

Dazu kommen **Allgemein** (Anwesenheit) und **Ausnahmen**.

## Allgemein

| Einstellung | Beschreibung |
|---|---|
| Anwesenheits-Datenpunkt | `true` = jemand zu Hause. Leer = immer anwesend |
| Auch unbestätigte Werte akzeptieren | Aus: nur vom schreibenden Adapter bestätigte Werte (`ack=true`) zählen für Anwesenheit, Programme und Ausnahmen. An: auch von Skripten oder Visualisierungen geschriebene Werte (`ack=false`) |

## Zonen

Jede Zone schaltet unabhängig von den anderen.

| Einstellung | Beschreibung |
|---|---|
| Aktiviert | Zone ein-/ausschalten |
| Name | Name der Zone, wird in den Programmen ausgewählt |
| Funktion (Enum) | Vorhandene Funktion wählen. Alle Mitglieder werden geschaltet. Der Adapter legt keine Funktionen an, vorher im Admin erstellen |
| Datenpunkte | Einzelne Datenpunkte. Geräte und Kanäle werden auf ihren einzigen Schalter aufgelöst |
| Verlängerung durch (z. B. Schalter) | Datenpunkt, der die Zone nach dem Zeitfenster anlässt |
| Verlängerungsmodus | *Nur wenn bei Fensterende aktiv* oder *Auch bei späterem Einschalten* |
| Nachlaufzeit (Minuten) | Wie lange die Zone nach dem Fensterende noch an bleibt |
| Höchstens verlängern bis | Späteste Uhrzeit für die Verlängerung |

Funktion und Datenpunkte lassen sich kombinieren.

## Profile

Ein Profil ist ein benannter Satz Zeitfenster.

| Einstellung | Beschreibung |
|---|---|
| Name | Name des Profils |
| Modus | *Feste Zeitfenster* oder *Zufall (Anwesenheitssimulation)* |
| Fenster 1–6 von / bis | Start und Ende je als Uhrzeit oder Sonnenereignis mit Versatz (min). Das nächste Fenster erscheint, sobald das vorherige gesetzt ist |

Endet ein Fenster vor dem Start, läuft es über Mitternacht. Die Sonnenzeiten nutzen den Standort aus den ioBroker-Systemeinstellungen. Verfügbare Sonnenereignisse: Nachtende, Nautische Morgendämmerung, Morgendämmerung, Sonnenaufgang, Ende Sonnenaufgang, Ende goldene Stunde, Sonnenhöchststand, Goldene Stunde, Beginn Sonnenuntergang, Sonnenuntergang, Abenddämmerung, Nautische Abenddämmerung, Nacht und Tiefster Sonnenstand.

### Zufallsmodus

| Einstellung | Beschreibung |
|---|---|
| Zufallsversatz Start/Ende (± min) | Start und Ende des Fensters werden zufällig verschoben |
| Pause min / max (min) | Zufällige Pause zwischen den Schaltgelegenheiten |
| Wahrscheinlichkeit (%) | Chance, dass bei einer Gelegenheit eingeschaltet wird |
| Einschaltdauer min / max (s) | Zufällige Dauer eines Einschaltvorgangs |
| Mindestens einschalten | Wird das Minimum bis kurz vor Fensterende nicht erreicht, wird eingeschaltet |
| Höchstens einschalten | 0 = unbegrenzt |

Der Plan wird einmal pro Tag und Fenster erzeugt, ein Neustart ändert ihn nicht. Beispiel: Fenster 10:00–16:00, Versatz ±20 min, Pause 10–30 min, Wahrscheinlichkeit 70 %, Dauer 10–500 s, 1–10 Mal.

## Programme

Ein Programm legt fest, wann es aktiv ist und welche Zone welches Profil bekommt. **Die Reihenfolge ist die Priorität**: Steuern mehrere aktive Programme dieselbe Zone, gewinnt das oberste.

| Einstellung | Beschreibung |
|---|---|
| Aktiv | *Immer*, *Saison* oder *Solange Datenpunkt true ist* |
| Aktivierungs-Datenpunkt | Bei *Solange Datenpunkt true ist* |
| Saisonbeginn / Saisonende | Datum oder *1. Advent* als Beginn |
| Anwesenheit | *Anwesenheit ignorieren*, *Nur wenn jemand zu Hause ist* oder *Nur wenn niemand zu Hause ist* |
| Bei Abwesenheit | *Ausschalten* oder *Pausieren* |
| Verzögerung (Minuten) | Wartezeit, bevor auf Abwesenheit reagiert wird |

### Zonen im Programm

Mit **Zone hinzufügen** wird eine Zone zugeordnet. Die Zonenkarte lässt sich auf- und zuklappen. Pro Zone wählst du *täglich*, *Mo–Fr / Sa–So* oder *jeden Wochentag einzeln*. Pro Tag gibt es:

- ein **Profil**
- **Eigene Zeiten**: bis zu sechs Fenster direkt an der Zone, ohne Profil
- **(aus)**: die Zone bleibt an diesem Tag aus
- **-**: nichts gesetzt, die Zone bleibt an diesem Tag ebenfalls aus. Ist an keinem Tag etwas gesetzt, steuert das Programm die Zone gar nicht

## Ausnahmen

Ein Tag wird wie ein anderer Wochentag behandelt, solange die Quelle zutrifft. Die erste passende Ausnahme gewinnt.

| Einstellung | Beschreibung |
|---|---|
| Quelle | *Datenpunkt* oder *Kalender (ical)* |
| Datenpunkt / ical data.table | Datenpunkt bzw. `data.table` des ical-Adapters |
| Stichwörter (kommagetrennt) | Beim Kalender müssen alle im Eintrag vorkommen |
| Behandeln wie | Ein Wochentag oder *Alles aus* |
| Zonen (leer = alle) | Auf einzelne Zonen begrenzen |

## Datenpunkte des Adapters

| Datenpunkt | Beschreibung |
|---|---|
| `info.today` | Wochentag und aktive Ausnahmen |
| `info.present` | Anwesenheit, wie vom Adapter verwendet |
| `info.configErrors` | Ungültige Konfigurationszeilen |
| `control.pause` | Alles Schalten pausieren |
| `control.resync` | Alle Lichter neu schreiben |
| `zones.<Zone>.mode` | 0 = Auto, 1 = dauerhaft an, 2 = dauerhaft aus |
| `zones.<Zone>.active` | Zone soll an sein |
| `zones.<Zone>.program` | Programm, das die Zone steuert |
| `zones.<Zone>.nextSwitch` | Nächste geplante Änderung |
| `zones.<Zone>.extended` | Durch die Verlängerung an gehalten |
| `zones.<Zone>.targets` | Aufgelöste Datenpunkte |
| `programs.<Programm>.enabled` | Programm zur Laufzeit ein-/ausschalten |
| `programs.<Programm>.active` | Programm ist gerade aktiv |

Ein manuelles Schalten bleibt bis zur nächsten geplanten Änderung bestehen.

## Beispiel: Baum und Außenbeleuchtung

- **Zonen**: *Baum* und *Außenbeleuchtung*, je mit Funktion oder Datenpunkten
- **Profile**: *Baum* mit Fenster 1 `06:30`–`08:00` und Fenster 2 `Sonnenuntergang`–`22:00`, *Außen* mit `Sonnenuntergang`–`23:00`, *Simulation* im Zufallsmodus mit `Sonnenuntergang`–`23:00`
- **Programm Weihnachten**: *Saison* vom 1. Advent bis 6. Januar, Anwesenheit *Nur wenn jemand zu Hause ist*, Baum mit Profil *Baum*, Außenbeleuchtung mit Profil *Außen*
- **Programm Urlaub**: *Solange Datenpunkt true ist* (Urlaubsschalter), Anwesenheit *Nur wenn niemand zu Hause ist*, beide Zonen mit Profil *Simulation*. Steht in der Reihenfolge über Weihnachten
