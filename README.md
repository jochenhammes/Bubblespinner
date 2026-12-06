# Orbit Pop

Ein schlichtes Arcade-Spiel im Genre „rotierender Bubble-Shooter“ als statische Web-App –
läuft auf Desktop, iPad und iPhone (auch als App vom Home-Bildschirm, offline-fähig).

**Live:** https://jochenhammes.github.io/Bubblespinner/

## Spielprinzip
- Ein Cluster aus Kugeln dreht sich um einen festen Kern. Jeder Treffer gibt ihm Drehimpuls –
  je nachdem, wo du triffst, dreht er sich links- oder rechtsherum.
- Drei oder mehr gleiche Farben platzen. Alles, was danach keine Verbindung zum Kern mehr hat, fällt ab (Bonuspunkte).
- Fehlschüsse lassen den Cluster wachsen (Punkte rechts neben der Kanone). Berührt eine Kugel den Spielfeldrand
  (auch durch Weiterdrehen nach einem Treffer): Spielende.
- Ist nur noch der Kern übrig, ist das Level geschafft.

## 3D-Ansicht
Umschaltbar im Startbildschirm oder in der Pause (**2D / 3D**). Dasselbe Spiel auf einem abgenutzten Tisch in einem
düsteren Hinterzimmer (three.js): eine einzelne, leicht flackernde Hängelampe, Dunst und Staub im Licht,
verschmierte Kugeln, zerkratzte, fleckige Unterlage aus grau-blauem Metall, angelaufene Messingbanden – alle Texturen prozedural.
Post-Pass mit leichter Unschärfe überall, stärkerer Tiefenunschärfe, Vignette, Filmkorn und leichten Farbsäumen.
Zwei Finger bzw. Rechtsklick-Ziehen schwenken die Kamera, Pinch bzw. Mausrad zoomen, der Zentrieren-Button oben rechts (oder Doppelklick) setzt sie zurück.
„Einfache 3D-Grafik“ schaltet Schatten und Post-Processing für ältere Geräte ab. three.js wird nur geladen,
wenn 3D gewählt ist; ohne WebGL bleibt es bei 2D. Die Techniken sind aus dem 3D-Tisch von
[jochenhammes/texasholdem](https://github.com/jochenhammes/texasholdem) übernommen und angepasst.

## Optionen
- **Tauschen erlauben** (standardmäßig aus): Die Farben kommen zufällig, die kleine Kugel zeigt nur die nächste Farbe.
  Eingeschaltet lassen sich aktuelle und nächste Kugel tauschen (antippen bzw. X).

### Zielhilfe
Standardmäßig zeigt die Flugbahnvorschau nur ein kurzes, gerades Stück ohne Abpraller.
Mit **„Lange Zielhilfe mit Abprallern“** (Startbildschirm oder Pause) reicht sie über Wandabpraller bis zum Cluster.

## Steuerung
| | Touch | Maus | Tastatur |
|---|---|---|---|
| Zielen | Ziehen | Bewegen | ← / → |
| Schießen | Loslassen | Klicken | Leertaste |
| Tauschen (falls erlaubt) | Kleine Kugel antippen | Kleine Kugel klicken | X |
| Pause | ‖ oben rechts | ‖ oben rechts | P / Esc |

## Entwicklung
Kein Build-Step, kein Framework: Vanilla JS (ES-Module) + Canvas 2D in `site/`.
Für die 3D-Ansicht liegt three.js (r160, MIT) unter `site/vendor/`.

```bash
python3 -m http.server -d site 8000
# → http://localhost:8000  (mit ?debug ist der Spielzustand als window.__g erreichbar)
```

## Deployment
`.github/workflows/pages.yml` prüft die JS-Syntax und deployed `site/` bei jedem Push auf `main` nach GitHub Pages.
Einmalig nötig: **Settings → Pages → Source: „GitHub Actions“**.
