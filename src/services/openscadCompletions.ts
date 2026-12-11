import { EditorState, Extension, Facet, MapMode, StateEffect, StateField } from '@codemirror/state';
import { EditorView, Tooltip, hoverTooltip, showTooltip } from '@codemirror/view';
import {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
  currentCompletions,
  snippetCompletion
} from '@codemirror/autocomplete';
import { ProjectFileContent, fileContentToString } from './projectUtils';
import { WEBSCAD_VERSION_INFO } from './runtimeVars';

const [WEBSCAD_VER_MAJOR, WEBSCAD_VER_MINOR, WEBSCAD_VER_PATCH] = WEBSCAD_VERSION_INFO.vector;

export type OpenScadSymbolKind =
  | 'keyword'
  | 'module'
  | 'function'
  | 'variable'
  | 'constant'
  | 'special';

export interface OpenScadParamInfo {
  name: string;
  defaultValue?: string;
  description?: string;
}

export interface OpenScadSymbol {
  name: string;
  kind: OpenScadSymbolKind;
  signature: string;
  detail?: string;
  description: string;
  params?: OpenScadParamInfo[];
  snippet?: string;
  source?: string;
}

export interface OpenScadWorkspaceContext {
  activeFilePath?: string;
  projectFiles?: Record<string, ProjectFileContent>;
  installedLibraries?: Record<string, string>;
}

export interface EnclosingCallContext {
  calleeName: string;
  openParenPos: number;
  argIndex: number;
  usedParamNames: Set<string>;
  activeNamedParam: string | null;
  isTypingParamName: boolean;
}

export interface PathCompletionContext {
  kind: 'scad' | 'asset';
  from: number;
  query: string;
}

export interface SignatureHint {
  pos: number;
  callee: string;
  signature: string;
  params: OpenScadParamInfo[];
  activeParamIndex: number;
  activeParamName: string | null;
  description: string;
  source?: string;
}

export interface HoverDocResult {
  from: number;
  to: number;
  symbol: OpenScadSymbol;
}

