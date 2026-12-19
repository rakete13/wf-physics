# WF Physics

Physik per Attribut für Webflow: Elemente **fallen**, **steigen**, **prallen ab** oder **fliegen hinaus**, mit Schwerkraft, Gewicht, Reibung, Drehung und echter Kollision. Eigene, kleine Engine (Prinzip Box2D-Lite), keine Abhängigkeiten, ohne GSAP. Begleiter zu [WF Anim](https://github.com/rakete13/wf-anim), [WF Slider](https://github.com/rakete13/wf-slider), [WF FX](https://github.com/rakete13/wf-fx) und [WF Page Transition](https://github.com/rakete13/wf-page-transition).

**Demo:** https://rakete13.github.io/wf-physics/

## Einbau

Eine Zeile in den **Head Code** der Site (Site Settings → Custom Code → Head Code), damit beim Laden nichts aufblitzt:

```html
<script src="https://cdn.jsdelivr.net/gh/rakete13/wf-physics@1.0.0/src/wf-physics.min.js"></script>
```

Alternativ ohne CDN: den Inhalt von [`webflow/head-code.html`](webflow/head-code.html) in den Head Code kopieren (~17.500 Zeichen).

Dann `data-physics` an einen Container. **Seine Kinder werden zu Körpern**: Tags, Wörter, Logos, Icons, kleine Bilder. Der Container braucht eine **feste Höhe** (z. B. `100vh`), sonst hat die Welt keinen Boden.

```
container   data-physics="fall"
  ├─ tag  Webdesign
  ├─ tag  Branding
  ├─ dot
  └─ …
```

## Modi

| `data-physics` | Verhalten |
|---|---|
| `fall` (Standard) | Schwerkraft nach unten, die Teile fallen von oben herein und stapeln sich am Boden |
| `rise` | Schwerkraft nach oben, wie Ballons: von unten herein, sammeln sich oben |
| `bounce` | Keine Schwerkraft, die Teile fliegen und prallen endlos von allen Wänden und voneinander ab |
| `fly-out` | Keine Wände, die Teile fliegen aus der Mitte in alle Richtungen aus dem Bild (mit `loop` kommen sie wieder) |

## Formen

Werden automatisch aus dem Element gelesen:

| Element | Form |
|---|---|
| eckig | **Rechteck** (mit Drehung) |
| rund und quadratisch (`border-radius: 50%`) | **Kreis** |
| rund und länglich (`border-radius: 999px`, Tags, Pillen) | **Kapsel** |

**Gewicht** ergibt sich aus der Fläche: größere Teile sind schwerer und schieben kleinere weg. Pro Teil anpassbar mit `data-physics-density`.

## Optionen

Alle am Container:

| Attribut | Standard | Wirkung |
|---|---|---|
| `data-physics-gravity` | `1` | Stärke der Schwerkraft (`fall`, `rise`) |
| `data-physics-bounce` | je Modus | Abprallen, `0` (gar nicht) bis `1` (voll) |
| `data-physics-friction` | je Modus | Reibung beim Rutschen, `0` bis `1` |
| `data-physics-density` | `1` | Gewicht aller Teile; auch an einzelnen Kindern |
| `data-physics-air` | je Modus | Luftwiderstand, bremst alles |
| `data-physics-speed` | `320` / `600` | Tempo in px/s (`bounce`, `fly-out`) |
| `data-physics-count` | Anzahl Kinder | Mehr als Kinder da sind: sie werden geklont |
| `data-physics-count-mobile` | wie `count` | Anzahl auf Handys (bis 767px) |
| `data-physics-rate` | je Modus | Teile pro Sekunde beim Hereinkommen, `0` = alle auf einmal |
| `data-physics-spawn` | je Modus | Woher: `top`, `bottom`, `inside`, `center` |
| `data-physics-start` | `view` | `view` (sichtbar), `load` (sofort), `click` (Klick auf den Container) |
| `data-physics-delay` | `0` | Verzögerung vor dem Start in Sekunden |
| `data-physics-rotate` | an | `false`: Teile drehen sich nicht (gut für lange Texte) |
| `data-physics-drag` | aus | Teile mit Maus und Finger greifen und werfen |
| `data-physics-loop` | aus | `fall`/`rise`: Stapel fällt nach einer Pause hinaus und kommt neu; `fly-out`: Teile kommen wieder |
| `data-physics-pause` | `2` | Loop: so viele Sekunden liegt der Stapel |

Standardwerte je Modus: `fall`/`rise` bounce `0.25`, friction `0.5`, air `0.05` · `bounce` bounce `1`, friction `0`, air `0` · `fly-out` bounce `0.5`, friction `0.2`, air `0`.

## In WordPress (rakete-start)

Im Block-Editor als Klassen am Container (Erweitert → Zusätzliche CSS-Klasse(n)), Name und Wert durch zwei Bindestriche getrennt:

```
data-physics--fall data-physics-count--30 data-physics-drag
```

## JavaScript

```js
const p = WFPhysics.get(el); // Steuerung eines Containers
p.play();   // starten (z. B. bei start="click" per eigenem Button)
p.pause();
p.reset();  // alles neu hereinwerfen
p.shake();  // kleiner Stoß in alle Richtungen, p.shake(2) stärker
p.destroy();

WFPhysics.init(scope); // nach dem Nachladen von Inhalten (z. B. CMS, Filter)
```

## Verhalten und Barrierefreiheit

- Die Physik läuft nur, solange der Container sichtbar ist und der Tab offen ist. Liegt alles still, hält die Schleife an.
- Bei Größenänderung wandern die Wände mit, die Teile bleiben im Container.
- Bei **„Bewegung reduzieren“** wird nicht animiert: Die Teile liegen sofort in ihrer Endposition (bei `fall` als fertiger Stapel).
- Geklonte Teile sind für Screenreader unsichtbar, ihre Links und Buttons sind nicht fokussierbar.
- Beim Greifen wird ein Link im Teil nur geöffnet, wenn es nicht gezogen wurde.
- Hinweise in der Konsole mit `?wfp-debug` an der URL oder `window.WFPhysicsConfig = { debug: true }` vor dem Script.

## Bauen

```
node build.js
```

Erzeugt `src/wf-physics.min.js` (CDN), `docs/wf-physics.min.js` (Demo) und `webflow/head-code.html`.
