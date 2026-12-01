# Leitfaden für zukünftige KI-Agenten (AGENT_GUIDE.md)

Dieser Leitfaden richtet sich an KI-Agenten, die an **WebSCAD** arbeiten, neue Funktionen implementieren oder Fehler beheben.

---

## 1. Grundprinzipien für dieses Projekt

1. **Mobile-First & Touch-Ergonomie**:
   - Jedes UI-Element muss daumenfreundlich sein (Mindestgröße von 36x36px bzw. 44x44px für Buttons).
   - Vermeide Tastatur-Shortcuts, die nur mit physischen Desktop-Tastaturen (Ctrl+Shift+P etc.) funktionieren, ohne einen Touch-Button dafür anzubieten.
   - Beachte stets Safe-Area-Insets (`env(safe-area-inset-bottom)`) für Android-Gestenleisten und Display-Notches.

2. **Nicht-blockierender Main Thread**:
   - Jeglicher Code, der OpenSCAD-Kompilierungen oder schwere Dateioperationen ausführt, **muss** im Web Worker (`src/workers/openscad.worker.ts`) bleiben.
   - Übergib binäre Resultate immer via `[buffer]` Transferable Objects, um Speicher-Duplikate zu vermeiden.

3. **OpenSCAD Konventionen beachten**:
   - Die Z-Achse ist **oben** ($Z = Up$). Achte bei 3D-Kamera- und Lichtberechnungen immer darauf, dass `camera.up.set(0, 0, 1)` gesetzt ist.
   - Der Manifold-Backend (`--backend=manifold`) ist CGAL bei Booleans um Größenordnungen überlegen. Deaktiviere Manifold nur bei expliziter Notwendigkeit.

---

## 2. Häufige Erweiterungsaufgaben & How-To

### A. Externe Bibliotheken (BOSL2, MCAD, Chamfers etc.)
**Keine statischen Bibliotheken ins Repo einbinden!** Bibliotheken werden dynamisch über `src/services/libraryResolver.ts` (CDN/GitHub) oder per Nutzer-Import geladen, in IndexedDB (`libraryStorage`) gespeichert und im Web Worker (`src/workers/openscad.worker.ts`) rekursiv sowohl nach `/libraries/<pfad>` als auch nach `/<pfad>` gemountet (ohne `-I`-Flag, da OpenSCAD WASM `-I` ablehnt).

> Hinweis: Die verbindlichen Projekt-Invarianten stehen zusätzlich in `AGENTS.md` (wird von Antigravity automatisch geladen).

### B. Zusätzliche Export-Formate (DXF, SVG, PNG)
OpenSCAD WASM unterstützt viele Ausgabeformate:
- **2D-Vektoren (SVG/DXF)**:
  `instance.callMain([inPath, '-o', `/output.${format}`])`
  SVG-Dateien können direkt als Text mit `instance.FS.readFile('/output.svg', { encoding: 'utf8' })` gelesen werden.
- **PNG-Vorschau**:
  `instance.callMain([inPath, '-o', '/output.png', '--imgsize=800,800'])`

### C. Verpackung als native Android-APK (Capacitor)
Falls der Nutzer eine echte `.apk`-Datei statt der PWA wünscht:
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init WebSCAD com.webscad.app --web-dir dist
npm run build
npx cap add android
npx cap sync
```
Danach im Verzeichnis `android/` mit `./gradlew assembleDebug` die APK kompilieren.

---

## 3. Befehls-Referenz zur Verifikation

Vor dem Abschluss einer Aufgabe stets folgende Prüfungen ausführen:

```bash
# 1. TypeScript & Bundle-Build prüfen
npm run build

# 2. Lokalen Server starten und prüfen
npm run dev -- --host
```

Achte darauf, dass nach Änderungen an `public/openscad/` oder am Worker der Vite-Cache oder Service-Worker bei Bedarf neu gebaut wird.
