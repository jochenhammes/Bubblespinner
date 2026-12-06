# Orbit Pop

Ein schlichtes Arcade-Spiel im Genre „rotierender Bubble-Shooter“ als statische Web-App –
läuft auf Desktop, iPad und iPhone (auch als App vom Home-Bildschirm, offline-fähig).

**Live:** https://jochenhammes.github.io/bubblespinner/

## Spielprinzip
- Ein Cluster aus Kugeln dreht sich um einen festen Kern. Jeder Treffer gibt ihm Drehimpuls –
  je nachdem, wo du triffst, dreht er sich links- oder rechtsherum.
- Drei oder mehr gleiche Farben platzen. Alles, was danach keine Verbindung zum Kern mehr hat, fällt ab (Bonuspunkte).
- Fehlschüsse lassen den Cluster wachsen (Punkte rechts neben der Kanone). Berührt er den gestrichelten Kreis: Spielende.
- Ist nur noch der Kern übrig, ist das Level geschafft.

## Steuerung
| | Touch | Maus | Tastatur |
|---|---|---|---|
| Zielen | Ziehen | Bewegen | ← / → |
| Schießen | Loslassen | Klicken | Leertaste |
| Tauschen | Kleine Kugel antippen | Kleine Kugel klicken | X |
| Pause | ‖ oben rechts | ‖ oben rechts | P / Esc |

## Entwicklung
Kein Build-Step, kein Framework: Vanilla JS (ES-Module) + Canvas 2D in `site/`.

```bash
python3 -m http.server -d site 8000
# → http://localhost:8000  (mit ?debug ist der Spielzustand als window.__g erreichbar)
```

## Deployment
`.github/workflows/pages.yml` prüft die JS-Syntax und deployed `site/` bei jedem Push auf `main` nach GitHub Pages.
Einmalig nötig: **Settings → Pages → Source: „GitHub Actions“**.
