import type { BuiltinDocsMap } from './types';
import type { BuiltinSymbolKey } from './en';

export const BUILTIN_DOCS_DE: BuiltinDocsMap<BuiltinSymbolKey> = {
  cube: {
    description: 'Erzeugt einen Quader oder Würfel ab dem Ursprung bzw. zentriert.',
    params: {
      size: 'Seitenlänge oder Vektor [x, y, z]',
      center: 'Am Koordinatenursprung zentrieren'
    }
  },
  sphere: {
    description: 'Erzeugt eine Kugel mit Radius r oder Durchmesser d.',
    params: {
      r: 'Radius der Kugel',
      d: 'Durchmesser (alternativ zu r)',
      $fn: 'Anzahl der Segmente',
      $fa: 'Minimaler Winkel je Fragment',
      $fs: 'Minimale Segmentgröße'
    }
  },
  cylinder: {
    description: 'Erzeugt einen Zylinder oder Kegelstumpf.',
    params: {
      h: 'Höhe entlang der Z-Achse',
      r1: 'Unterer Radius',
      r2: 'Oberer Radius',
      center: 'Vertikal auf Z = 0 zentrieren',
      r: 'Einheitlicher Radius (setzt r1 = r2 = r)',
      d: 'Einheitlicher Durchmesser',
      d1: 'Unterer Durchmesser',
      d2: 'Oberer Durchmesser'
    }
  },
  polyhedron: {
    description: 'Erzeugt einen beliebigen 3D-Vielflächner aus Punkten und Flächen-Indizes.',
    params: {
      points: 'Liste von 3D-Eckpunkten [x, y, z]',
      faces: 'Liste der Flächen als Punkt-Indizes',
      convexity: 'Konvexitäts-Hinweis für Preview'
    }
  },
  circle: {
    description: 'Erzeugt eine 2D-Kreisfläche in der XY-Ebene.',
    params: {
      r: 'Kreisradius',
      d: 'Kreisdurchmesser',
      $fn: 'Anzahl der Segmente (z. B. 6 für Sechseck)'
    }
  },
  square: {
    description: 'Erzeugt ein 2D-Rechteck oder Quadrat in der XY-Ebene.',
    params: {
      size: 'Seitenlänge oder Vektor [x, y]',
      center: 'Am Ursprung zentrieren'
    }
  },
  polygon: {
    description: 'Erzeugt ein 2D-Polygon aus Koordinaten (optional mit Löchern via paths).',
    params: {
      points: 'Liste von 2D-Punkten [x, y]',
      paths: 'Index-Pfade für Außenkontur und Löcher',
      convexity: 'Konvexität für Rendering'
    }
  },
  text: {
    description: 'Erzeugt 2D-Textgeometrie (z. B. für linear_extrude).',
    params: {
      text: 'Darzustellender Text',
      size: 'Schrifthöhe',
      font: 'Schriftart (z. B. "Liberation Sans")',
      halign: '"left", "center" oder "right"',
      valign: '"top", "center", "baseline" oder "bottom"',
      spacing: 'Zeichenabstand-Faktor',
      direction: 'Schreibrichtung ("ltr", "rtl", "ttb", "btt")',
      language: 'Sprachcode',
      script: 'Schriftsystem'
    }
  },
  translate: {
    description: 'Verschiebt Kind-Objekte entlang des Vektors [x, y, z].',
    params: {
      v: 'Verschiebungsvektor [x, y, z]'
    }
  },
  rotate: {
    description: 'Dreht Kind-Objekte um Winkel a (Grad) oder um Achse v.',
    params: {
      a: 'Drehwinkel in Grad (Skalar oder [x, y, z])',
      v: 'Optionale Drehachse [x, y, z], wenn a ein Skalar ist'
    }
  },
  scale: {
    description: 'Skaliert Kind-Objekte entlang der Achsen.',
    params: {
      v: 'Skalierungsfaktor oder Vektor [x, y, z]'
    }
  },
  resize: {
    description: 'Passt die Kind-Geometrie exakt auf die Zielgröße newsize an.',
    params: {
      newsize: 'Zielabmessungen [x, y, z] (0 = unverändert/auto)',
      auto: 'Proportionale Achsen-Anpassung (Bool oder [x, y, z])'
    }
  },
  mirror: {
    description: 'Spiegelt Kind-Objekte an der Ebene mit Normalenvektor v.',
    params: {
      v: 'Normalenvektor der Spiegelebene'
    }
  },
  multmatrix: {
    description: 'Wendet eine affine 4×4-Transformationsmatrix m auf Kind-Objekte an.',
    params: {
      m: '4×4 Transformationsmatrix (Liste von 4 Zeilen à 4 Werten)'
    }
  },
  color: {
    description: 'Färbt Kind-Objekte in der F5-Vorschau ein (z. B. "red" oder [r, g, b]).',
    params: {
      c: 'Farbname, Hex-String oder [r, g, b] / [r, g, b, a] (0..1)',
      alpha: 'Deckkraft von 0.0 (unsichtbar) bis 1.0'
    }
  },
  offset: {
    description: 'Erweitert oder verkleinert 2D-Konturen nach außen/innen (z. B. für Abrundungen).',
    params: {
      r: 'Abrundungsradius (positiv = nach außen, negativ = nach innen)',
      delta: 'Linearer Versatz ohne Kreisbogen',
      chamfer: 'Ecken bei delta abfasen'
    }
  },
  hull: {
    description: 'Bildet die konvexe Hülle um alle enthaltenen Kind-Objekte.'
  },
  minkowski: {
    description: 'Bildet die Minkowski-Summe der Kind-Objekte (z. B. Kantenverrundung).',
    params: {
      convexity: 'Konvexitäts-Hinweis'
    }
  },
  linear_extrude: {
    description: 'Extrudiert 2D-Objekte linear in die Z-Richtung zu 3D-Geometrie.',
    params: {
      height: 'Extrusionshöhe (muss > 0 sein)',
      center: 'Entlang Z = 0 zentrieren',
      convexity: 'Konvexität für F5-Preview',
      twist: 'Verdrehung in Grad über die Höhe',
      slices: 'Unterteilungen entlang Z bei twist/scale',
      scale: 'Skalierung der Oberseite (Skalar oder [x, y])',
      $fn: 'Auflösung für Bögen / Twist'
    }
  },
  rotate_extrude: {
    description: 'Rotiert 2D-Geometrie (X >= 0) um die Z-Achse zu einem Drehkörper.',
    params: {
      angle: 'Rotationswinkel in Grad',
      convexity: 'Konvexität für F5-Preview',
      $fn: 'Anzahl der Rotationssegmente'
    }
  },
  projection: {
    description: 'Projiziert 3D-Objekte auf die XY-Ebene (oder schneidet bei Z = 0 mit cut = true).',
    params: {
      cut: 'true = Schnitt bei Z = 0, false = Schattenriss'
    }
  },
  render: {
    description: 'Erzwingt vorzeitige Geometrie-Auswertung auch in der F5-Vorschau.',
    params: {
      convexity: 'Konvexität für OpenCSG-Darstellung'
    }
  },
  surface: {
    description: 'Erzeugt ein 3D-Höhenprofil aus einer Bild- oder Text-Höhendatei.',
    params: {
      file: 'Pfad zur PNG- oder DAT-Datei',
      center: 'In X/Y zentrieren',
      invert: 'Höhenwerte invertieren',
      convexity: 'Konvexitäts-Hinweis'
    }
  },
  import: {
    description: 'Importiert eine externe 3D/2D-Datei (.stl, .3mf, .svg, .dxf, .off, .amf).',
    params: {
      file: 'Relativer Pfad zur Projektdatei',
      convexity: 'Konvexitäts-Hinweis für Preview',
      layer: 'Optionaler DXF/SVG-Layer',
      dpi: 'Auflösung für SVG-Import',
      center: 'Importiertes Objekt zentrieren (je nach Format)'
    }
  },
  children: {
    description: 'Rendert die an ein benutzerdefiniertes Modul übergebenen Kind-Module.',
    params: {
      idx: 'Optionaler Index oder Index-Bereich des Kindes'
    }
  },
  union: {
    description: 'Vereinigt alle enthaltenen Kind-Objekte zu einem Körper.'
  },
  difference: {
    description: 'Zieht alle nachfolgenden Kind-Objekte vom ersten Kind-Objekt ab.'
  },
  intersection: {
    description: 'Bildet die Schnittmenge aller enthaltenen Kind-Objekte.'
  },
  module: {
    description: 'Definiert ein wiederverwendbares OpenSCAD-Geometriemodul.'
  },
  function: {
    description: 'Definiert eine mathematische oder Listen-Funktion.'
  },
  for: {
    description: 'Wiederholt Geometrie oder Werte in einer Schleife.'
  },
  intersection_for: {
    description: 'Bildet die Schnittmenge über alle Schleifendurchläufe.'
  },
  if: {
    description: 'Bedingte Ausführung von Geometrie oder Zweigen.'
  },
  else: {
    description: 'Alternativzweig nach einer if-Bedingung.'
  },
  let: {
    description: 'Bindet lokale Hilfsvariablen innerhalb eines Ausdrucks oder Moduls.'
  },
  each: {
    description: 'Entpackt Unterlisten flach innerhalb einer List-Comprehension.'
  },
  include: {
    signature: 'include <datei.scad>',
    description:
      'Bindet Module, Funktionen UND Top-Level-Variablen einer Datei ein (inkl. Code-Ausführung).'
  },
  use: {
    signature: 'use <datei.scad>',
    description: 'Importiert nur Module und Funktionen einer Bibliothek ohne globale Variablen.'
  },
  assert: {
    description: 'Prüft eine Bedingung und bricht mit message ab, falls false.',
    params: {
      condition: 'Zu prüfender Wahrheitswert',
      message: 'Fehlermeldung bei Fehlschlag'
    },
    snippet: 'assert(${1:condition}, "${2:Ungültiger Wert}");'
  },
  echo: {
    description: 'Schreibt Debug-Werte in die OpenSCAD-Konsole.'
  },
  $fn: {
    description:
      'Feste Anzahl an Segmenten für Kreise, Kugeln und Zylinder (> 0 überschreibt $fa/$fs).'
  },
  $fa: {
    description: 'Minimaler Winkel in Grad pro Kreissegment (Standard: 12).'
  },
  $fs: {
    description: 'Minimale Kantenlänge pro Kreissegment in mm (Standard: 2).'
  },
  $preview: {
    description: 'true im Vorschau-Modus (F5), false beim vollen Render / Export (F6).'
  },
  $t: {
    description: 'Animations-Fortschritt zwischen 0 und 1.'
  },
  $webscad: {
    description:
      'In WebSCAD immer true (in Desktop-OpenSCAD undef). Warnungsfreie Prüfung: !is_undef($webscad) && $webscad'
  },
  $webscad_version: {
    description:
      'WebSCAD-Version als Vektor [{major}, {minor}, {patch}] (analog zu version(), vergleichbar mit >=).'
  },
  $webscad_version_num: {
    description:
      'WebSCAD-Version als Ganzzahl {num} (Major*10000 + Minor*100 + Patch, analog zu version_num()).'
  },
  $children: {
    description: 'Anzahl der an das aktuelle Modul übergebenen Kind-Module.'
  },
  $vpr: {
    description: 'Aktuelle Kamera-Rotation im Viewport.'
  },
  $vpt: {
    description: 'Aktuelle Kamera-Zielpunkt (Translation) im Viewport.'
  },
  $vpd: {
    description: 'Aktuelle Kamera-Distanz.'
  },
  $vpf: {
    description: 'Kamera-Sichtfeld (Field of View) in Grad.'
  },
  abs: { description: 'Betrag einer Zahl.' },
  sign: { description: 'Vorzeichen von x (-1, 0 oder 1).' },
  sin: { description: 'Sinus (Winkel in Grad).' },
  cos: { description: 'Cosinus (Winkel in Grad).' },
  tan: { description: 'Tangens (Winkel in Grad).' },
  acos: { description: 'Arkuskosinus (Ergebnis in Grad).' },
  asin: { description: 'Arkussinus (Ergebnis in Grad).' },
  atan: { description: 'Arkustangens (Ergebnis in Grad).' },
  atan2: { description: 'Vollkreis-Arkustangens von y/x in Grad (-180..180).' },
  floor: { description: 'Rundet zur nächstkleineren Ganzzahl ab.' },
  round: { description: 'Rundet auf die nächste Ganzzahl.' },
  ceil: { description: 'Rundet zur nächstgrößeren Ganzzahl auf.' },
  ln: { description: 'Natürlicher Logarithmus zur Basis e.' },
  log: { description: 'Dekadischer Logarithmus zur Basis 10.' },
  pow: { description: 'Potenz base^exponent.' },
  sqrt: { description: 'Quadratwurzel von x.' },
  exp: { description: 'Exponentialfunktion e^x.' },
  rands: { description: 'Erzeugt eine Liste gleichverteilter Zufallszahlen.' },
  min: { description: 'Kleinster Wert der Argumente oder Liste.' },
  max: { description: 'Größter Wert der Argumente oder Liste.' },
  norm: { description: 'Euklidische Länge (Betrag) eines Vektors v.' },
  cross: { description: 'Kreuzprodukt zweier 2D- oder 3D-Vektoren.' },
  len: { description: 'Länge einer Liste oder Zeichenkette.' },
  concat: { description: 'Verbindet mehrere Listen oder Werte zu einer Liste.' },
  lookup: { description: 'Lineare Interpolation anhand einer Schlüssel-Wert-Tabelle.' },
  str: { description: 'Wandelt Werte in eine zusammengesetzte Zeichenkette um.' },
  chr: { description: 'Erzeugt Zeichen aus Unicode-Codepoints.' },
  ord: { description: 'Liefert den Unicode-Codepoint des ersten Zeichens.' },
  search: { description: 'Sucht Indizes passender Einträge in Strings oder Listen.' },
  textmetrics: { description: 'Liefert Abmessungen und Positionierungs-Metriken für einen Text.' },
  version: { description: 'Gibt die OpenSCAD-Version als Vektor [Jahr, Monat, Patch] zurück.' },
  version_num: { description: 'Gibt die OpenSCAD-Version als Ganzzahl YYYYMMDD zurück.' },
  is_undef: { description: 'Prüft, ob x undefiniert ist.' },
  is_bool: { description: 'Prüft, ob x ein Wahrheitswert ist.' },
  is_num: { description: 'Prüft, ob x eine Zahl ist.' },
  is_string: { description: 'Prüft, ob x eine Zeichenkette ist.' },
  is_list: { description: 'Prüft, ob x eine Liste/ein Vektor ist.' },
  is_function: { description: 'Prüft, ob x ein Funktions-Literal ist.' },
  PI: { description: 'Kreiszahl π.' },
  true: { description: 'Boolescher Wahrheitswert „wahr“.' },
  false: { description: 'Boolescher Wahrheitswert „falsch“.' },
  undef: { description: 'Spezialwert für nicht definierte Variablen/Parameter.' }
};
