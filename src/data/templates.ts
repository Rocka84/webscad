export interface Template {
  id: string;
  name: string;
  description: string;
  code: string;
}

export const TEMPLATES: Template[] = [
  {
    id: 'parametric_box',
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
  {
    id: 'spur_gear',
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
  {
    id: 'phone_stand',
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
  }
];