export const OPENSCAD_BUILTINS: OpenScadSymbol[] = [
  // 3D Primitives
  {
    name: 'cube',
    kind: 'module',
    signature: 'cube(size = [x, y, z], center = false)',
    description: 'Erzeugt einen Quader oder Würfel ab dem Ursprung bzw. zentriert.',
    params: [
      { name: 'size', defaultValue: '1', description: 'Seitenlänge oder Vektor [x, y, z]' },
      { name: 'center', defaultValue: 'false', description: 'Am Koordinatenursprung zentrieren' }
    ],
    snippet: 'cube([${1:10}, ${2:10}, ${3:10}], center = ${4:true});'
  },
  {
    name: 'sphere',
    kind: 'module',
    signature: 'sphere(r = 1 | d = 2, $fn, $fa, $fs)',
    description: 'Erzeugt eine Kugel mit Radius r oder Durchmesser d.',
    params: [
      { name: 'r', defaultValue: '1', description: 'Radius der Kugel' },
      { name: 'd', description: 'Durchmesser (alternativ zu r)' },
      { name: '$fn', description: 'Anzahl der Segmente' },
      { name: '$fa', description: 'Minimaler Winkel je Fragment' },
      { name: '$fs', description: 'Minimale Segmentgröße' }
    ],
    snippet: 'sphere(r = ${1:10});'
  },
  {
    name: 'cylinder',
    kind: 'module',
    signature: 'cylinder(h = 1, r1 = 1, r2 = 1, center = false | r, d, d1, d2)',
    description: 'Erzeugt einen Zylinder oder Kegelstumpf.',
    params: [
      { name: 'h', defaultValue: '1', description: 'Höhe entlang der Z-Achse' },
      { name: 'r1', defaultValue: '1', description: 'Unterer Radius' },
      { name: 'r2', defaultValue: '1', description: 'Oberer Radius' },
      { name: 'center', defaultValue: 'false', description: 'Vertikal auf Z = 0 zentrieren' },
      { name: 'r', description: 'Einheitlicher Radius (setzt r1 = r2 = r)' },
      { name: 'd', description: 'Einheitlicher Durchmesser' },
      { name: 'd1', description: 'Unterer Durchmesser' },
      { name: 'd2', description: 'Oberer Durchmesser' }
    ],
    snippet: 'cylinder(h = ${1:20}, r = ${2:10}, center = ${3:true});'
  },
  {
    name: 'polyhedron',
    kind: 'module',
    signature: 'polyhedron(points = [...], faces = [...], convexity = 1)',
    description: 'Erzeugt einen beliebigen 3D-Vielflächner aus Punkten und Flächen-Indizes.',
    params: [
      { name: 'points', description: 'Liste von 3D-Eckpunkten [x, y, z]' },
      { name: 'faces', description: 'Liste der Flächen als Punkt-Indizes' },
      { name: 'convexity', defaultValue: '1', description: 'Konvexitäts-Hinweis für Preview' }
    ],
    snippet: 'polyhedron(points = [${1}], faces = [${2}], convexity = ${3:1});'
  },

  // 2D Primitives
  {
    name: 'circle',
    kind: 'module',
    signature: 'circle(r = 1 | d = 2, $fn, $fa, $fs)',
    description: 'Erzeugt eine 2D-Kreisfläche in der XY-Ebene.',
    params: [
      { name: 'r', defaultValue: '1', description: 'Kreisradius' },
      { name: 'd', description: 'Kreisdurchmesser' },
      { name: '$fn', description: 'Anzahl der Segmente (z. B. 6 für Sechseck)' }
    ],
    snippet: 'circle(r = ${1:10});'
  },
  {
    name: 'square',
    kind: 'module',
    signature: 'square(size = [x, y], center = false)',
    description: 'Erzeugt ein 2D-Rechteck oder Quadrat in der XY-Ebene.',
    params: [
      { name: 'size', defaultValue: '1', description: 'Seitenlänge oder Vektor [x, y]' },
      { name: 'center', defaultValue: 'false', description: 'Am Ursprung zentrieren' }
    ],
    snippet: 'square([${1:10}, ${2:10}], center = ${3:true});'
  },
  {
    name: 'polygon',
    kind: 'module',
    signature: 'polygon(points = [...], paths = undef, convexity = 1)',
    description: 'Erzeugt ein 2D-Polygon aus Koordinaten (optional mit Löchern via paths).',
    params: [
      { name: 'points', description: 'Liste von 2D-Punkten [x, y]' },
      { name: 'paths', defaultValue: 'undef', description: 'Index-Pfade für Außenkontur und Löcher' },
      { name: 'convexity', defaultValue: '1', description: 'Konvexität für Rendering' }
    ],
    snippet: 'polygon(points = [${1:[0, 0], [10, 0], [5, 10]}]);'
  },
  {
    name: 'text',
    kind: 'module',
    signature: 'text(text, size = 10, font = "", halign = "left", valign = "baseline", spacing = 1, direction = "ltr")',
    description: 'Erzeugt 2D-Textgeometrie (z. B. für linear_extrude).',
    params: [
      { name: 'text', description: 'Darzustellender Text' },
      { name: 'size', defaultValue: '10', description: 'Schrifthöhe' },
      { name: 'font', defaultValue: '""', description: 'Schriftart (z. B. "Liberation Sans")' },
      { name: 'halign', defaultValue: '"left"', description: '"left", "center" oder "right"' },
      { name: 'valign', defaultValue: '"baseline"', description: '"top", "center", "baseline" oder "bottom"' },
      { name: 'spacing', defaultValue: '1', description: 'Zeichenabstand-Faktor' },
      { name: 'direction', defaultValue: '"ltr"', description: 'Schreibrichtung ("ltr", "rtl", "ttb", "btt")' },
      { name: 'language', defaultValue: '"en"', description: 'Sprachcode' },
      { name: 'script', defaultValue: '"latin"', description: 'Schriftsystem' }
    ],
    snippet: 'text("${1:WebSCAD}", size = ${2:10}, halign = "${3:center}", valign = "${4:center}");'
  },

  // Transformations & Extrusions
  {
    name: 'translate',
    kind: 'module',
    signature: 'translate(v = [x, y, z])',
    description: 'Verschiebt Kind-Objekte entlang des Vektors [x, y, z].',
    params: [{ name: 'v', description: 'Verschiebungsvektor [x, y, z]' }],
    snippet: 'translate([${1:0}, ${2:0}, ${3:0}]) ${0}'
  },
  {
    name: 'rotate',
    kind: 'module',
    signature: 'rotate(a = [x, y, z], v = [vx, vy, vz])',
    description: 'Dreht Kind-Objekte um Winkel a (Grad) oder um Achse v.',
    params: [
      { name: 'a', description: 'Drehwinkel in Grad (Skalar oder [x, y, z])' },
      { name: 'v', description: 'Optionale Drehachse [x, y, z], wenn a ein Skalar ist' }
    ],
    snippet: 'rotate([${1:0}, ${2:0}, ${3:90}]) ${0}'
  },
  {
    name: 'scale',
    kind: 'module',
    signature: 'scale(v = [x, y, z])',
    description: 'Skaliert Kind-Objekte entlang der Achsen.',
    params: [{ name: 'v', description: 'Skalierungsfaktor oder Vektor [x, y, z]' }],
    snippet: 'scale([${1:1}, ${2:1}, ${3:1}]) ${0}'
  },
  {
    name: 'resize',
    kind: 'module',
    signature: 'resize(newsize = [x, y, z], auto = false)',
    description: 'Passt die Kind-Geometrie exakt auf die Zielgröße newsize an.',
    params: [
      { name: 'newsize', description: 'Zielabmessungen [x, y, z] (0 = unverändert/auto)' },
      { name: 'auto', defaultValue: 'false', description: 'Proportionale Achsen-Anpassung (Bool oder [x, y, z])' }
    ],
    snippet: 'resize([${1:20}, ${2:0}, ${3:0}], auto = ${4:true}) ${0}'
  },
  {
    name: 'mirror',
    kind: 'module',
    signature: 'mirror(v = [x, y, z])',
    description: 'Spiegelt Kind-Objekte an der Ebene mit Normalenvektor v.',
    params: [{ name: 'v', description: 'Normalenvektor der Spiegelebene' }],
    snippet: 'mirror([${1:1}, ${2:0}, ${3:0}]) ${0}'
  },
  {
    name: 'multmatrix',
    kind: 'module',
    signature: 'multmatrix(m = [...])',
    description: 'Wendet eine affine 4×4-Transformationsmatrix m auf Kind-Objekte an.',
    params: [{ name: 'm', description: '4×4 Transformationsmatrix (Liste von 4 Zeilen à 4 Werten)' }],
    snippet: 'multmatrix(${1:m}) ${0}'
  },
  {
    name: 'color',
    kind: 'module',
    signature: 'color(c = "colorname" | [r, g, b, a], alpha = 1.0)',
    description: 'Färbt Kind-Objekte in der F5-Vorschau ein (z. B. "red" oder [r, g, b]).',
    params: [
      { name: 'c', description: 'Farbname, Hex-String oder [r, g, b] / [r, g, b, a] (0..1)' },
      { name: 'alpha', defaultValue: '1.0', description: 'Deckkraft von 0.0 (unsichtbar) bis 1.0' }
    ],
    snippet: 'color("${1:gold}", alpha = ${2:1.0}) ${0}'
  },
  {
    name: 'offset',
    kind: 'module',
    signature: 'offset(r = 0 | delta = 0, chamfer = false)',
    description: 'Erweitert oder verkleinert 2D-Konturen nach außen/innen (z. B. für Abrundungen).',
    params: [
      { name: 'r', description: 'Abrundungsradius (positiv = nach außen, negativ = nach innen)' },
      { name: 'delta', description: 'Linearer Versatz ohne Kreisbogen' },
      { name: 'chamfer', defaultValue: 'false', description: 'Ecken bei delta abfasen' }
    ],
    snippet: 'offset(r = ${1:2}) ${0}'
  },
  {
    name: 'hull',
    kind: 'module',
    signature: 'hull() { ... }',
    description: 'Bildet die konvexe Hülle um alle enthaltenen Kind-Objekte.',
    snippet: 'hull() {\n  ${0}\n}'
  },
  {
    name: 'minkowski',
    kind: 'module',
    signature: 'minkowski(convexity = 2) { ... }',
    description: 'Bildet die Minkowski-Summe der Kind-Objekte (z. B. Kantenverrundung).',
    params: [{ name: 'convexity', defaultValue: '2', description: 'Konvexitäts-Hinweis' }],
    snippet: 'minkowski() {\n  ${0}\n}'
  },
  {
    name: 'linear_extrude',
    kind: 'module',
    signature: 'linear_extrude(height = 10, center = false, convexity = 10, twist = 0, slices = 20, scale = 1.0)',
    description: 'Extrudiert 2D-Objekte linear in die Z-Richtung zu 3D-Geometrie.',
    params: [
      { name: 'height', defaultValue: '1', description: 'Extrusionshöhe (muss > 0 sein)' },
      { name: 'center', defaultValue: 'false', description: 'Entlang Z = 0 zentrieren' },
      { name: 'convexity', defaultValue: '10', description: 'Konvexität für F5-Preview' },
      { name: 'twist', defaultValue: '0', description: 'Verdrehung in Grad über die Höhe' },
      { name: 'slices', description: 'Unterteilungen entlang Z bei twist/scale' },
      { name: 'scale', defaultValue: '1.0', description: 'Skalierung der Oberseite (Skalar oder [x, y])' },
      { name: '$fn', description: 'Auflösung für Bögen / Twist' }
    ],
    snippet: 'linear_extrude(height = ${1:10}, center = ${2:false}) {\n  ${0}\n}'
  },
  {
    name: 'rotate_extrude',
    kind: 'module',
    signature: 'rotate_extrude(angle = 360, convexity = 2, $fn)',
    description: 'Rotiert 2D-Geometrie (X >= 0) um die Z-Achse zu einem Drehkörper.',
    params: [
      { name: 'angle', defaultValue: '360', description: 'Rotationswinkel in Grad' },
      { name: 'convexity', defaultValue: '2', description: 'Konvexität für F5-Preview' },
      { name: '$fn', description: 'Anzahl der Rotationssegmente' }
    ],
    snippet: 'rotate_extrude(angle = ${1:360}, convexity = ${2:4}) {\n  ${0}\n}'
  },
  {
    name: 'projection',
    kind: 'module',
    signature: 'projection(cut = false) { ... }',
    description: 'Projiziert 3D-Objekte auf die XY-Ebene (oder schneidet bei Z = 0 mit cut = true).',
    params: [{ name: 'cut', defaultValue: 'false', description: 'true = Schnitt bei Z = 0, false = Schattenriss' }],
    snippet: 'projection(cut = ${1:false}) ${0}'
  },
  {
    name: 'render',
    kind: 'module',
    signature: 'render(convexity = 1) { ... }',
    description: 'Erzwingt vorzeitige Geometrie-Auswertung auch in der F5-Vorschau.',
    params: [{ name: 'convexity', defaultValue: '1', description: 'Konvexität für OpenCSG-Darstellung' }],
    snippet: 'render(convexity = ${1:2}) {\n  ${0}\n}'
  },
  {
    name: 'surface',
    kind: 'module',
    signature: 'surface(file = "heightmap.dat", center = false, invert = false, convexity = 1)',
    description: 'Erzeugt ein 3D-Höhenprofil aus einer Bild- oder Text-Höhendatei.',
    params: [
      { name: 'file', description: 'Pfad zur PNG- oder DAT-Datei' },
      { name: 'center', defaultValue: 'false', description: 'In X/Y zentrieren' },
      { name: 'invert', defaultValue: 'false', description: 'Höhenwerte invertieren' },
      { name: 'convexity', defaultValue: '1', description: 'Konvexitäts-Hinweis' }
    ],
    snippet: 'surface(file = "${1:heightmap.png}", center = ${2:true});'
  },
  {
    name: 'import',
    kind: 'module',
    signature: 'import(file = "part.stl", convexity = 3, center = false)',
    description: 'Importiert eine externe 3D/2D-Datei (.stl, .3mf, .svg, .dxf, .off, .amf).',
    params: [
      { name: 'file', description: 'Relativer Pfad zur Projektdatei' },
      { name: 'convexity', defaultValue: '1', description: 'Konvexitäts-Hinweis für Preview' },
      { name: 'layer', description: 'Optionaler DXF/SVG-Layer' },
      { name: 'dpi', description: 'Auflösung für SVG-Import' },
      { name: 'center', defaultValue: 'false', description: 'Importiertes Objekt zentrieren (je nach Format)' }
    ],
    snippet: 'import("${1:file.stl}", convexity = ${2:3});'
  },
  {
    name: 'children',
    kind: 'module',
    signature: 'children(idx)',
    description: 'Rendert die an ein benutzerdefiniertes Modul übergebenen Kind-Module.',
    params: [{ name: 'idx', description: 'Optionaler Index oder Index-Bereich des Kindes' }],
    snippet: 'children();'
  },

  // CSG Operations
  {
    name: 'union',
    kind: 'module',
    signature: 'union() { ... }',
    description: 'Vereinigt alle enthaltenen Kind-Objekte zu einem Körper.',
    snippet: 'union() {\n  ${0}\n}'
  },
  {
    name: 'difference',
    kind: 'module',
    signature: 'difference() { ... }',
    description: 'Zieht alle nachfolgenden Kind-Objekte vom ersten Kind-Objekt ab.',
    snippet: 'difference() {\n  ${0}\n}'
  },
  {
    name: 'intersection',
    kind: 'module',
    signature: 'intersection() { ... }',
    description: 'Bildet die Schnittmenge aller enthaltenen Kind-Objekte.',
    snippet: 'intersection() {\n  ${0}\n}'
  },

  // Keywords & Control Flow
  {
    name: 'module',
    kind: 'keyword',
    signature: 'module name(params) { ... }',
    description: 'Definiert ein wiederverwendbares OpenSCAD-Geometriemodul.',
    snippet: 'module ${1:my_module}(${2}) {\n  ${0}\n}'
  },
  {
    name: 'function',
    kind: 'keyword',
    signature: 'function name(params) = expr;',
    description: 'Definiert eine mathematische oder Listen-Funktion.',
    snippet: 'function ${1:my_func}(${2:x}) = ${0};'
  },
  {
    name: 'for',
    kind: 'keyword',
    signature: 'for (i = [start : step : end]) { ... }',
    description: 'Wiederholt Geometrie oder Werte in einer Schleife.',
    snippet: 'for (${1:i} = [${2:0} : ${3:10}]) {\n  ${0}\n}'
  },
  {
    name: 'intersection_for',
    kind: 'keyword',
    signature: 'intersection_for(i = [start : end]) { ... }',
    description: 'Bildet die Schnittmenge über alle Schleifendurchläufe.',
    snippet: 'intersection_for(${1:i} = [${2:0} : ${3:5}]) {\n  ${0}\n}'
  },
  {
    name: 'if',
    kind: 'keyword',
    signature: 'if (condition) { ... }',
    description: 'Bedingte Ausführung von Geometrie oder Zweigen.',
    snippet: 'if (${1:condition}) {\n  ${0}\n}'
  },
  {
    name: 'else',
    kind: 'keyword',
    signature: 'else { ... }',
    description: 'Alternativzweig nach einer if-Bedingung.',
    snippet: 'else {\n  ${0}\n}'
  },
  {
    name: 'let',
    kind: 'keyword',
    signature: 'let (a = expr1, b = expr2) ...',
    description: 'Bindet lokale Hilfsvariablen innerhalb eines Ausdrucks oder Moduls.',
    snippet: 'let (${1:x = 1}) ${0}'
  },
  {
    name: 'each',
    kind: 'keyword',
    signature: '[for (...) each list]',
    description: 'Entpackt Unterlisten flach innerhalb einer List-Comprehension.',
    snippet: 'each '
  },
  {
    name: 'include',
    kind: 'keyword',
    signature: 'include <datei.scad>',
    description: 'Bindet Module, Funktionen UND Top-Level-Variablen einer Datei ein (inkl. Code-Ausführung).',
    snippet: 'include <${1:library.scad}>'
  },
  {
    name: 'use',
    kind: 'keyword',
    signature: 'use <datei.scad>',
    description: 'Importiert nur Module und Funktionen einer Bibliothek ohne globale Variablen.',
    snippet: 'use <${1:library.scad}>'
  },
  {
    name: 'assert',
    kind: 'keyword',
    signature: 'assert(condition, message)',
    description: 'Prüft eine Bedingung und bricht mit message ab, falls false.',
    params: [
      { name: 'condition', description: 'Zu prüfender Wahrheitswert' },
      { name: 'message', description: 'Fehlermeldung bei Fehlschlag' }
    ],
    snippet: 'assert(${1:condition}, "${2:Ungültiger Wert}");'
  },
  {
    name: 'echo',
    kind: 'keyword',
    signature: 'echo(...)',
    description: 'Schreibt Debug-Werte in die OpenSCAD-Konsole.',
    snippet: 'echo(${1});'
  },

  // Special Variables
  {
    name: '$fn',
    kind: 'special',
    signature: '$fn = 32',
    description: 'Feste Anzahl an Segmenten für Kreise, Kugeln und Zylinder (> 0 überschreibt $fa/$fs).'
  },
  {
    name: '$fa',
    kind: 'special',
    signature: '$fa = 12',
    description: 'Minimaler Winkel in Grad pro Kreissegment (Standard: 12).'
  },
  {
    name: '$fs',
    kind: 'special',
    signature: '$fs = 2',
    description: 'Minimale Kantenlänge pro Kreissegment in mm (Standard: 2).'
  },
  {
    name: '$preview',
    kind: 'special',
    signature: '$preview -> bool',
    description: 'true im Vorschau-Modus (F5), false beim vollen Render / Export (F6).'
  },
  {
    name: '$t',
    kind: 'special',
    signature: '$t -> 0..1',
    description: 'Animations-Fortschritt zwischen 0 und 1.'
  },
  {
    name: '$webscad',
    kind: 'special',
    signature: '$webscad -> true',
    description:
      'In WebSCAD immer true (in Desktop-OpenSCAD undef). Warnungsfreie Prüfung: !is_undef($webscad) && $webscad'
  },
  {
    name: '$webscad_version',
    kind: 'special',
    signature: '$webscad_version -> [major, minor, patch]',
    description: `WebSCAD-Version als Vektor [${WEBSCAD_VER_MAJOR}, ${WEBSCAD_VER_MINOR}, ${WEBSCAD_VER_PATCH}] (analog zu version(), vergleichbar mit >=).`
  },
  {
    name: '$webscad_version_num',
    kind: 'special',
    signature: '$webscad_version_num -> number',
    description: `WebSCAD-Version als Ganzzahl ${WEBSCAD_VERSION_INFO.num} (Major*10000 + Minor*100 + Patch, analog zu version_num()).`
  },
  {
    name: '$children',
    kind: 'special',
    signature: '$children -> number',
    description: 'Anzahl der an das aktuelle Modul übergebenen Kind-Module.'
  },
  {
    name: '$vpr',
    kind: 'special',
    signature: '$vpr = [rx, ry, rz]',
    description: 'Aktuelle Kamera-Rotation im Viewport.'
  },
  {
    name: '$vpt',
    kind: 'special',
    signature: '$vpt = [tx, ty, tz]',
    description: 'Aktueller Kamera-Zielpunkt (Translation) im Viewport.'
  },
  {
    name: '$vpd',
    kind: 'special',
    signature: '$vpd = dist',
    description: 'Aktuelle Kamera-Distanz.'
  },
  {
    name: '$vpf',
    kind: 'special',
    signature: '$vpf = fov',
    description: 'Kamera-Sichtfeld (Field of View) in Grad.'
  },

  // Built-in Math, List, String & Type Functions
  { name: 'abs', kind: 'function', signature: 'abs(x)', description: 'Betrag einer Zahl.', params: [{ name: 'x' }], snippet: 'abs(${1:x})' },
  { name: 'sign', kind: 'function', signature: 'sign(x)', description: 'Vorzeichen von x (-1, 0 oder 1).', params: [{ name: 'x' }], snippet: 'sign(${1:x})' },
  { name: 'sin', kind: 'function', signature: 'sin(degrees)', description: 'Sinus (Winkel in Grad).', params: [{ name: 'degrees' }], snippet: 'sin(${1:angle})' },
  { name: 'cos', kind: 'function', signature: 'cos(degrees)', description: 'Cosinus (Winkel in Grad).', params: [{ name: 'degrees' }], snippet: 'cos(${1:angle})' },
  { name: 'tan', kind: 'function', signature: 'tan(degrees)', description: 'Tangens (Winkel in Grad).', params: [{ name: 'degrees' }], snippet: 'tan(${1:angle})' },
  { name: 'acos', kind: 'function', signature: 'acos(x)', description: 'Arkuskosinus (Ergebnis in Grad).', params: [{ name: 'x' }], snippet: 'acos(${1:x})' },
  { name: 'asin', kind: 'function', signature: 'asin(x)', description: 'Arkussinus (Ergebnis in Grad).', params: [{ name: 'x' }], snippet: 'asin(${1:x})' },
  { name: 'atan', kind: 'function', signature: 'atan(x)', description: 'Arkustangens (Ergebnis in Grad).', params: [{ name: 'x' }], snippet: 'atan(${1:x})' },
  { name: 'atan2', kind: 'function', signature: 'atan2(y, x)', description: 'Vollkreis-Arkustangens von y/x in Grad (-180..180).', params: [{ name: 'y' }, { name: 'x' }], snippet: 'atan2(${1:y}, ${2:x})' },
  { name: 'floor', kind: 'function', signature: 'floor(x)', description: 'Rundet zur nächstkleineren Ganzzahl ab.', params: [{ name: 'x' }], snippet: 'floor(${1:x})' },
  { name: 'round', kind: 'function', signature: 'round(x)', description: 'Rundet auf die nächste Ganzzahl.', params: [{ name: 'x' }], snippet: 'round(${1:x})' },
  { name: 'ceil', kind: 'function', signature: 'ceil(x)', description: 'Rundet zur nächstgrößeren Ganzzahl auf.', params: [{ name: 'x' }], snippet: 'ceil(${1:x})' },
  { name: 'ln', kind: 'function', signature: 'ln(x)', description: 'Natürlicher Logarithmus zur Basis e.', params: [{ name: 'x' }], snippet: 'ln(${1:x})' },
  { name: 'log', kind: 'function', signature: 'log(x)', description: 'Dekadischer Logarithmus zur Basis 10.', params: [{ name: 'x' }], snippet: 'log(${1:x})' },
  { name: 'pow', kind: 'function', signature: 'pow(base, exponent)', description: 'Potenz base^exponent.', params: [{ name: 'base' }, { name: 'exponent' }], snippet: 'pow(${1:base}, ${2:exp})' },
  { name: 'sqrt', kind: 'function', signature: 'sqrt(x)', description: 'Quadratwurzel von x.', params: [{ name: 'x' }], snippet: 'sqrt(${1:x})' },
  { name: 'exp', kind: 'function', signature: 'exp(x)', description: 'Exponentialfunktion e^x.', params: [{ name: 'x' }], snippet: 'exp(${1:x})' },
  {
    name: 'rands',
    kind: 'function',
    signature: 'rands(min_value, max_value, value_count, seed_value)',
    description: 'Erzeugt eine Liste gleichverteilter Zufallszahlen.',
    params: [
      { name: 'min_value' },
      { name: 'max_value' },
      { name: 'value_count' },
      { name: 'seed_value' }
    ],
    snippet: 'rands(${1:0}, ${2:1}, ${3:10})'
  },
  { name: 'min', kind: 'function', signature: 'min(n1, n2, ... | list)', description: 'Kleinster Wert der Argumente oder Liste.', snippet: 'min(${1:a}, ${2:b})' },
  { name: 'max', kind: 'function', signature: 'max(n1, n2, ... | list)', description: 'Größter Wert der Argumente oder Liste.', snippet: 'max(${1:a}, ${2:b})' },
  { name: 'norm', kind: 'function', signature: 'norm(v)', description: 'Euklidische Länge (Betrag) eines Vektors v.', params: [{ name: 'v' }], snippet: 'norm(${1:v})' },
  { name: 'cross', kind: 'function', signature: 'cross(a, b)', description: 'Kreuzprodukt zweier 2D- oder 3D-Vektoren.', params: [{ name: 'a' }, { name: 'b' }], snippet: 'cross(${1:a}, ${2:b})' },
  { name: 'len', kind: 'function', signature: 'len(list_or_string)', description: 'Länge einer Liste oder Zeichenkette.', params: [{ name: 'v' }], snippet: 'len(${1:list})' },
  { name: 'concat', kind: 'function', signature: 'concat(v1, v2, ...)', description: 'Verbindet mehrere Listen oder Werte zu einer Liste.', snippet: 'concat(${1:a}, ${2:b})' },
  {
    name: 'lookup',
    kind: 'function',
    signature: 'lookup(key, [[key, val], ...])',
    description: 'Lineare Interpolation anhand einer Schlüssel-Wert-Tabelle.',
    params: [{ name: 'key' }, { name: 'table' }],
    snippet: 'lookup(${1:key}, ${2:table})'
  },
  { name: 'str', kind: 'function', signature: 'str(v1, v2, ...)', description: 'Wandelt Werte in eine zusammengesetzte Zeichenkette um.', snippet: 'str(${1})' },
  { name: 'chr', kind: 'function', signature: 'chr(code_or_list)', description: 'Erzeugt Zeichen aus Unicode-Codepoints.', params: [{ name: 'v' }], snippet: 'chr(${1:65})' },
  { name: 'ord', kind: 'function', signature: 'ord(string)', description: 'Liefert den Unicode-Codepoint des ersten Zeichens.', params: [{ name: 'str' }], snippet: 'ord(${1:"A"})' },
  {
    name: 'search',
    kind: 'function',
    signature: 'search(match_value, string_or_vector, num_returns_per_match = 1, index_col_num = 0)',
    description: 'Sucht Indizes passender Einträge in Strings oder Listen.',
    params: [
      { name: 'match_value' },
      { name: 'string_or_vector' },
      { name: 'num_returns_per_match', defaultValue: '1' },
      { name: 'index_col_num', defaultValue: '0' }
    ],
    snippet: 'search(${1:match}, ${2:vector})'
  },
  {
    name: 'textmetrics',
    kind: 'function',
    signature: 'textmetrics(text, size = 10, font = "", halign = "left", valign = "baseline")',
    description: 'Liefert Abmessungen und Positionierungs-Metriken für einen Text.',
    params: [
      { name: 'text' },
      { name: 'size', defaultValue: '10' },
      { name: 'font' },
      { name: 'halign' },
      { name: 'valign' }
    ],
    snippet: 'textmetrics("${1:Text}", size = ${2:10})'
  },
  { name: 'version', kind: 'function', signature: 'version()', description: 'Gibt die OpenSCAD-Version als Vektor [Jahr, Monat, Patch] zurück.', snippet: 'version()' },
  { name: 'version_num', kind: 'function', signature: 'version_num()', description: 'Gibt die OpenSCAD-Version als Ganzzahl YYYYMMDD zurück.', snippet: 'version_num()' },
  { name: 'is_undef', kind: 'function', signature: 'is_undef(x)', description: 'Prüft, ob x undefiniert ist.', params: [{ name: 'x' }], snippet: 'is_undef(${1:x})' },
  { name: 'is_bool', kind: 'function', signature: 'is_bool(x)', description: 'Prüft, ob x ein Wahrheitswert ist.', params: [{ name: 'x' }], snippet: 'is_bool(${1:x})' },
  { name: 'is_num', kind: 'function', signature: 'is_num(x)', description: 'Prüft, ob x eine Zahl ist.', params: [{ name: 'x' }], snippet: 'is_num(${1:x})' },
  { name: 'is_string', kind: 'function', signature: 'is_string(x)', description: 'Prüft, ob x eine Zeichenkette ist.', params: [{ name: 'x' }], snippet: 'is_string(${1:x})' },
  { name: 'is_list', kind: 'function', signature: 'is_list(x)', description: 'Prüft, ob x eine Liste/ein Vektor ist.', params: [{ name: 'x' }], snippet: 'is_list(${1:x})' },
  { name: 'is_function', kind: 'function', signature: 'is_function(x)', description: 'Prüft, ob x ein Funktions-Literal ist.', params: [{ name: 'x' }], snippet: 'is_function(${1:x})' },

  // Constants
  { name: 'PI', kind: 'constant', signature: 'PI ≈ 3.141592653589793', description: 'Kreiszahl π.' },
  { name: 'true', kind: 'constant', signature: 'true', description: 'Boolescher Wahrheitswert „wahr“.' },
  { name: 'false', kind: 'constant', signature: 'false', description: 'Boolescher Wahrheitswert „falsch“.' },
  { name: 'undef', kind: 'constant', signature: 'undef', description: 'Spezialwert für nicht definierte Variablen/Parameter.' }
];

