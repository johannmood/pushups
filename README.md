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

## Wenig Licht

Johann, 21.12.2026: "Wenn es etwas dunkler ist, dann zählt die nicht." Die
Kamera sah ihn beim Runtergehen, oben verlor sie das Gesicht, und ohne
"ganz hoch" zählt keine Wiederholung.

Gemessen am 21.12.2026 mit echten Gesichtern unter simuliertem Licht
(Helligkeit mal Faktor, dazu Rauschen; ein Emoji-Gesicht taugt dafür nicht,
das wird wegen seiner schwarzen Konturen fast im Dunkeln noch erkannt):

| Licht | Sicherheit vorher | nach Halbieren und Aufhellen |
|---|---|---|
| Tageslicht | 0,82 | 0,81 |
| 0,3, Rauschen 16 | 0,25 bis 0,35 | 0,71 bis 0,74 |
| Gegenlicht 0,2 | 0,14 bis 0,33 | 0,54 bis 0,64 |
| Rauschen 45 (hohe Verstärkung) | 0,22 bis 0,29 | 0,72 bis 0,74 |

Unter 0,5 galt ein Gesicht bisher als nicht gefunden. Im Dunkeln springt
außerdem die gemessene Größe von Bild zu Bild: Standardabweichung 35 % bei
Helligkeit 0,18. Vier Bilder gemittelt: 8 %. Kastengröße ist ruhiger als
Augenabstand (8,0 % gegen 9,0 %).

Was die App seitdem macht (`js/tracker.js`, `js/counter.js`, `js/app.js`):

- Jedes Bild wird halbiert (mittelt Rauschen) und aufgehellt, gemessen am
  Gesicht. Bei dunklem Bild wird es mit den vorigen gemischt (`blendFor`:
  0,4 unter Helligkeit 40, 0,6 unter 80). Stärkeres Mischen (0,3) drückte
  bei schneller Bewegung die oberste Messung unter "ganz hoch".
- Ein Gesicht, dem die App schon folgt, gilt ab Sicherheit 0,25, ein neues
  ab 0,5.
- Bildschirmlicht: Ist das Gesicht dunkel (unter 70 von 255), die Erkennung
  unsicher (unter 0,6) oder flackert sie, wird der Satz-Bildschirm weiß und
  bleibt es für den Satz. Ein Satz innerhalb von 15 Minuten danach beginnt
  gleich hell.
- Stillhalten am Anfang verträgt einzelne fehlende Bilder und, bei
  verrauschtem Bild, Zittern: dann zählt, dass sich die Größe über die Zeit
  nicht verschiebt.
- Verschwindet das Gesicht oben, wartet die App; taucht es oben wieder auf,
  zählt die Wiederholung. Geht es ohne Oben wieder runter, steht da "Oben
  nicht gesehen".

Ergebnis mit einem Testvideo (7 ganze, 1 halbe Wiederholung), alte Fassung
gegen neue:

| Licht | vorher | jetzt |
|---|---|---|
| normal | 7, 1 abgelehnt | 7, 1 abgelehnt, kein Licht |
| 0,3, Rauschen | 7, 1 abgelehnt | 7, 1 abgelehnt, Licht an |
| 0,18, Rauschen | startet nicht | 7, 1 abgelehnt, Licht an |
| 0,11, Rauschen | startet nicht | 7, 1 abgelehnt, Licht an |

Das Bildschirmlicht selbst lässt sich am Mac nicht testen, nur dass es
angeht. Auf dem iPhone hilft es zusätzlich.

Für Fälle, die so nicht aufgehen: "Messwerte zeigen" in den Einstellungen
einschalten, einen Satz machen, dann "Messprotokoll teilen". Das ist eine
JSON-Datei nur mit Zahlen pro Bild (Zeit, Größe, Sicherheit, Höhe, Phase,
Helligkeit), kein Bild.

## Kamera-Erlaubnis

iOS merkt sich die Kamera-Erlaubnis für eine Web-App auf dem Home-Bildschirm
nicht dauerhaft, auch nicht über die Safari-Einstellungen. Es fragt bei jedem
Start der App einmal. Außerdem fragt WebKit neu, wenn etwa eine Minute lang
keine Kamera lief (WebKit-Bugs 215884 und 178754).

