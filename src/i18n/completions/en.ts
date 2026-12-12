import type { BuiltinDocEntry } from './types';

export const BUILTIN_DOCS_EN = {
  cube: {
    description: 'Creates a cube or rectangular box at the origin or centered.',
    params: {
      size: 'Side length or vector [x, y, z]',
      center: 'Center at coordinate origin'
    }
  },
  sphere: {
    description: 'Creates a sphere with radius r or diameter d.',
    params: {
      r: 'Radius of the sphere',
      d: 'Diameter (alternative to r)',
      $fn: 'Number of fragments',
      $fa: 'Minimum angle per fragment',
      $fs: 'Minimum segment size'
    }
  },
  cylinder: {
    description: 'Creates a cylinder or truncated cone.',
    params: {
      h: 'Height along the Z axis',
      r1: 'Bottom radius',
      r2: 'Top radius',
      center: 'Center vertically on Z = 0',
      r: 'Uniform radius (sets r1 = r2 = r)',
      d: 'Uniform diameter',
      d1: 'Bottom diameter',
      d2: 'Top diameter'
    }
  },
  polyhedron: {
    description: 'Creates an arbitrary 3D polyhedron from points and face indices.',
    params: {
      points: 'List of 3D vertices [x, y, z]',
      faces: 'List of faces as vertex indices',
      convexity: 'Convexity hint for preview'
    }
  },
  circle: {
    description: 'Creates a 2D circle in the XY plane.',
    params: {
      r: 'Circle radius',
      d: 'Circle diameter',
      $fn: 'Number of segments (e.g. 6 for a hexagon)'
    }
  },
  square: {
    description: 'Creates a 2D rectangle or square in the XY plane.',
    params: {
      size: 'Side length or vector [x, y]',
      center: 'Center at origin'
    }
  },
  polygon: {
    description: 'Creates a 2D polygon from coordinates (optionally with holes via paths).',
    params: {
      points: 'List of 2D points [x, y]',
      paths: 'Index paths for outer outline and holes',
      convexity: 'Convexity for rendering'
    }
  },
  text: {
    description: 'Creates 2D text geometry (e.g. for linear_extrude).',
    params: {
      text: 'Text string to render',
      size: 'Font height',
      font: 'Font family (e.g. "Liberation Sans")',
      halign: '"left", "center", or "right"',
      valign: '"top", "center", "baseline", or "bottom"',
      spacing: 'Character spacing factor',
      direction: 'Writing direction ("ltr", "rtl", "ttb", "btt")',
      language: 'Language code',
      script: 'Script system'
    }
  },
  translate: {
    description: 'Moves child objects along the vector [x, y, z].',
    params: {
      v: 'Translation vector [x, y, z]'
    }
  },
  rotate: {
    description: 'Rotates child objects by angle a (degrees) or around axis v.',
    params: {
      a: 'Rotation angle in degrees (scalar or [x, y, z])',
      v: 'Optional rotation axis [x, y, z] when a is a scalar'
    }
  },
  scale: {
    description: 'Scales child objects along the axes.',
    params: {
      v: 'Scale factor or vector [x, y, z]'
    }
  },
  resize: {
    description: 'Resizes child geometry to match the target size newsize.',
    params: {
      newsize: 'Target dimensions [x, y, z] (0 = unchanged/auto)',
      auto: 'Proportional axis scaling (bool or [x, y, z])'
    }
  },
  mirror: {
    description: 'Mirrors child objects across the plane with normal vector v.',
    params: {
      v: 'Normal vector of the mirror plane'
    }
  },
  multmatrix: {
    description: 'Applies an affine 4×4 transformation matrix m to child objects.',
    params: {
      m: '4×4 transformation matrix (list of 4 rows of 4 values)'
    }
  },
  color: {
    description: 'Colors child objects in F5 preview (e.g. "red" or [r, g, b]).',
    params: {
      c: 'Color name, hex string, or [r, g, b] / [r, g, b, a] (0..1)',
      alpha: 'Opacity from 0.0 (invisible) to 1.0'
    }
  },
  offset: {
    description: 'Expands or shrinks 2D outlines outward/inward (e.g. for rounding).',
    params: {
      r: 'Rounding radius (positive = outward, negative = inward)',
      delta: 'Linear offset without circular arcs',
      chamfer: 'Chamfer corners when using delta'
    }
  },
  hull: {
    description: 'Computes the convex hull around all child objects.'
  },
  minkowski: {
    description: 'Computes the Minkowski sum of child objects (e.g. edge rounding).',
    params: {
      convexity: 'Convexity hint'
    }
  },
  linear_extrude: {
    description: 'Extrudes 2D objects linearly along Z into 3D geometry.',
    params: {
      height: 'Extrusion height (must be > 0)',
      center: 'Center along Z = 0',
      convexity: 'Convexity for F5 preview',
      twist: 'Twist angle in degrees over height',
      slices: 'Subdivisions along Z when using twist/scale',
      scale: 'Top face scale (scalar or [x, y])',
      $fn: 'Resolution for arcs / twist'
    }
  },
  rotate_extrude: {
    description: 'Revolves 2D geometry (X >= 0) around the Z axis into a solid of revolution.',
    params: {
      angle: 'Revolution angle in degrees',
      convexity: 'Convexity for F5 preview',
      $fn: 'Number of revolution segments'
    }
  },
  projection: {
    description: 'Projects 3D objects onto the XY plane (or slices at Z = 0 with cut = true).',
    params: {
      cut: 'true = slice at Z = 0, false = silhouette projection'
    }
  },
  render: {
    description: 'Forces eager geometry evaluation even in F5 preview.',
    params: {
      convexity: 'Convexity for OpenCSG rendering'
    }
  },
  surface: {
    description: 'Creates a 3D heightmap from an image or text height data file.',
    params: {
      file: 'Path to PNG or DAT file',
      center: 'Center in X/Y',
      invert: 'Invert height values',
      convexity: 'Convexity hint'
    }
  },
  import: {
    description: 'Imports an external 3D/2D file (.stl, .3mf, .svg, .dxf, .off, .amf).',
    params: {
      file: 'Relative path to project file',
      convexity: 'Convexity hint for preview',
      layer: 'Optional DXF/SVG layer',
      dpi: 'Resolution for SVG import',
      center: 'Center imported object (depending on format)'
    }
  },
  children: {
    description: 'Renders the child modules passed to a custom module.',
    params: {
      idx: 'Optional index or index range of the child'
    }
  },
  union: {
    description: 'Unites all contained child objects into one body.'
  },
  difference: {
    description: 'Subtracts all subsequent child objects from the first child object.'
  },
  intersection: {
    description: 'Computes the intersection of all contained child objects.'
  },
  module: {
    description: 'Defines a reusable OpenSCAD geometry module.'
  },
  function: {
    description: 'Defines a mathematical or list-returning function.'
  },
  for: {
    description: 'Repeats geometry or values in a loop.'
  },
  intersection_for: {
    description: 'Computes the intersection across all loop iterations.'
  },
  if: {
    description: 'Conditional execution of geometry or branches.'
  },
  else: {
    description: 'Alternative branch following an if condition.'
  },
  let: {
    description: 'Binds local helper variables inside an expression or module.'
  },
  each: {
    description: 'Unpacks sublists flatly inside a list comprehension.'
  },
  include: {
    signature: 'include <file.scad>',
    description: 'Includes modules, functions, AND top-level variables from a file (with code execution).'
  },
  use: {
    signature: 'use <file.scad>',
    description: 'Imports only modules and functions from a library without global variables.'
  },
  assert: {
    description: 'Checks a condition and aborts with message if false.',
    params: {
      condition: 'Boolean expression to verify',
      message: 'Error message on failure'
    },
    snippet: 'assert(${1:condition}, "${2:Invalid value}");'
  },
  echo: {
    description: 'Writes debug values to the OpenSCAD console.'
  },
  $fn: {
    description: 'Fixed number of segments for circles, spheres, and cylinders (> 0 overrides $fa/$fs).'
  },
  $fa: {
    description: 'Minimum angle in degrees per circle fragment (default: 12).'
  },
  $fs: {
    description: 'Minimum edge length per circle fragment in mm (default: 2).'
  },
  $preview: {
    description: 'true in preview mode (F5), false during full render / export (F6).'
  },
  $t: {
    description: 'Animation progress between 0 and 1.'
  },
  $webscad: {
    description: 'Always true in WebSCAD (undef in desktop OpenSCAD). Warning-free check: !is_undef($webscad) && $webscad'
  },
  $webscad_version: {
    description: 'WebSCAD version as vector [{major}, {minor}, {patch}] (analogous to version(), comparable with >=).'
  },
  $webscad_version_num: {
    description: 'WebSCAD version as integer {num} (Major*10000 + Minor*100 + Patch, analogous to version_num()).'
  },
  $children: {
    description: 'Number of child modules passed to the current module.'
  },
  $vpr: {
    description: 'Current camera rotation in the viewport.'
  },
  $vpt: {
    description: 'Current camera target point (translation) in the viewport.'
  },
  $vpd: {
    description: 'Current camera distance.'
  },
  $vpf: {
    description: 'Camera field of view in degrees.'
  },
  abs: { description: 'Absolute value of a number.' },
  sign: { description: 'Sign of x (-1, 0, or 1).' },
  sin: { description: 'Sine (angle in degrees).' },
  cos: { description: 'Cosine (angle in degrees).' },
  tan: { description: 'Tangent (angle in degrees).' },
  acos: { description: 'Arc cosine (result in degrees).' },
  asin: { description: 'Arc sine (result in degrees).' },
  atan: { description: 'Arc tangent (result in degrees).' },
  atan2: { description: 'Full-circle arc tangent of y/x in degrees (-180..180).' },
  floor: { description: 'Rounds down to the nearest smaller integer.' },
  round: { description: 'Rounds to the nearest integer.' },
  ceil: { description: 'Rounds up to the nearest larger integer.' },
  ln: { description: 'Natural logarithm base e.' },
  log: { description: 'Base-10 logarithm.' },
  pow: { description: 'Power base^exponent.' },
  sqrt: { description: 'Square root of x.' },
  exp: { description: 'Exponential function e^x.' },
  rands: { description: 'Generates a list of uniformly distributed random numbers.' },
  min: { description: 'Smallest value among arguments or list.' },
  max: { description: 'Largest value among arguments or list.' },
  norm: { description: 'Euclidean length (magnitude) of a vector v.' },
  cross: { description: 'Cross product of two 2D or 3D vectors.' },
  len: { description: 'Length of a list or string.' },
  concat: { description: 'Concatenates multiple lists or values into one list.' },
  lookup: { description: 'Linear interpolation using a key-value lookup table.' },
  str: { description: 'Converts values into a concatenated string.' },
  chr: { description: 'Creates characters from Unicode code points.' },
  ord: { description: 'Returns the Unicode code point of the first character.' },
  search: { description: 'Searches indices of matching items in strings or lists.' },
  textmetrics: { description: 'Returns bounding box and positioning metrics for text.' },
  version: { description: 'Returns the OpenSCAD version as vector [year, month, patch].' },
  version_num: { description: 'Returns the OpenSCAD version as integer YYYYMMDD.' },
  is_undef: { description: 'Checks whether x is undefined.' },
  is_bool: { description: 'Checks whether x is a boolean.' },
  is_num: { description: 'Checks whether x is a number.' },
  is_string: { description: 'Checks whether x is a string.' },
  is_list: { description: 'Checks whether x is a list/vector.' },
  is_function: { description: 'Checks whether x is a function literal.' },
  PI: { description: 'Circle constant π.' },
  true: { description: 'Boolean truth value "true".' },
  false: { description: 'Boolean truth value "false".' },
  undef: { description: 'Special value for undefined variables/parameters.' }
} as const satisfies Record<string, BuiltinDocEntry>;

export type BuiltinSymbolKey = keyof typeof BUILTIN_DOCS_EN;