const BUILTIN_MAP = new Map<string, OpenScadSymbol>(
  OPENSCAD_BUILTINS.map((item) => [item.name, item])
);

const RESERVED_WORDS = new Set([
  'module',
  'function',
  'for',
  'intersection_for',
  'if',
  'else',
  'let',
  'each',
  'include',
  'use',
  'assert',
  'echo',
  'true',
  'false',
  'undef'
]);

const MAX_WORKSPACE_FILES = 24;
const MAX_WORKSPACE_BYTES = 500 * 1024;
const MAX_SYMBOL_CACHE_ENTRIES = 64;
const ASSET_EXT_REGEX = /\.(stl|3mf|svg|dxf|off|amf|obj|png|dat|txt)$/i;

interface ParsedCacheEntry {
  source: string;
  includeVariables: boolean;
  symbols: OpenScadSymbol[];
}

const parsedFileCache = new Map<string, ParsedCacheEntry>();

function normalizeScadPath(raw: string): string {
  const parts = raw.replace(/\\/g, '/').replace(/^\/+/, '').split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (resolved.length > 0) resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

function getDirName(relPath: string): string {
  const norm = normalizeScadPath(relPath);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

function scanLexicalState(src: string, targetPos = -1): { masked: string; inCommentOrString: boolean } {
  const chars: string[] = [];
  let inCommentOrString = false;
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];
    const next = i + 1 < len ? src[i + 1] : '';

    if (ch === '/' && next === '/') {
      const start = i;
      chars.push(' ', ' ');
      i += 2;
      while (i < len && src[i] !== '\n') {
        chars.push(' ');
        i++;
      }
      if (targetPos >= start + 2 && targetPos <= i) {
        inCommentOrString = true;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      const start = i;
      chars.push(' ', ' ');
      i += 2;
      let closedAt = -1;
      while (i < len) {
        if (src[i] === '*' && i + 1 < len && src[i + 1] === '/') {
          chars.push(' ', ' ');
          closedAt = i;
          i += 2;
          break;
        }
        chars.push(src[i] === '\n' ? '\n' : ' ');
        i++;
      }
      if (targetPos >= start + 2 && (closedAt === -1 ? targetPos <= len : targetPos <= closedAt)) {
        inCommentOrString = true;
      }
      continue;
    }

    if (ch === '"') {
      const start = i;
      chars.push(' ');
      i++;
      let closedAt = -1;
      while (i < len) {
        if (src[i] === '\\' && i + 1 < len) {
          chars.push(' ', src[i + 1] === '\n' ? '\n' : ' ');
          i += 2;
          continue;
        }
        if (src[i] === '"') {
          closedAt = i;
          chars.push(' ');
          i++;
          break;
        }
        chars.push(src[i] === '\n' ? '\n' : ' ');
        i++;
      }
      if (targetPos >= start + 1 && (closedAt === -1 ? targetPos <= len : targetPos <= closedAt)) {
        inCommentOrString = true;
      }
      continue;
    }

    chars.push(ch);
    i++;
  }

  return { masked: chars.join(''), inCommentOrString };
}

/**
 * Replaces comments (`//`, `/* ... *\/`) and string literal contents with spaces while keeping length & line breaks intact.
 */
export function stripCommentsAndStrings(src: string): string {
  return scanLexicalState(src).masked;
}

/**
 * Checks whether `pos` lies inside a comment or string literal.
 */
export function isInsideCommentOrString(src: string, pos: number): boolean {
  return scanLexicalState(src, pos).inCommentOrString;
}

/**
 * Splits a raw argument or parameter string on top-level commas, respecting nested brackets and strings.
 */
export function splitTopLevelArgs(raw: string): string[] {
  const result: string[] = [];
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let start = 0;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '/' && raw[i + 1] === '/') {
      i += 2;
      while (i < raw.length && raw[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && raw[i + 1] === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < raw.length) {
        if (raw[i] === '\\' && i + 1 < raw.length) {
          i += 2;
          continue;
        }
        if (raw[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '(') paren++;
    else if (ch === ')' && paren > 0) paren--;
    else if (ch === '[') bracket++;
    else if (ch === ']' && bracket > 0) bracket--;
    else if (ch === '{') brace++;
    else if (ch === '}' && brace > 0) brace--;
    else if (ch === ',' && paren === 0 && bracket === 0 && brace === 0) {
      result.push(raw.slice(start, i).trim());
      start = i + 1;
    }
    i++;
  }

  const tail = raw.slice(start).trim();
  if (tail.length > 0 || result.length > 0) {
    result.push(tail);
  }
  return result.filter((part) => part.length > 0);
}

function findMatchingCloseParen(masked: string, openParenIdx: number): number {
  let depth = 0;
  for (let i = openParenIdx; i < masked.length; i++) {
    if (masked[i] === '(') depth++;
    else if (masked[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseParamList(rawParams: string): OpenScadParamInfo[] {
  if (!rawParams.trim()) return [];
  const items = splitTopLevelArgs(rawParams);
  const params: OpenScadParamInfo[] = [];

  for (const item of items) {
    const eqIdx = item.indexOf('=');
    if (eqIdx >= 0) {
      const name = item.slice(0, eqIdx).trim();
      const defaultValue = item.slice(eqIdx + 1).trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) {
        params.push({ name, defaultValue });
      }
    } else if (/^[A-Za-z_$][\w$]*$/.test(item)) {
      params.push({ name: item });
    }
  }
  return params;
}

function extractLeadingComment(source: string, declIndex: number): string {
  const before = source.slice(0, declIndex);
  const lines = before.split(/\r?\n/);
  // Inspect immediate preceding line (before the declaration's own line prefix)
  if (lines.length < 2) return '';
  const prevLine = lines[lines.length - 2].trim();
  const commentMatch = prevLine.match(/^\/\/\s*(.+)$/);
  return commentMatch ? commentMatch[1].trim() : '';
}

function buildSnippetForCallable(name: string, kind: 'module' | 'function', params: OpenScadParamInfo[]): string {
  const reqParams = params.filter((p) => p.defaultValue === undefined).slice(0, 4);
  if (reqParams.length === 0) {
    return kind === 'module' ? `${name}(\${1})` : `${name}()`;
  }
  const placeholders = reqParams.map((p, idx) => `\${${idx + 1}:${p.name}}`).join(', ');
  return `${name}(${placeholders})`;
}

/**
 * Extracts `module`, `function`, and top-level variable symbols from an OpenSCAD source string.
 */
export function extractSymbolsFromScad(
  source: string,
  options: { includeVariables: boolean; sourceLabel: string }
): OpenScadSymbol[] {
  const masked = stripCommentsAndStrings(source);
  const symbols: OpenScadSymbol[] = [];
  const seen = new Set<string>();

  // 1. Modules and functions with balanced parameter list parsing
  const declRegex = /\b(module|function)\s+([A-Za-z_$][\w$]*)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = declRegex.exec(masked)) !== null) {
    const declKind = match[1] as 'module' | 'function';
    const name = match[2];
    const openParenIdx = match.index + match[0].length - 1;
    const closeParenIdx = findMatchingCloseParen(masked, openParenIdx);
    if (closeParenIdx < 0) continue;

    const rawParams = source.slice(openParenIdx + 1, closeParenIdx).replace(/\s+/g, ' ').trim();
    const params = parseParamList(rawParams);
    const paramSummary = rawParams.length > 68 ? `${rawParams.slice(0, 65)}...` : rawParams;
    const signature = `${declKind === 'function' ? 'function ' : ''}${name}(${paramSummary})`;
    const docComment = extractLeadingComment(source, match.index);

    const key = `${declKind}:${name}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        name,
        kind: declKind,
        signature,
        detail: `${declKind === 'module' ? 'Modul' : 'Funktion'} (${options.sourceLabel})`,
        description:
          docComment ||
          (declKind === 'module' ? 'Benutzerdefiniertes OpenSCAD-Modul.' : 'Benutzerdefinierte OpenSCAD-Funktion.'),
        params,
        snippet: buildSnippetForCallable(name, declKind, params),
        source: options.sourceLabel
      });
    }
  }

  // 2. Top-level variable declarations (only outside braces { ... })
  if (options.includeVariables) {
    let braceDepth = 0;
    let parenDepth = 0;
    let bracketDepth = 0;
    let statementStart = 0;

    for (let i = 0; i <= masked.length; i++) {
      const ch = i < masked.length ? masked[i] : ';';
      if (ch === '(') parenDepth++;
      else if (ch === ')' && parenDepth > 0) parenDepth--;
      else if (ch === '[') bracketDepth++;
      else if (ch === ']' && bracketDepth > 0) bracketDepth--;
      else if (ch === '{') {
        braceDepth++;
        statementStart = i + 1;
        continue;
      } else if (ch === '}') {
        if (braceDepth > 0) braceDepth--;
        statementStart = i + 1;
        continue;
      }

      const isBoundary =
        (ch === ';' || ch === '\n') && braceDepth === 0 && parenDepth === 0 && bracketDepth === 0;
      if (!isBoundary) continue;

      const stmtMasked = masked.slice(statementStart, i).trim();
      const stmtRaw = source.slice(statementStart, i).trim();
      statementStart = i + 1;

      if (!stmtMasked) continue;
      // Only match lines starting cleanly at depth 0: `varName = value;`
      const assignMatch = stmtRaw.match(/^([A-Za-z_$][\w$]*)\s*=\s*([\s\S]+)$/);
      if (!assignMatch) continue;
      const varName = assignMatch[1];
      if (RESERVED_WORDS.has(varName)) continue;

      // Ignore if masked left-hand side wasn't valid (e.g., stripped statement)
      if (!new RegExp(`^${varName.replace('$', '\\$')}\\s*=`).test(stmtMasked)) continue;

      const rawVal = assignMatch[2].replace(/\/\/.*$/, '').trim();
      const compactVal = rawVal.length > 36 ? `${rawVal.slice(0, 33)}...` : rawVal;
      const key = `var:${varName}`;
      if (!seen.has(key)) {
        seen.add(key);
        const isSpecial = varName.startsWith('$');
        const builtinDoc = BUILTIN_MAP.get(varName);
        symbols.push({
          name: varName,
          kind: isSpecial ? 'special' : 'variable',
          signature: `${varName} = ${compactVal}`,
          detail: compactVal ? `= ${compactVal}` : options.sourceLabel,
          description: builtinDoc?.description || `Variable (${options.sourceLabel}).`,
          source: options.sourceLabel
        });
      }
    }
  }

  return symbols;
}

function getCachedFileSymbols(
  cacheKey: string,
  source: string,
  includeVariables: boolean,
  sourceLabel: string
): OpenScadSymbol[] {
  const existing = parsedFileCache.get(cacheKey);
  if (
    existing &&
    existing.source === source &&
    existing.includeVariables === includeVariables
  ) {
    return existing.symbols;
  }

  const parsed = extractSymbolsFromScad(source, { includeVariables, sourceLabel });
  if (parsedFileCache.size >= MAX_SYMBOL_CACHE_ENTRIES) {
    const firstKey = parsedFileCache.keys().next().value;
    if (firstKey !== undefined) parsedFileCache.delete(firstKey);
  }
  parsedFileCache.set(cacheKey, { source, includeVariables, symbols: parsed });
  return parsed;
}

function resolveDirectiveSource(
  target: string,
  fromPath: string,
  ctx: OpenScadWorkspaceContext
): { resolvedPath: string; source: string; label: string } | null {
  const normTarget = normalizeScadPath(target);
  if (!normTarget) return null;

  const projectFiles = ctx.projectFiles || {};
  const installedLibs = ctx.installedLibraries || {};
  const fromDir = getDirName(fromPath);

  const projectCandidates = [
    fromDir ? normalizeScadPath(`${fromDir}/${normTarget}`) : normTarget,
    normTarget
  ];
  for (const cand of projectCandidates) {
    if (cand && Object.prototype.hasOwnProperty.call(projectFiles, cand)) {
      const content = projectFiles[cand];
      return {
        resolvedPath: cand,
        source: fileContentToString(content),
        label: cand
      };
    }
  }

  const libCandidates = [
    fromDir ? normalizeScadPath(`${fromDir}/${normTarget}`) : normTarget,
    normTarget
  ];
  for (const cand of libCandidates) {
    if (cand && Object.prototype.hasOwnProperty.call(installedLibs, cand)) {
      return {
        resolvedPath: cand,
        source: installedLibs[cand],
        label: cand
      };
    }
  }

  // Case-insensitive or suffix lookup in installed libraries (e.g., library subfolder mounts)
  const suffix = `/${normTarget.toLowerCase()}`;
  for (const [libPath, libSource] of Object.entries(installedLibs)) {
    const lower = normalizeScadPath(libPath).toLowerCase();
    if (lower === normTarget.toLowerCase() || lower.endsWith(suffix)) {
      return {
        resolvedPath: libPath,
        source: libSource,
        label: libPath
      };
    }
  }

  return null;
}

function extractDirectives(source: string): Array<{ type: 'include' | 'use'; target: string }> {
  const masked = stripCommentsAndStrings(source);
  const regex = /\b(include|use)\s*<([^>\r\n]+)>/g;
  const directives: Array<{ type: 'include' | 'use'; target: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(masked)) !== null) {
    const target = match[2].trim();
    if (target) {
      directives.push({ type: match[1] as 'include' | 'use', target });
    }
  }
  return directives;
}

/**
 * Collects deduplicated symbols from the active document plus included/used project and library files.
 */
export function collectWorkspaceSymbols(
  docText: string,
  ctx: OpenScadWorkspaceContext = {}
): OpenScadSymbol[] {
  const activePath = ctx.activeFilePath || 'main.scad';
  const merged = new Map<string, OpenScadSymbol>();

  const registerSymbol = (sym: OpenScadSymbol, overwriteExisting: boolean) => {
    const prev = merged.get(sym.name);
    if (!prev || overwriteExisting) {
      merged.set(sym.name, sym);
    }
  };

  // BFS through include/use directives (up to 1 nested level after direct includes: depth 1 & 2)
  const queue: Array<{ path: string; source: string; depth: number; allowVars: boolean; label: string }> = [];
  const visited = new Set<string>([normalizeScadPath(activePath)]);
  let scannedBytes = 0;

  for (const dir of extractDirectives(docText)) {
    const resolved = resolveDirectiveSource(dir.target, activePath, ctx);
    if (!resolved) continue;
    queue.push({
      path: resolved.resolvedPath,
      source: resolved.source,
      depth: 1,
      allowVars: dir.type === 'include',
      label: resolved.label
    });
  }

  let processedFiles = 0;
  while (queue.length > 0 && processedFiles < MAX_WORKSPACE_FILES) {
    const item = queue.shift()!;
    const normKey = `${normalizeScadPath(item.path)}|${item.allowVars ? 'inc' : 'use'}`;
    if (visited.has(normKey)) continue;
    visited.add(normKey);

    if (scannedBytes + item.source.length > MAX_WORKSPACE_BYTES) continue;
    scannedBytes += item.source.length;
    processedFiles++;

    const fileSymbols = getCachedFileSymbols(
      `${item.path}:${item.allowVars ? '1' : '0'}`,
      item.source,
      item.allowVars,
      item.label
    );
    for (const sym of fileSymbols) {
      registerSymbol(sym, false);
    }

    if (item.depth < 2) {
      for (const nested of extractDirectives(item.source)) {
        const resolvedNested = resolveDirectiveSource(nested.target, item.path, ctx);
        if (!resolvedNested) continue;
        queue.push({
          path: resolvedNested.resolvedPath,
          source: resolvedNested.source,
          depth: item.depth + 1,
          allowVars: item.allowVars && nested.type === 'include',
          label: resolvedNested.label
        });
      }
    }
  }

  // Local symbols in active file take highest priority over included/used ones
  const localSymbols = extractSymbolsFromScad(docText, {
    includeVariables: true,
    sourceLabel: 'Aktuelle Datei'
  });
  for (const sym of localSymbols) {
    registerSymbol(sym, true);
  }

  return Array.from(merged.values());
}

/**
 * Finds the nearest unclosed function/module call surrounding `pos` along with active argument metadata.
 */
export function findEnclosingCall(docText: string, pos: number): EnclosingCallContext | null {
  const prefix = docText.slice(0, pos);
  const { masked } = scanLexicalState(prefix);

  // Step A: walk backwards to locate the nearest enclosing `calleeName(`
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let openParenPos = -1;

  for (let i = masked.length - 1; i >= 0; i--) {
    const ch = masked[i];
    if (ch === ')') paren++;
    else if (ch === ']') bracket++;
    else if (ch === '}') brace++;
    else if (ch === '(') {
      if (paren > 0) {
        paren--;
      } else if (brace === 0) {
        openParenPos = i;
        break;
      } else {
        return null;
      }
    } else if (ch === '[') {
      if (bracket > 0) bracket--;
    } else if (ch === '{') {
      if (brace > 0) brace--;
      else return null; // Inside block body before call args
    } else if (ch === ';' && paren === 0 && bracket === 0 && brace === 0) {
      return null;
    }
  }

  if (openParenPos < 0) return null;

  const beforeParenMasked = masked.slice(0, openParenPos);
  const calleeMatch = beforeParenMasked.match(/([A-Za-z_$][\w$]*)\s*$/);
  if (!calleeMatch) return null;

  const calleeName = calleeMatch[1];
  const beforeCallee = beforeParenMasked.slice(0, beforeParenMasked.length - calleeMatch[0].length);
  // Skip `module foo(...)` and `function foo(...)` declaration headers
  if (/\b(?:module|function)\s+$/.test(beforeCallee)) {
    return null;
  }

  // Step B: scan forward inside the call from openParenPos + 1 to pos
  const argsSlice = docText.slice(openParenPos + 1, pos);
  const argsMasked = masked.slice(openParenPos + 1);
  let argParen = 0;
  let argBracket = 0;
  let argBrace = 0;
  let lastCommaOffset = -1;
  const completedArgSlices: string[] = [];
  let prevStart = 0;

  for (let i = 0; i < argsMasked.length; i++) {
    const ch = argsMasked[i];
    if (ch === '(') argParen++;
    else if (ch === ')' && argParen > 0) argParen--;
    else if (ch === '[') argBracket++;
    else if (ch === ']' && argBracket > 0) argBracket--;
    else if (ch === '{') argBrace++;
    else if (ch === '}' && argBrace > 0) argBrace--;
    else if (ch === ',' && argParen === 0 && argBracket === 0 && argBrace === 0) {
      completedArgSlices.push(argsSlice.slice(prevStart, i));
      prevStart = i + 1;
      lastCommaOffset = i;
    }
  }

  const usedParamNames = new Set<string>();
  for (const completed of completedArgSlices) {
    const named = completed.match(/^\s*([A-Za-z_$][\w$]*)\s*=/);
    if (named) usedParamNames.add(named[1]);
  }

  const currentArgMasked = argsMasked.slice(lastCommaOffset + 1);
  const currentNamedMatch = currentArgMasked.match(/^\s*([A-Za-z_$][\w$]*)\s*=/);
  const activeNamedParam = currentNamedMatch ? currentNamedMatch[1] : null;
  const isTypingParamName =
    activeNamedParam === null &&
    argParen === 0 &&
    argBracket === 0 &&
    argBrace === 0 &&
    /^\s*[A-Za-z_$]?[\w$]*$/.test(currentArgMasked);

  return {
    calleeName,
    openParenPos,
    argIndex: completedArgSlices.length,
    usedParamNames,
    activeNamedParam,
    isTypingParamName
  };
}

/**
 * Detects whether the cursor is currently completing a file path inside `include <...>`, `use <...>`, `import("...")`, or `surface("...")`.
 */
export function findPathCompletionContext(lineTextBeforeCursor: string): PathCompletionContext | null {
  const scadDirective = lineTextBeforeCursor.match(/\b(?:include|use)\s*<([^>\r\n]*)$/);
  if (scadDirective) {
    const query = scadDirective[1];
    return {
      kind: 'scad',
      from: lineTextBeforeCursor.length - query.length,
      query
    };
  }

  const assetCall = lineTextBeforeCursor.match(/\b(?:import|surface)\s*\([^"\n]*?(?:\bfile\s*=\s*)?"([^"\r\n]*)$/);
  if (assetCall) {
    const query = assetCall[1];
    return {
      kind: 'asset',
      from: lineTextBeforeCursor.length - query.length,
      query
    };
  }

  return null;
}

function lookupSymbol(
  name: string,
  workspaceSymbols: OpenScadSymbol[]
): OpenScadSymbol | undefined {
  return workspaceSymbols.find((s) => s.name === name) || BUILTIN_MAP.get(name);
}

function mapKindToCompletionType(kind: OpenScadSymbolKind): string {
  switch (kind) {
    case 'module':
      return 'function';
    case 'function':
      return 'method';
    case 'keyword':
      return 'keyword';
    case 'constant':
      return 'constant';
    case 'special':
    case 'variable':
    default:
      return 'variable';
  }
}

function collectPathOptions(
  pathCtx: PathCompletionContext,
  ctx: OpenScadWorkspaceContext
): Completion[] {
  const activeNorm = normalizeScadPath(ctx.activeFilePath || '');
  const activeDir = getDirName(activeNorm);
  const projectFiles = ctx.projectFiles || {};
  const installedLibs = ctx.installedLibraries || {};
  const options: Completion[] = [];
  const seen = new Set<string>();

  const toRelativeSuggestion = (filePath: string): string => {
    const norm = normalizeScadPath(filePath);
    if (activeDir && norm.startsWith(`${activeDir}/`)) {
      return norm.slice(activeDir.length + 1);
    }
    return norm;
  };

  if (pathCtx.kind === 'scad') {
    for (const filePath of Object.keys(projectFiles)) {
      const norm = normalizeScadPath(filePath);
      if (!norm.toLowerCase().endsWith('.scad') || norm === activeNorm) continue;
      const rel = toRelativeSuggestion(norm);
      if (!seen.has(rel)) {
        seen.add(rel);
        options.push({
          label: rel,
          type: 'text',
          detail: 'Projektdatei',
          boost: 20
        });
      }
    }

    for (const libPath of Object.keys(installedLibs)) {
      const norm = normalizeScadPath(libPath);
      if (!norm.toLowerCase().endsWith('.scad')) continue;
      if (!seen.has(norm)) {
        seen.add(norm);
        options.push({
          label: norm,
          type: 'namespace',
          detail: 'Bibliothek'
        });
      }
    }
  } else {
    for (const filePath of Object.keys(projectFiles)) {
      const norm = normalizeScadPath(filePath);
      if (!ASSET_EXT_REGEX.test(norm)) continue;
      const rel = toRelativeSuggestion(norm);
      if (!seen.has(rel)) {
        seen.add(rel);
        options.push({
          label: rel,
          type: 'text',
          detail: 'Projekt-Asset',
          boost: 20
        });
      }
    }
  }

  return options;
}

function symbolToCompletion(
  sym: OpenScadSymbol,
  hasFollowingOpenParen: boolean,
  isWorkspaceSymbol: boolean
): Completion {
  const detail = sym.detail || sym.signature;
  const infoText = sym.source ? `${sym.description}\n(${sym.source})` : sym.description;
  const base: Completion = {
    label: sym.name,
    type: mapKindToCompletionType(sym.kind),
    detail,
    info: infoText,
    boost: isWorkspaceSymbol ? 15 : 0
  };

  if (sym.snippet && !hasFollowingOpenParen) {
    return snippetCompletion(sym.snippet, base);
  }
  return base;
}

/**
 * Computes CodeMirror completions for a given OpenSCAD document, cursor position, and workspace context.
 */
export function buildOpenScadCompletions(
  docText: string,
  pos: number,
  explicit: boolean,
  ctx: OpenScadWorkspaceContext = {}
): CompletionResult | null {
  const lineStart = docText.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
  const lineBeforeCursor = docText.slice(lineStart, pos);

  // 1. File path completions inside `include <...>`, `use <...>`, `import("...")`, `surface("...")`
  const pathCtx = findPathCompletionContext(lineBeforeCursor);
  if (pathCtx) {
    const pathOptions = collectPathOptions(pathCtx, ctx);
    if (pathOptions.length === 0) return null;
    return {
      from: lineStart + pathCtx.from,
      to: pos,
      options: pathOptions,
      validFor: /^[^>"\r\n]*$/
    };
  }

  // 2. Skip auto-completions inside comments and ordinary strings (allow only if user tapped Ctrl+Space / Sparkles button)
  const inCommentOrString = isInsideCommentOrString(docText, pos);
  if (inCommentOrString && !explicit) {
    return null;
  }

  // Find identifier token immediately before cursor
  const wordMatch = lineBeforeCursor.match(/[\w$]+$/);
  const from = wordMatch ? pos - wordMatch[0].length : pos;
  const token = wordMatch ? wordMatch[0] : '';

  const workspaceSymbols = collectWorkspaceSymbols(docText, ctx);
  const callCtx = !inCommentOrString ? findEnclosingCall(docText, pos) : null;

  if (!explicit) {
    const isSpecialPrefix = token.startsWith('$');
    if (!isSpecialPrefix && token.length < 2) {
      return null;
    }
  }

  const options: Completion[] = [];

  // 3. Context-aware named parameters inside a module/function call
  if (callCtx && callCtx.isTypingParamName) {
    const calleeSym = lookupSymbol(callCtx.calleeName, workspaceSymbols);
    if (calleeSym?.params?.length) {
      for (const param of calleeSym.params) {
        if (callCtx.usedParamNames.has(param.name)) continue;
        const paramDetail = param.defaultValue ? `= ${param.defaultValue}` : 'Parameter';
        options.push({
          label: param.name,
          type: 'property',
          detail: paramDetail,
          info: param.description || `Parameter von ${calleeSym.name}`,
          apply: `${param.name} = `,
          boost: 50
        });
      }
    }
  }

  // 4. Built-in and workspace symbols (deduplicated: workspace wins over built-in)
  const hasFollowingOpenParen = /^[ \t]*\(/.test(docText.slice(pos, Math.min(docText.length, pos + 8)));
  const workspaceNames = new Set(workspaceSymbols.map((s) => s.name));

  for (const sym of workspaceSymbols) {
    options.push(symbolToCompletion(sym, hasFollowingOpenParen, true));
  }
  for (const sym of OPENSCAD_BUILTINS) {
    if (workspaceNames.has(sym.name)) continue;
    options.push(symbolToCompletion(sym, hasFollowingOpenParen, false));
  }

  if (options.length === 0) return null;

  return {
    from,
    to: pos,
    options,
    validFor: /^[\w$]*$/
  };
}

/**
 * Computes the live signature-hint payload when the cursor is inside a known module/function call.
 */
export function getSignatureHint(
  docText: string,
  pos: number,
  ctx: OpenScadWorkspaceContext = {}
): SignatureHint | null {
  const callCtx = findEnclosingCall(docText, pos);
  if (!callCtx) return null;

  const workspaceSymbols = collectWorkspaceSymbols(docText, ctx);
  const sym = lookupSymbol(callCtx.calleeName, workspaceSymbols);
  if (!sym) return null;

  const params = sym.params || [];
  let activeParamIndex = -1;
  if (params.length > 0) {
    if (callCtx.activeNamedParam) {
      activeParamIndex = params.findIndex((p) => p.name === callCtx.activeNamedParam);
    } else {
      activeParamIndex = Math.min(callCtx.argIndex, params.length - 1);
    }
  }

  return {
    pos: callCtx.openParenPos,
    callee: sym.name,
    signature: sym.signature,
    params,
    activeParamIndex,
    activeParamName: callCtx.activeNamedParam,
    description: sym.description,
    source: sym.source
  };
}

/**
 * Resolves hover documentation for the identifier at `pos`.
 */
export function getHoverDoc(
  docText: string,
  pos: number,
  ctx: OpenScadWorkspaceContext = {}
): HoverDocResult | null {
  if (pos < 0 || pos >= docText.length) return null;
  if (isInsideCommentOrString(docText, pos)) return null;

  const isIdentChar = (c: string) => /[\w$]/.test(c);
  if (!isIdentChar(docText[pos])) {
    if (pos > 0 && isIdentChar(docText[pos - 1])) {
      pos = pos - 1;
    } else {
      return null;
    }
  }

  let from = pos;
  while (from > 0 && isIdentChar(docText[from - 1])) from--;
  let to = pos + 1;
  while (to < docText.length && isIdentChar(docText[to])) to++;

  const word = docText.slice(from, to);
  if (!word) return null;

  const workspaceSymbols = collectWorkspaceSymbols(docText, ctx);
  const symbol = lookupSymbol(word, workspaceSymbols);
  if (!symbol) return null;

  return { from, to, symbol };
}

/**
 * Creates a CodeMirror 6 CompletionSource backed by the latest workspace context.
 */
export function createOpenScadCompletionSource(
  getContext: () => OpenScadWorkspaceContext
): CompletionSource {
  return (context: CompletionContext) => {
    const docText = context.state.doc.toString();
    return buildOpenScadCompletions(docText, context.pos, context.explicit, getContext());
  };
}

function buildSignatureTooltipDOM(hint: SignatureHint): HTMLElement {
  const dom = document.createElement('div');
  dom.className = 'cm-scad-signature-tooltip';

  const sigRow = document.createElement('div');
  sigRow.className = 'cm-scad-sig-row';

  if (hint.params.length > 0) {
    const nameSpan = document.createElement('span');
    nameSpan.className = 'cm-scad-sig-callee';
    nameSpan.textContent = `${hint.callee}(`;
    sigRow.appendChild(nameSpan);

    hint.params.forEach((param, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.textContent = ', ';
        sigRow.appendChild(sep);
      }
      const pSpan = document.createElement('span');
      if (idx === hint.activeParamIndex) {
        pSpan.className = 'cm-scad-param-active';
      }
      pSpan.textContent =
        param.defaultValue !== undefined ? `${param.name} = ${param.defaultValue}` : param.name;
      sigRow.appendChild(pSpan);
    });

    const closeSpan = document.createElement('span');
    closeSpan.textContent = ')';
    sigRow.appendChild(closeSpan);
  } else {
    sigRow.textContent = hint.signature;
  }

  dom.appendChild(sigRow);

  const activeParamDesc =
    hint.activeParamIndex >= 0 ? hint.params[hint.activeParamIndex]?.description : undefined;
  if (activeParamDesc) {
    const descRow = document.createElement('div');
    descRow.className = 'cm-scad-sig-desc';
    descRow.textContent = activeParamDesc;
    dom.appendChild(descRow);
  }

  return dom;
}

function buildHoverTooltipDOM(symbol: OpenScadSymbol): HTMLElement {
  const dom = document.createElement('div');
  dom.className = 'cm-scad-hover-tooltip';

  const sig = document.createElement('div');
  sig.className = 'cm-scad-hover-sig';
  sig.textContent = symbol.signature;
  dom.appendChild(sig);

  if (symbol.description) {
    const desc = document.createElement('div');
    desc.className = 'cm-scad-hover-desc';
    desc.textContent = symbol.description;
    dom.appendChild(desc);
  }

  if (symbol.source) {
    const src = document.createElement('div');
    src.className = 'cm-scad-hover-source';
    src.textContent = symbol.source;
    dom.appendChild(src);
  }

  return dom;
}

const signatureContextFacet = Facet.define<
  () => OpenScadWorkspaceContext,
  () => OpenScadWorkspaceContext
>({
  combine: (values) => values[values.length - 1] || (() => ({}))
});

const signatureFocusEffect = StateEffect.define<boolean>();
const signatureDismissEffect = StateEffect.define<void>();
const signatureTriggerEffect = StateEffect.define<void>();

const signatureFocusField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const eff of tr.effects) {
      if (eff.is(signatureFocusEffect)) return eff.value;
    }
    return value;
  }
});

interface SignatureTooltipState {
  activeOpenParenPos: number | null;
  tooltip: Tooltip | null;
}

const EMPTY_SIGNATURE_STATE: SignatureTooltipState = {
  activeOpenParenPos: null,
  tooltip: null
};

function isCompletionPopupOpen(state: EditorState): boolean {
  return currentCompletions(state).length > 0;
}

const signatureTooltipField = StateField.define<SignatureTooltipState>({
  create: () => EMPTY_SIGNATURE_STATE,
  update(prev, tr) {
    const hasFocus = tr.state.field(signatureFocusField);
    if (!hasFocus) return EMPTY_SIGNATURE_STATE;

    if (tr.effects.some((e) => e.is(signatureDismissEffect))) {
      return EMPTY_SIGNATURE_STATE;
    }

    if (isCompletionPopupOpen(tr.state)) {
      return EMPTY_SIGNATURE_STATE;
    }

    const explicitTrigger = tr.effects.some((e) => e.is(signatureTriggerEffect));
    let typedTriggerChar = false;
    if (tr.docChanged && tr.isUserEvent('input.type')) {
      tr.changes.iterChanges((_fA, _tA, _fB, _tB, inserted) => {
        if (inserted.length > 0 && inserted.length <= 4) {
          const txt = inserted.toString();
          if (txt.includes('(') || txt.includes(',')) {
            typedTriggerChar = true;
          }
        }
      });
    }

    const mappedPrevPos =
      prev.activeOpenParenPos !== null
        ? tr.changes.mapPos(prev.activeOpenParenPos, 1, MapMode.TrackDel)
        : null;

    if (!explicitTrigger && !typedTriggerChar && mappedPrevPos === null) {
      return EMPTY_SIGNATURE_STATE;
    }

    const focusToggled = tr.effects.some((e) => e.is(signatureFocusEffect));
    if (!tr.docChanged && !tr.selection && !explicitTrigger && !focusToggled) {
      return prev;
    }

    const head = tr.state.selection.main.head;
    const hint = getSignatureHint(
      tr.state.doc.toString(),
      head,
      tr.state.facet(signatureContextFacet)()
    );
    const hasParams = hint ? hint.params.length > 0 || !/\(\s*\)/.test(hint.signature) : false;
    if (!hint || (!explicitTrigger && !hasParams)) {
      return EMPTY_SIGNATURE_STATE;
    }

    if (!typedTriggerChar && !explicitTrigger && hint.pos !== mappedPrevPos) {
      return EMPTY_SIGNATURE_STATE;
    }

    return {
      activeOpenParenPos: hint.pos,
      tooltip: {
        pos: hint.pos,
        above: true,
        create: () => ({ dom: buildSignatureTooltipDOM(hint), offset: { x: 0, y: 8 } })
      }
    };
  },
  provide: (f) => showTooltip.from(f, (s) => s.tooltip)
});

/**
 * Dismisses the active OpenSCAD signature hint tooltip, if any.
 */
export function dismissSignatureTooltip(view: EditorView): boolean {
  const active = view.state.field(signatureTooltipField, false)?.tooltip;
  if (!active) return false;
  view.dispatch({ effects: signatureDismissEffect.of() });
  return true;
}

/**
 * Explicitly triggers the OpenSCAD signature hint tooltip at the current cursor position.
 */
export function triggerSignatureTooltip(view: EditorView): boolean {
  view.dispatch({
    effects: [signatureFocusEffect.of(true), signatureTriggerEffect.of()]
  });
  return true;
}

/**
 * Creates a CodeMirror 6 extension showing live parameter hints while typing inside module/function calls.
 */
export function createOpenScadSignatureTooltipExtension(
  getContext: () => OpenScadWorkspaceContext
): Extension {
  const focusHandlers = EditorView.domEventHandlers({
    focus(_event, view) {
      view.dispatch({ effects: signatureFocusEffect.of(true) });
      return false;
    },
    blur(event, view) {
      const related = event.relatedTarget as Node | null;
      if (related && related instanceof Element && related.closest('.cm-tooltip')) {
        return false;
      }
      view.dispatch({ effects: signatureFocusEffect.of(false) });
      return false;
    }
  });

  return [
    signatureContextFacet.of(getContext),
    signatureFocusField,
    signatureTooltipField,
    focusHandlers
  ];
}

/**
 * Creates a CodeMirror 6 hover tooltip extension showing OpenSCAD signatures & German docs on mouseover.
 */
export function createOpenScadHoverTooltipExtension(
  getContext: () => OpenScadWorkspaceContext
): Extension {
  return hoverTooltip(
    (view, pos) => {
      if (isCompletionPopupOpen(view.state)) return null;
      const docText = view.state.doc.toString();
      const docInfo = getHoverDoc(docText, pos, getContext());
      if (!docInfo) return null;

      return {
        pos: docInfo.from,
        end: docInfo.to,
        above: true,
        create: () => ({ dom: buildHoverTooltipDOM(docInfo.symbol), offset: { x: 0, y: 8 } })
      };
    },
    {
      hoverTime: 750,
      hideOnChange: true,
      hideOn: (tr) => isCompletionPopupOpen(tr.state)
    }
  );
}