Darum gibt es einen Kamerastrom für die ganze App (`js/camera.js`), den Sätze
und Fotos teilen. Nach einem Satz oder Foto bleibt er 5 Minuten an, ohne dass
die App ein Bild auswertet; unten steht dann "Kamera noch 5 Min. an" mit
"Aus". Verlässt du die App, ist sie sofort aus. Ein Satz innerhalb der 5
Minuten fragt nicht neu, das erste Mal nach dem Öffnen schon.

## Plan zu 100 am Stück

Ein geführtes Programm für Liegestütze (`js/plan.js`, eigene Progression):

- Zuerst ein Test: ein Satz, so viele wie möglich. Daraus die Schätzung, wie
  viele am Stück gehen.
- Training: 5 Sätze, die ersten vier mit Ziel (50 bis 70 % der Schätzung,
  drei Arten von Tagen im Wechsel), der fünfte so viele wie möglich mit
  Mindestzahl. Pause 60, 90 oder 120 s, je nach Stand.
- Alle Ziele geschafft: Schätzung +5 % (mindestens +1), bei starkem letztem
  Satz schneller, höchstens +15 %. Nicht geschafft: dasselbe Training noch
  einmal; zweimal nicht geschafft: Schätzung −10 %.
- Ein Ruhetag zwischen zwei Einheiten, 3 pro Woche. Nach 6 Trainings, nach
  mehr als 14 Tagen Pause und bei 100 ein neuer Test.
- Ablauf am Handy: einmal hinlegen. Beim Ziel eines Satzes kommt ein Ton,
  du kannst weitermachen; 5 Sekunden ohne neue Bewegung, dann läuft die Pause
  als Countdown, der nächste Satz startet, die Kamera bleibt an. Der letzte
  Satz endet, wenn du aufstehst oder "Satz beenden" tippst.
- Mehr als geplant zählt: je weiter über dem Ziel, desto schneller wächst die
  Schätzung (höchstens +20 % auf einmal), und nie liegt sie unter dem größten
  Satz eines geschafften Trainings.
- Abbrechen kostet nichts: Jeder Satz wird sofort gespeichert. Ein Training
  mit weniger als 5 Sätzen (App verlassen, "Training beenden") lässt sich am
  selben Tag mit "Weitermachen" fortsetzen; sonst kommt es einfach noch
  einmal, ohne leichter oder später zu werden.
- Bis zur ersten gezählten Wiederholung eines Satzes richtet sich die App
  neu aus: nach 4 s ohne Gesicht, oder wenn du länger still an einer anderen
  Stelle als "oben" hältst (`retake` in `js/counter.js`). Sonst zählte nach
  einer längeren Pause nichts mehr, weil beim Hinlaufen gemessen wurde.
- Liefert die Kamera 4 s lang kein Bild (iOS friert sie ein), wird sie neu
  geöffnet.
- Jeder Satz zählt auch in Tagesstand, Serie und Mitteilungen.

Durchgerechnet (wer jedes Ziel schafft): von 20 am Stück etwa 11 Wochen bis
100, von 40 etwa 7. Testen ohne Kamera: `?sim=train&rest=3`.

## Zu zweit

Seit 23.12.2026: Eine Person einladen und gegenseitig sehen, wie viele
Liegestütze und Bauchübungen heute und in 7 Tagen zusammengekommen sind. Einer
tippt "Einladen" und teilt den Code (8 Zeichen), die andere Person gibt ihn
in ihrer App ein. Ein Paar hat genau zwei Plätze.

Die Handys melden Name und Tagessummen an dasselbe Apps Script wie die
Mitteilungen (`duo-*` in `push/Code.js`, Seite der App in `js/duo.js`); jeder
Platz hat einen eigenen Schlüssel. Keine einzelnen Sätze, keine Fotos.
Nachgesehen wird beim Öffnen, nach jedem Satz und alle 30 s auf der
Übersicht. "Trennen" löscht die eigenen Zahlen dort. Höchstens 10 Paare,
90 Tage unbenutzte werden vergessen.

## Aussehen

