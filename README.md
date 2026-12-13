# Liegestütze

Zählt Liegestütze mit der Frontkamera eines iPhones, das flach unter deinem
Gesicht liegt. Eine Web-App für den Homescreen: kostenlos, läuft nicht ab,
alles bleibt auf dem Handy.

## Wie gemessen wird

Die Gesichtserkennung (MediaPipe, BlazeFace) findet dein Gesicht in jedem
Kamerabild. Halbiert sich der Abstand zur Kamera, wird das Gesicht im Bild
doppelt so groß. Also ist `Größe oben / Größe jetzt` deine Höhe über dem
Handy, als Anteil der Höhe mit gestreckten Armen:

- Zu Beginn: Arme strecken, kurz still halten. Das ist "oben" (1,0).
- Gezählt wird, wenn du tief genug warst und wieder ganz hoch kommst
  (über 0,86).
- Wie tief: locker 0,55, normal 0,45, streng 0,35.
- Ganz unten ist das Gesicht zu nah für die Kamera, es verschwindet oder
  wird vom Bildrand abgeschnitten. Das zählt als "direkt über dem Handy".
- Zu flach oder nicht ganz hoch: wird angezeigt und nicht gezählt.
- Aufstehen (Gesicht weg oder weit weg, 6 Sekunden) beendet den Satz.

Die Logik steht in `js/counter.js` und ist ohne Kamera getestet.

## Dateien

```
index.html, css/app.css   die App, eine Seite
js/app.js                 Bildschirme, Satz, Verlauf
js/counter.js             zählt aus der Gesichtsgröße (reine Logik)
js/tracker.js             Frontkamera und Gesichtserkennung
js/store.js               Sätze, Ziel, Serie in localStorage
js/sim.js                 simulierter Satz ohne Kamera (?sim=reps)
sw.js                     Offline-Cache; VERSION bei jeder Änderung hochzählen
vendor/mediapipe/         MediaPipe tasks-vision 1.4.0, lokal statt CDN
models/                   blaze_face_short_range.tflite
test/                     node --test
```

Kein Build-Schritt. `node_modules/` nur, um `vendor/` zu aktualisieren.

## Lokal

```bash
node serve.mjs 4350
```

http://localhost:4350/ (mit `?sim=reps` ein simulierter Satz).
Tests: `npm test`.

Auf dem iPhone braucht die Kamera https, deshalb geht der lokale Server dort
nicht. Die App muss unter einer https-Adresse liegen.

## Aufs iPhone

1. Adresse in Safari öffnen.
2. Teilen, "Zum Home-Bildschirm".
3. Vom Homescreen öffnen, Kamera erlauben.

Die Daten gehören zur Adresse. Zieht die App um, vorher unter
Einstellungen "Sichern" und an der neuen Adresse "Einspielen".

## Bekannte Grenzen

- Die Gesichtserkennung braucht ein Gesicht ab etwa einem Fünftel der
  Bildbreite. Liegt das Handy zu weit weg oder schaust du stark nach vorn,
  verliert sie es oben. "Messwerte zeigen" in den Einstellungen zeigt, was
  die App sieht.
- Gemessen wird der Kopf, nicht die Brust. Das Handy gehört unter das
  Gesicht.
