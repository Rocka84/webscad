import { DEFAULT_LOCALE, SupportedLocale, getCurrentLocale } from '../i18n';

export interface Template {
  id: string;
  name: string;
  description: string;
  code: string;
}

interface TemplateTranslation {
  name: string;
  description: string;
  code: string;
}

const TEMPLATE_IDS = [
  'parametric_box',
  'spur_gear',
  'phone_stand',
  'animated_gears'
] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

const TEMPLATE_TRANSLATIONS: Record<SupportedLocale, Record<TemplateId, TemplateTranslation>> = {
  en: {
    parametric_box: {
      name: 'Parametric Box',
      description: 'Storage box with customizable wall thickness and rounded corners',
      code: `// Parametric Box for 3D Printing
$fn = 40;

width = 60;      // [30:120]
depth = 40;      // [20:80]
height = 25;     // [10:60]
wall = 2.4;      // [1.2:0.4:4.0]
radius = 4;      // [0:8]

module rounded_cube(w, d, h, r) {
  hull() {
    translate([r, r, 0]) cylinder(h = h, r = r);
    translate([w - r, r, 0]) cylinder(h = h, r = r);
    translate([r, d - r, 0]) cylinder(h = h, r = r);
    translate([w - r, d - r, 0]) cylinder(h = h, r = r);
  }
}

difference() {
  // Outer shell
  rounded_cube(width, depth, height, radius);
  
  // Inner cavity
  translate([wall, wall, wall])
    rounded_cube(width - 2*wall, depth - 2*wall, height, max(0.5, radius - wall));
}
`
    },
    spur_gear: {
      name: 'Spur Gear',
      description: 'Parametric spur gear with center bore',
      code: `// Parametric Spur Gear
$fn = 32;

teeth = 16;         // [8:40]
gear_radius = 25;   // [15:50]
thickness = 6;      // [3:20]
bore_diameter = 5;  // [3:12]

module tooth() {
  polygon(points = [
    [-2, 0],
    [-1.2, 5],
    [1.2, 5],
    [2, 0]
  ]);
}

difference() {
  union() {
    cylinder(h = thickness, r = gear_radius, center = true);
    for (i = [0 : teeth - 1]) {
      rotate([0, 0, i * (360 / teeth)])
        translate([gear_radius, 0, 0])
          linear_extrude(height = thickness, center = true)
            tooth();
    }
  }
  // Center bore
  cylinder(h = thickness + 2, r = bore_diameter / 2, center = true);
}
`
    },
    phone_stand: {
      name: 'Smartphone Stand',
      description: 'Compact desktop stand with adjustable tilt angle',
      code: `// Smartphone Stand
$fn = 32;

angle = 68;       // [45:85]
slot_depth = 13;  // [8:20]
width = 45;       // [30:80]

difference() {
  // Main wedge
  cube([50, width, 40]);

  // Phone backrest slope
  translate([15, -1, 10])
    rotate([0, 90 - angle, 0])
      cube([60, width + 2, 80]);

  // Phone stop groove
  translate([12, -1, 10])
    rotate([0, 90 - angle, 0])
      translate([-slot_depth, 0, 0])
        cube([slot_depth, width + 2, 14]);
}
`
    },
    animated_gears: {
      name: 'Animated Gear Duo ($t)',
      description: 'Two meshing gears and pointer animated via $t (0–1)',
      code: `// Animated Gear Duo (uses OpenSCAD $t from 0 to 1)
$fn = 24;

teeth_a = 12;   // [8:24]
teeth_b = 18;   // [12:36]
thickness = 6;  // [3:15]

tooth_pitch = 6.2;
r_a = teeth_a * tooth_pitch / (2 * PI);
r_b = teeth_b * tooth_pitch / (2 * PI);
center_dist = r_a + r_b;

module gear(teeth, pitch_r, h) {
  difference() {
    union() {
      cylinder(h = h, r = pitch_r - 1.2, center = true);
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * (360 / teeth)])
          translate([pitch_r - 1.4, 0, 0])
            linear_extrude(height = h, center = true)
              polygon(points = [
                [0, -1.55],
                [2.8, -0.85],
                [2.8, 0.85],
                [0, 1.55]
              ]);
      }
    }
    cylinder(h = h + 2, r = 3, center = true);
  }
}

// Base plate & axles
color("SlateGray") {
  translate([center_dist / 2, 0, -thickness / 2 - 2])
    cube([center_dist + r_a + r_b + 8, max(r_a, r_b) * 2 + 8, 3], center = true);
  translate([0, 0, 0])
    cylinder(h = thickness + 4, r = 2.6, center = true);
  translate([center_dist, 0, 0])
    cylinder(h = thickness + 4, r = 2.6, center = true);
}

// Drive gear (left) with pointer
rotate([0, 0, $t * 360]) {
  color("Orange") gear(teeth_a, r_a, thickness);
  color("Gold") translate([r_a * 0.45, 0, thickness / 2 + 1])
    cube([r_a * 0.7, 2.5, 2], center = true);
}

// Driven gear (right, counter-rotating with proper tooth mesh offset)
translate([center_dist, 0, 0])
  rotate([0, 0, -$t * 360 * (teeth_a / teeth_b) + 180 + 180 / teeth_b]) {
    color("DeepSkyBlue") gear(teeth_b, r_b, thickness);
    for (k = [0 : 2]) {
      color("LightSkyBlue") rotate([0, 0, k * 120])
        translate([r_b * 0.45, 0, thickness / 2 + 0.8])
          cylinder(h = 1.6, r = 2.2, center = true);
    }
  }
`
    }
  },
  de: {
    parametric_box: {
      name: 'Parametrische Box',
      description: 'Aufbewahrungsbox mit anpassbarer Wandstärke und abgerundeten Ecken',
      code: `// Parametrische Box für 3D-Druck
$fn = 40;

width = 60;      // [30:120]
depth = 40;      // [20:80]
height = 25;     // [10:60]
wall = 2.4;      // [1.2:0.4:4.0]
radius = 4;      // [0:8]

module rounded_cube(w, d, h, r) {
  hull() {
    translate([r, r, 0]) cylinder(h = h, r = r);
    translate([w - r, r, 0]) cylinder(h = h, r = r);
    translate([r, d - r, 0]) cylinder(h = h, r = r);
    translate([w - r, d - r, 0]) cylinder(h = h, r = r);
  }
}

difference() {
  // Aussenwand
  rounded_cube(width, depth, height, radius);
  
  // Innenraum
  translate([wall, wall, wall])
    rounded_cube(width - 2*wall, depth - 2*wall, height, max(0.5, radius - wall));
}
`
    },
    spur_gear: {
      name: 'Zahnrad (Spur Gear)',
      description: 'Parametrisches Zahnrad mit Mittelbohrung',
      code: `// Parametrisches Zahnrad
$fn = 32;

teeth = 16;         // [8:40]
gear_radius = 25;   // [15:50]
thickness = 6;      // [3:20]
bore_diameter = 5;  // [3:12]

module tooth() {
  polygon(points = [
    [-2, 0],
    [-1.2, 5],
    [1.2, 5],
    [2, 0]
  ]);
}

difference() {
  union() {
    cylinder(h = thickness, r = gear_radius, center = true);
    for (i = [0 : teeth - 1]) {
      rotate([0, 0, i * (360 / teeth)])
        translate([gear_radius, 0, 0])
          linear_extrude(height = thickness, center = true)
            tooth();
    }
  }
  // Achsbohrung
  cylinder(h = thickness + 2, r = bore_diameter / 2, center = true);
}
`
    },
    phone_stand: {
      name: 'Smartphone-Ständer',
      description: 'Klappbarer Desktop-Ständer mit Neigungswinkel',
      code: `// Smartphone Halterung
$fn = 32;

angle = 68;       // [45:85]
slot_depth = 13;  // [8:20]
width = 45;       // [30:80]

difference() {
  // Hauptkeil
  cube([50, width, 40]);

  // Schräge für Handy
  translate([15, -1, 10])
    rotate([0, 90 - angle, 0])
      cube([60, width + 2, 80]);

  // Handystopp-Nut
  translate([12, -1, 10])
    rotate([0, 90 - angle, 0])
      translate([-slot_depth, 0, 0])
        cube([slot_depth, width + 2, 14]);
}
`
    },
    animated_gears: {
      name: 'Animiertes Zahnrad-Duo ($t)',
      description: 'Zwei ineinandergreifende Zahnräder und Zeiger, animiert über $t (0–1)',
      code: `// Animiertes Zahnrad-Duo (nutzt OpenSCAD $t von 0 bis 1)
$fn = 24;

teeth_a = 12;   // [8:24]
teeth_b = 18;   // [12:36]
thickness = 6;  // [3:15]

tooth_pitch = 6.2;
r_a = teeth_a * tooth_pitch / (2 * PI);
r_b = teeth_b * tooth_pitch / (2 * PI);
center_dist = r_a + r_b;

module gear(teeth, pitch_r, h) {
  difference() {
    union() {
      cylinder(h = h, r = pitch_r - 1.2, center = true);
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * (360 / teeth)])
          translate([pitch_r - 1.4, 0, 0])
            linear_extrude(height = h, center = true)
              polygon(points = [
                [0, -1.55],
                [2.8, -0.85],
                [2.8, 0.85],
                [0, 1.55]
              ]);
      }
    }
    cylinder(h = h + 2, r = 3, center = true);
  }
}

// Grundplatte & Achsen
color("SlateGray") {
  translate([center_dist / 2, 0, -thickness / 2 - 2])
    cube([center_dist + r_a + r_b + 8, max(r_a, r_b) * 2 + 8, 3], center = true);
  translate([0, 0, 0])
    cylinder(h = thickness + 4, r = 2.6, center = true);
  translate([center_dist, 0, 0])
    cylinder(h = thickness + 4, r = 2.6, center = true);
}

// Antriebsrad (links) mit Zeiger
rotate([0, 0, $t * 360]) {
  color("Orange") gear(teeth_a, r_a, thickness);
  color("Gold") translate([r_a * 0.45, 0, thickness / 2 + 1])
    cube([r_a * 0.7, 2.5, 2], center = true);
}

// Abtriebsrad (rechts, gegenläufig mit korrektem Zahnversatz)
translate([center_dist, 0, 0])
  rotate([0, 0, -$t * 360 * (teeth_a / teeth_b) + 180 + 180 / teeth_b]) {
    color("DeepSkyBlue") gear(teeth_b, r_b, thickness);
    for (k = [0 : 2]) {
      color("LightSkyBlue") rotate([0, 0, k * 120])
        translate([r_b * 0.45, 0, thickness / 2 + 0.8])
          cylinder(h = 1.6, r = 2.2, center = true);
    }
  }
`
    }
  },
  fr: {
    parametric_box: {
      name: 'Boîte paramétrique',
      description: 'Boîte de rangement avec épaisseur de paroi réglable et coins arrondis',
      code: `// Boîte paramétrique pour impression 3D
$fn = 40;

width = 60;      // [30:120]
depth = 40;      // [20:80]
height = 25;     // [10:60]
wall = 2.4;      // [1.2:0.4:4.0]
radius = 4;      // [0:8]

module rounded_cube(w, d, h, r) {
  hull() {
    translate([r, r, 0]) cylinder(h = h, r = r);
    translate([w - r, r, 0]) cylinder(h = h, r = r);
    translate([r, d - r, 0]) cylinder(h = h, r = r);
    translate([w - r, d - r, 0]) cylinder(h = h, r = r);
  }
}

difference() {
  // Paroi extérieure
  rounded_cube(width, depth, height, radius);
  
  // Cavité intérieure
  translate([wall, wall, wall])
    rounded_cube(width - 2*wall, depth - 2*wall, height, max(0.5, radius - wall));
}
`
    },
    spur_gear: {
      name: 'Engrenage droit',
      description: 'Engrenage droit paramétrique avec alésage central',
      code: `// Engrenage droit paramétrique
$fn = 32;

teeth = 16;         // [8:40]
gear_radius = 25;   // [15:50]
thickness = 6;      // [3:20]
bore_diameter = 5;  // [3:12]

module tooth() {
  polygon(points = [
    [-2, 0],
    [-1.2, 5],
    [1.2, 5],
    [2, 0]
  ]);
}

difference() {
  union() {
    cylinder(h = thickness, r = gear_radius, center = true);
    for (i = [0 : teeth - 1]) {
      rotate([0, 0, i * (360 / teeth)])
        translate([gear_radius, 0, 0])
          linear_extrude(height = thickness, center = true)
            tooth();
    }
  }
  // Alésage central
  cylinder(h = thickness + 2, r = bore_diameter / 2, center = true);
}
`
    },
    phone_stand: {
      name: 'Support de smartphone',
      description: "Support de bureau compact avec angle d'inclinaison réglable",
      code: `// Support de smartphone
$fn = 32;

angle = 68;       // [45:85]
slot_depth = 13;  // [8:20]
width = 45;       // [30:80]

difference() {
  // Bloc principal
  cube([50, width, 40]);

  // Plan incliné du téléphone
  translate([15, -1, 10])
    rotate([0, 90 - angle, 0])
      cube([60, width + 2, 80]);

  // Rainure de retenue
  translate([12, -1, 10])
    rotate([0, 90 - angle, 0])
      translate([-slot_depth, 0, 0])
        cube([slot_depth, width + 2, 14]);
}
`
    },
    animated_gears: {
      name: 'Duo d’engrenages animé ($t)',
      description: 'Deux engrenages engrenés avec aiguille, animés via $t (0–1)',
      code: `// Duo d'engrenages animé (utilise OpenSCAD $t de 0 à 1)
$fn = 24;

teeth_a = 12;   // [8:24]
teeth_b = 18;   // [12:36]
thickness = 6;  // [3:15]

tooth_pitch = 6.2;
r_a = teeth_a * tooth_pitch / (2 * PI);
r_b = teeth_b * tooth_pitch / (2 * PI);
center_dist = r_a + r_b;

module gear(teeth, pitch_r, h) {
  difference() {
    union() {
      cylinder(h = h, r = pitch_r - 1.2, center = true);
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * (360 / teeth)])
          translate([pitch_r - 1.4, 0, 0])
            linear_extrude(height = h, center = true)
              polygon(points = [
                [0, -1.55],
                [2.8, -0.85],
                [2.8, 0.85],
                [0, 1.55]
              ]);
      }
    }
    cylinder(h = h + 2, r = 3, center = true);
  }
}

// Socle et axes
color("SlateGray") {
  translate([center_dist / 2, 0, -thickness / 2 - 2])
    cube([center_dist + r_a + r_b + 8, max(r_a, r_b) * 2 + 8, 3], center = true);
  translate([0, 0, 0])
    cylinder(h = thickness + 4, r = 2.6, center = true);
  translate([center_dist, 0, 0])
    cylinder(h = thickness + 4, r = 2.6, center = true);
}

// Roue motrice (gauche) avec aiguille
rotate([0, 0, $t * 360]) {
  color("Orange") gear(teeth_a, r_a, thickness);
  color("Gold") translate([r_a * 0.45, 0, thickness / 2 + 1])
    cube([r_a * 0.7, 2.5, 2], center = true);
}

// Roue menée (droite, rotation inverse avec décalage des dents)
translate([center_dist, 0, 0])
  rotate([0, 0, -$t * 360 * (teeth_a / teeth_b) + 180 + 180 / teeth_b]) {
    color("DeepSkyBlue") gear(teeth_b, r_b, thickness);
    for (k = [0 : 2]) {
      color("LightSkyBlue") rotate([0, 0, k * 120])
        translate([r_b * 0.45, 0, thickness / 2 + 0.8])
          cylinder(h = 1.6, r = 2.2, center = true);
    }
  }
`
    }
  },
  es: {
    parametric_box: {
      name: 'Caja paramétrica',
      description: 'Caja de almacenamiento con grosor de pared ajustable y esquinas redondeadas',
      code: `// Caja paramétrica para impresión 3D
$fn = 40;

width = 60;      // [30:120]
depth = 40;      // [20:80]
height = 25;     // [10:60]
wall = 2.4;      // [1.2:0.4:4.0]
radius = 4;      // [0:8]

module rounded_cube(w, d, h, r) {
  hull() {
    translate([r, r, 0]) cylinder(h = h, r = r);
    translate([w - r, r, 0]) cylinder(h = h, r = r);
    translate([r, d - r, 0]) cylinder(h = h, r = r);
    translate([w - r, d - r, 0]) cylinder(h = h, r = r);
  }
}

difference() {
  // Pared exterior
  rounded_cube(width, depth, height, radius);
  
  // Cavidad interior
  translate([wall, wall, wall])
    rounded_cube(width - 2*wall, depth - 2*wall, height, max(0.5, radius - wall));
}
`
    },
    spur_gear: {
      name: 'Engranaje recto',
      description: 'Engranaje recto paramétrico con orificio central',
      code: `// Engranaje recto paramétrico
$fn = 32;

teeth = 16;         // [8:40]
gear_radius = 25;   // [15:50]
thickness = 6;      // [3:20]
bore_diameter = 5;  // [3:12]

module tooth() {
  polygon(points = [
    [-2, 0],
    [-1.2, 5],
    [1.2, 5],
    [2, 0]
  ]);
}

difference() {
  union() {
    cylinder(h = thickness, r = gear_radius, center = true);
    for (i = [0 : teeth - 1]) {
      rotate([0, 0, i * (360 / teeth)])
        translate([gear_radius, 0, 0])
          linear_extrude(height = thickness, center = true)
            tooth();
    }
  }
  // Orificio central
  cylinder(h = thickness + 2, r = bore_diameter / 2, center = true);
}
`
    },
    phone_stand: {
      name: 'Soporte para móvil',
      description: 'Soporte compacto de escritorio con ángulo de inclinación ajustable',
      code: `// Soporte para smartphone
$fn = 32;

angle = 68;       // [45:85]
slot_depth = 13;  // [8:20]
width = 45;       // [30:80]

difference() {
  // Cuña principal
  cube([50, width, 40]);

  // Inclinación para el móvil
  translate([15, -1, 10])
    rotate([0, 90 - angle, 0])
      cube([60, width + 2, 80]);

  // Ranura de tope
  translate([12, -1, 10])
    rotate([0, 90 - angle, 0])
      translate([-slot_depth, 0, 0])
        cube([slot_depth, width + 2, 14]);
}
`
    },
    animated_gears: {
      name: 'Dúo de engranajes animado ($t)',
      description: 'Dos engranajes engranados con aguja, animados mediante $t (0–1)',
      code: `// Dúo de engranajes animado (usa OpenSCAD $t de 0 a 1)
$fn = 24;

teeth_a = 12;   // [8:24]
teeth_b = 18;   // [12:36]
thickness = 6;  // [3:15]

tooth_pitch = 6.2;
r_a = teeth_a * tooth_pitch / (2 * PI);
r_b = teeth_b * tooth_pitch / (2 * PI);
center_dist = r_a + r_b;

module gear(teeth, pitch_r, h) {
  difference() {
    union() {
      cylinder(h = h, r = pitch_r - 1.2, center = true);
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * (360 / teeth)])
          translate([pitch_r - 1.4, 0, 0])
            linear_extrude(height = h, center = true)
              polygon(points = [
                [0, -1.55],
                [2.8, -0.85],
                [2.8, 0.85],
                [0, 1.55]
              ]);
      }
    }
    cylinder(h = h + 2, r = 3, center = true);
  }
}

// Placa base y ejes
color("SlateGray") {
  translate([center_dist / 2, 0, -thickness / 2 - 2])
    cube([center_dist + r_a + r_b + 8, max(r_a, r_b) * 2 + 8, 3], center = true);
  translate([0, 0, 0])
    cylinder(h = thickness + 4, r = 2.6, center = true);
  translate([center_dist, 0, 0])
    cylinder(h = thickness + 4, r = 2.6, center = true);
}

// Engranaje motor (izquierda) con aguja
rotate([0, 0, $t * 360]) {
  color("Orange") gear(teeth_a, r_a, thickness);
  color("Gold") translate([r_a * 0.45, 0, thickness / 2 + 1])
    cube([r_a * 0.7, 2.5, 2], center = true);
}

// Engranaje conducido (derecha, giro inverso con desfase de dientes)
translate([center_dist, 0, 0])
  rotate([0, 0, -$t * 360 * (teeth_a / teeth_b) + 180 + 180 / teeth_b]) {
    color("DeepSkyBlue") gear(teeth_b, r_b, thickness);
    for (k = [0 : 2]) {
      color("LightSkyBlue") rotate([0, 0, k * 120])
        translate([r_b * 0.45, 0, thickness / 2 + 0.8])
          cylinder(h = 1.6, r = 2.2, center = true);
    }
  }
`
    }
  }
};

export function getLocalizedTemplates(locale: SupportedLocale = getCurrentLocale()): Template[] {
  const dict = TEMPLATE_TRANSLATIONS[locale] || TEMPLATE_TRANSLATIONS[DEFAULT_LOCALE];
  return TEMPLATE_IDS.map((id) => ({
    id,
    ...dict[id]
  }));
}

export function getLocalizedTemplate(
  id: string,
  locale: SupportedLocale = getCurrentLocale()
): Template {
  const list = getLocalizedTemplates(locale);
  return list.find((item) => item.id === id) || list[0];
}

export const TEMPLATES: Template[] = getLocalizedTemplates(DEFAULT_LOCALE);