Seit 23.12.2026 im Stil der Royal Purple Door: Aubergine `#2B0F3A`, Bone
Paper `#F5EBD8`, Persimmon als einziger Akzent; Rubik 800 für Zahlen und die
Marke, Newsreader für Überschriften, Outfit für alles andere. Die Schriften
liegen in `fonts/` (SIL Open Font License), nichts wird von Google geladen.

## Nachholen

Nur Liegestütze (seit 25.12.2026): Was an einem Tag zum Ziel fehlt, kommt am
nächsten Tag dazu, z. B. 30 von 50 gemacht, dann morgen 70. Mehr als das
Doppelte wird das Tagesziel nie, der Rest verfällt. Mehr als verlangt wird
nicht angespart. Die Serie bleibt, wenn der fehlende Rest am direkt folgenden
Tag nachgeholt wird; sonst reißt sie, das Fehlende steht trotzdem noch da.

Gerechnet wird in `js/store.js` aus den gespeicherten Sätzen, ab dem
24.12.2026 (`CARRY_FROM`, auf Wunsch der Tag vor der Einführung) oder ab dem
ersten Liegestütz, falls später. Ältere Tage zählen wie früher.
Fürs Erinnern meldet das Handy dem Skript mit, wie die nächsten zwei Tage ohne
weitere Liegestütze aussehen (`next`, `later`).

## Bauch

Crunches, Bicycle Crunches und V-Ups, oben auf der Startseite unter "Bauch"
oder in der Pause eines Trainings. Zusammen ein Tagesziel, eine Serie, ein
Verlauf, eine Zahl im Vergleich zu zweit.

Gezählt wird mit dem Bewegungssensor, ohne Kamera (`js/abs.js`): Handy flach
auf der Brust, beim V-Up in beiden Händen mit gestreckten Armen. Am Anfang
still liegen, bis es piept; ab da zählt, wie weit sich die Richtung der
Schwerkraft dreht (locker / normal / streng):

| Übung | gezählt | Winkel |
|---|---|---|
| Crunch | hoch und zurück | 18° / 25° / 33° |
| Bicycle | rechts und links zusammen | je Seite 10° / 15° / 22° |
| V-Up | hoch und zurück | 50° / 70° / 90° |

Wie herum das Handy liegt, ist egal. 6 Sekunden ohne neue Wiederholung beenden
den Satz; "Fertig" will zwei Tipps, damit kein Finger aus Versehen beendet.
In der Trainingspause läuft der Countdown weiter und piept, wenn er um ist;
der nächste Liegestütz-Satz startet frühestens 10 s nach dem Bauch-Satz.

iOS fragt beim ersten Mal nach dem Bewegungssensor. Die Winkel sind gesetzt,
nicht an einem Körper gemessen; getestet ist nur mit erfundenen Bewegungen.
Testen: mit `?sim=reps` auf eine Bauch-Taste tippen.

Die erste Fassung zählte Crunches mit der Kamera bei den Füßen; die ist
seit 23.12.2026 ersetzt (git: `js/crunch.js`).

## Fotos

Fortschrittsfotos mit der Frontkamera und 10 Sekunden Selbstauslöser, oder
aus den Fotos gewählt. Das letzte Foto liegt blass über dem Kamerabild, damit
du gleich stehst. Auf der Startseite stehen das älteste (oder ein gewähltes)
und das neueste nebeneinander, mit Datum und dem besten Satz bis dahin.

Gespeichert in IndexedDB auf dem Handy, 1600 Pixel, einige hundert KB pro
Foto. Nicht in der Sicherungsdatei. Wird die App vom Home-Bildschirm gelöscht,
sind sie weg: "Teilen" speichert eins in die Fotos.

## Mitteilungen

Johann, 21.12.2026: Erinnerung, wenn das Tagesziel offen ist, und eine
Warnung, wenn die Serie reißt. Ohne eigenen Server und ohne Kosten:

- Die App meldet nach jedem Satz, Löschen oder Zieländern den Tagesstand
  (Datum, Zahl, Ziel, Serie bis gestern) an ein Apps Script in Johanns
  Google-Konto ("Liegestütze Mitteilungen", Ordner `push/`).
- Das Skript schaut alle 15 Minuten, ob eine Uhrzeit erreicht und das Ziel
  noch offen ist (`push/due.js`), und schickt dann einen leeren Web Push an
  Apple. Jede Art höchstens einmal am Tag; mehr als zwei Stunden verpasst,
  entfällt sie.
- Den Text schreibt das Handy selbst (`sw.js` mit `push/due.js`), aus den
  Zahlen, die die App in Cache Storage ablegt. Im Push steht nichts.
- Signiert wird nach VAPID (ES256). Apps Script kann das nicht von sich aus,
  darum `push/es256.js` mit BigInt, geprüft gegen Node und den
  RFC-6979-Testvektor. Apple, 21.12.2026, mit erfundener Geräteadresse:
  unser Token "BadWebPushToken" (Token angenommen, Gerät unbekannt), ein
  absichtlich kaputtes "BadJwtToken".

Auf dem iPhone geht das nur in der App vom Home-Bildschirm (iOS 16.4 oder
neuer), nicht im Safari-Tab.

Einrichten, einmal (schon gemacht am 21.12.2026):

```
cd push
clasp create-script --type standalone --title "Liegestütze Mitteilungen"
# Schlüsselpaar erzeugen, in push/secret.js (VAPID_PRIVATE, VAPID_PUBLIC)
clasp push && clasp create-deployment
```

Dann im Editor `setup` ausführen und erlauben, was Google fragt. Das legt
den 15-Minuten-Auslöser an. `push/secret.js` und `push/.clasp.json` stehen
nicht im Repo. Der öffentliche Schlüssel und die Adresse des Skripts stehen
in `js/notify.js`. Nach einer Änderung am Skript:

```
cd push && clasp push && clasp update-deployment <Deployment-ID>
```

Fehlersuche: `<Skript-Adresse>?selftest=1` zeigt, ob der Auslöser steht, wie
viele Geräte angemeldet sind, und die letzten 10 Fehler, die ein Handy beim
Einschalten oder bei der Probe gemeldet hat (Text, iOS-Version, ob als App
geöffnet, Erlaubnis, Fassung). Die Fassung steht auch unten in der App. Der
iOS-Simulator taugt nicht für Push: Er lehnt die Anmeldung trotz Erlaubnis
ab ("User denied push permission"), getestet am 21.12.2026.

Updates: Der Service Worker holt beim Update alle Dateien mit
`cache: 'reload'`, sonst packt er aus dem Browser-Zwischenspeicher (GitHub
Pages erlaubt 10 Minuten) alte Dateien ein. Die App fragt bei jedem Öffnen
nach einer neuen Fassung und lädt auf der Übersicht einmal neu.

Ein Handy abmelden, das nichts mehr bekommen soll: im Editor
`forgetDevices` ausführen. Es nimmt höchstens 6 Geräte an. Jedes Gerät hat
einen eigenen Schlüssel; ein anderes kann seine Einstellungen nicht ändern.
Das Skript schickt nur an Apple, Google, Mozilla und Microsoft.

## Dateien

```
index.html, css/app.css   die App, eine Seite
js/app.js                 Bildschirme, Satz, Verlauf
js/counter.js             zählt Liegestütze aus der Gesichtsgröße (reine Logik)
js/abs.js                 zählt Crunches, Bicycle und V-Ups mit dem Bewegungssensor
js/plan.js                Plan zu 100: Test, Sätze, Pausen, Fortschritt
js/photos.js              Fortschrittsfotos: Verkleinern, IndexedDB
js/camera.js              ein Kamerastrom für alles, bleibt 5 Minuten an
js/tracker.js             Frontkamera und Gesichtserkennung
js/store.js               Sätze, Ziel, Serie in localStorage
js/duo.js                 zu zweit: Code, Tagessummen hin und her
fonts/                    Rubik, Outfit, Newsreader (nur Latin)
js/sim.js                 simulierter Satz ohne Kamera und Sensor (?sim=reps, dark, train)
js/notify.js              Mitteilungen: Erlaubnis, Anmeldung, Tagesstand melden
push/Code.js              Apps Script: nimmt Anmeldung und Stand an, sendet Push
push/due.js               wann eine Mitteilung fällig ist und was sie sagt
push/es256.js             VAPID-Signatur in reinem JavaScript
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
