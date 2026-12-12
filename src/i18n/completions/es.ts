import type { BuiltinDocsMap } from './types';
import type { BuiltinSymbolKey } from './en';

export const BUILTIN_DOCS_ES: BuiltinDocsMap<BuiltinSymbolKey> = {
  cube: {
    description: 'Crea un cubo o prisma rectangular en el origen o centrado.',
    params: {
      size: 'Longitud de lado o vector [x, y, z]',
      center: 'Centrar en el origen de coordenadas'
    }
  },
  sphere: {
    description: 'Crea una esfera con radio r o diámetro d.',
    params: {
      r: 'Radio de la esfera',
      d: 'Diámetro (alternativa a r)',
      $fn: 'Número de segmentos',
      $fa: 'Ángulo mínimo por fragmento',
      $fs: 'Tamaño mínimo de segmento'
    }
  },
  cylinder: {
    description: 'Crea un cilindro o cono truncado.',
    params: {
      h: 'Altura a lo largo del eje Z',
      r1: 'Radio inferior',
      r2: 'Radio superior',
      center: 'Centrar verticalmente en Z = 0',
      r: 'Radio uniforme (establece r1 = r2 = r)',
      d: 'Diámetro uniforme',
      d1: 'Diámetro inferior',
      d2: 'Diámetro superior'
    }
  },
  polyhedron: {
    description: 'Crea un poliedro 3D arbitrario a partir de puntos e índices de caras.',
    params: {
      points: 'Lista de vértices 3D [x, y, z]',
      faces: 'Lista de caras como índices de vértices',
      convexity: 'Sugerencia de convexidad para la vista previa'
    }
  },
  circle: {
    description: 'Crea un círculo 2D en el plano XY.',
    params: {
      r: 'Radio del círculo',
      d: 'Diámetro del círculo',
      $fn: 'Número de segmentos (p. ej. 6 para un hexágono)'
    }
  },
  square: {
    description: 'Crea un rectángulo o cuadrado 2D en el plano XY.',
    params: {
      size: 'Longitud de lado o vector [x, y]',
      center: 'Centrar en el origen'
    }
  },
  polygon: {
    description: 'Crea un polígono 2D desde coordenadas (opcionalmente con huecos vía paths).',
    params: {
      points: 'Lista de puntos 2D [x, y]',
      paths: 'Rutas de índices para contorno exterior y huecos',
      convexity: 'Convexidad para el renderizado'
    }
  },
  text: {
    description: 'Genera geometría de texto 2D (p. ej. para linear_extrude).',
    params: {
      text: 'Texto a mostrar',
      size: 'Altura de fuente',
      font: 'Tipo de letra (p. ej. "Liberation Sans")',
      halign: '"left", "center" o "right"',
      valign: '"top", "center", "baseline" o "bottom"',
      spacing: 'Factor de espaciado entre caracteres',
      direction: 'Dirección de escritura ("ltr", "rtl", "ttb", "btt")',
      language: 'Código de idioma',
      script: 'Sistema de escritura'
    }
  },
  translate: {
    description: 'Desplaza los objetos hijos según el vector [x, y, z].',
    params: {
      v: 'Vector de traslación [x, y, z]'
    }
  },
  rotate: {
    description: 'Rota los objetos hijos un ángulo a (grados) o alrededor del eje v.',
    params: {
      a: 'Ángulo de rotación en grados (escalar o [x, y, z])',
      v: 'Eje de rotación opcional [x, y, z] cuando a es escalar'
    }
  },
  scale: {
    description: 'Escala los objetos hijos a lo largo de los ejes.',
    params: {
      v: 'Factor de escala o vector [x, y, z]'
    }
  },
  resize: {
    description: 'Redimensiona la geometría hija exactamente al tamaño objetivo newsize.',
    params: {
      newsize: 'Dimensiones objetivo [x, y, z] (0 = sin cambio/auto)',
      auto: 'Ajuste proporcional de ejes (booleano o [x, y, z])'
    }
  },
  mirror: {
    description: 'Refleja los objetos hijos respecto al plano con vector normal v.',
    params: {
      v: 'Vector normal del plano de simetría'
    }
  },
  multmatrix: {
    description: 'Aplica una matriz afín de transformación 4×4 m a los objetos hijos.',
    params: {
      m: 'Matriz de transformación 4×4 (lista de 4 filas de 4 valores)'
    }
  },
  color: {
    description: 'Colorea los objetos hijos en la vista previa F5 (p. ej. "red" o [r, g, b]).',
    params: {
      c: 'Nombre de color, cadena hex o [r, g, b] / [r, g, b, a] (0..1)',
      alpha: 'Opacidad de 0.0 (invisible) a 1.0'
    }
  },
  offset: {
    description: 'Expande o contrae contornos 2D hacia fuera/dentro (p. ej. redondeos).',
    params: {
      r: 'Radio de redondeo (positivo = exterior, negativo = interior)',
      delta: 'Desplazamiento lineal sin arcos circulares',
      chamfer: 'Achaflanar esquinas con delta'
    }
  },
  hull: {
    description: 'Calcula la envolvente convexa alrededor de todos los objetos hijos.'
  },
  minkowski: {
    description: 'Calcula la suma de Minkowski de los objetos hijos (p. ej. redondeo de bordes).',
    params: {
      convexity: 'Sugerencia de convexidad'
    }
  },
  linear_extrude: {
    description: 'Extruye linealmente objetos 2D a lo largo de Z en geometría 3D.',
    params: {
      height: 'Altura de extrusión (debe ser > 0)',
      center: 'Centrar en Z = 0',
      convexity: 'Convexidad para la vista previa F5',
      twist: 'Giro en grados a lo largo de la altura',
      slices: 'Subdivisiones a lo largo de Z con twist/scale',
      scale: 'Escala de la cara superior (escalar o [x, y])',
      $fn: 'Resolución para arcos / torsión'
    }
  },
  rotate_extrude: {
    description: 'Revoluciona geometría 2D (X >= 0) alrededor del eje Z en un sólido.',
    params: {
      angle: 'Ángulo de revolución en grados',
      convexity: 'Convexidad para la vista previa F5',
      $fn: 'Número de segmentos de revolución'
    }
  },
  projection: {
    description: 'Proyecta objetos 3D sobre el plano XY (o corta en Z = 0 con cut = true).',
    params: {
      cut: 'true = corte en Z = 0, false = proyección de silueta'
    }
  },
  render: {
    description: 'Fuerza la evaluación previa de geometría incluso en la vista previa F5.',
    params: {
      convexity: 'Convexidad para renderizado OpenCSG'
    }
  },
  surface: {
    description: 'Genera un mapa de alturas 3D desde una imagen o archivo de texto.',
    params: {
      file: 'Ruta al archivo PNG o DAT',
      center: 'Centrar en X/Y',
      invert: 'Invertir valores de altura',
      convexity: 'Sugerencia de convexidad'
    }
  },
  import: {
    description: 'Importa un archivo 3D/2D externo (.stl, .3mf, .svg, .dxf, .off, .amf).',
    params: {
      file: 'Ruta relativa al archivo del proyecto',
      convexity: 'Sugerencia de convexidad para vista previa',
      layer: 'Capa DXF/SVG opcional',
      dpi: 'Resolución para importación SVG',
      center: 'Centrar el objeto importado (según el formato)'
    }
  },
  children: {
    description: 'Renderiza los módulos hijos pasados a un módulo personalizado.',
    params: {
      idx: 'Índice o rango de índices opcional del hijo'
    }
  },
  union: {
    description: 'Une todos los objetos hijos contenidos en un solo cuerpo.'
  },
  difference: {
    description: 'Resta todos los objetos hijos siguientes del primer objeto hijo.'
  },
  intersection: {
    description: 'Calcula la intersección de todos los objetos hijos contenidos.'
  },
  module: {
    description: 'Define un módulo geométrico reutilizable de OpenSCAD.'
  },
  function: {
    description: 'Define una función matemática o de listas.'
  },
  for: {
    description: 'Repite geometría o valores en un bucle.'
  },
  intersection_for: {
    description: 'Calcula la intersección a través de todas las iteraciones del bucle.'
  },
  if: {
    description: 'Ejecución condicional de geometría o ramas.'
  },
  else: {
    description: 'Rama alternativa tras una condición if.'
  },
  let: {
    description: 'Asocia variables auxiliares locales dentro de una expresión o módulo.'
  },
  each: {
    description: 'Desempaqueta sublistas de forma plana dentro de una comprensión de listas.'
  },
  include: {
    signature: 'include <archivo.scad>',
    description:
      'Incluye módulos, funciones Y variables globales de un archivo (con ejecución de código).'
  },
  use: {
    signature: 'use <archivo.scad>',
    description: 'Importa solo módulos y funciones de una biblioteca sin variables globales.'
  },
  assert: {
    description: 'Comprueba una condición y detiene con message si es falsa.',
    params: {
      condition: 'Condición booleana a comprobar',
      message: 'Mensaje de error si falla'
    },
    snippet: 'assert(${1:condition}, "${2:Valor no válido}");'
  },
  echo: {
    description: 'Escribe valores de depuración en la consola de OpenSCAD.'
  },
  $fn: {
    description:
      'Número fijo de segmentos para círculos, esferas y cilindros (> 0 anula $fa/$fs).'
  },
  $fa: {
    description: 'Ángulo mínimo en grados por fragmento circular (por defecto: 12).'
  },
  $fs: {
    description: 'Longitud mínima de arista por fragmento circular en mm (por defecto: 2).'
  },
  $preview: {
    description: 'true en modo vista previa (F5), false en render completo / exportación (F6).'
  },
  $t: {
    description: 'Progreso de animación entre 0 y 1.'
  },
  $webscad: {
    description:
      'Siempre true en WebSCAD (undef en OpenSCAD de escritorio). Comprobación sin avisos: !is_undef($webscad) && $webscad'
  },
  $webscad_version: {
    description:
      'Versión de WebSCAD como vector [{major}, {minor}, {patch}] (análogo a version(), comparable con >=).'
  },
  $webscad_version_num: {
    description:
      'Versión de WebSCAD como entero {num} (Major*10000 + Minor*100 + Patch, análogo a version_num()).'
  },
  $children: {
    description: 'Número de módulos hijos pasados al módulo actual.'
  },
  $vpr: {
    description: 'Rotación actual de la cámara en la vista.'
  },
  $vpt: {
    description: 'Punto objetivo actual (traslación) de la cámara.'
  },
  $vpd: {
    description: 'Distancia actual de la cámara.'
  },
  $vpf: {
    description: 'Campo de visión (Field of View) de la cámara en grados.'
  },
  abs: { description: 'Valor absoluto de un número.' },
  sign: { description: 'Signo de x (-1, 0 o 1).' },
  sin: { description: 'Seno (ángulo en grados).' },
  cos: { description: 'Coseno (ángulo en grados).' },
  tan: { description: 'Tangente (ángulo en grados).' },
  acos: { description: 'Arcocoseno (resultado en grados).' },
  asin: { description: 'Arcoseno (resultado en grados).' },
  atan: { description: 'Arcotangente (resultado en grados).' },
  atan2: { description: 'Arcotangente de círculo completo de y/x en grados (-180..180).' },
  floor: { description: 'Redondea al entero inferior más próximo.' },
  round: { description: 'Redondea al entero más próximo.' },
  ceil: { description: 'Redondea al entero superior más próximo.' },
  ln: { description: 'Logaritmo natural en base e.' },
  log: { description: 'Logaritmo decimal en base 10.' },
  pow: { description: 'Potencia base^exponent.' },
  sqrt: { description: 'Raíz cuadrada de x.' },
  exp: { description: 'Función exponencial e^x.' },
  rands: { description: 'Genera una lista de números aleatorios uniformes.' },
  min: { description: 'Valor mínimo de los argumentos o la lista.' },
  max: { description: 'Valor máximo de los argumentos o la lista.' },
  norm: { description: 'Longitud euclidiana (módulo) de un vector v.' },
  cross: { description: 'Producto vectorial de dos vectores 2D o 3D.' },
  len: { description: 'Longitud de una lista o cadena.' },
  concat: { description: 'Concatena varias listas o valores en una sola lista.' },
  lookup: { description: 'Interpolación lineal usando una tabla clave-valor.' },
  str: { description: 'Convierte valores en una cadena concatenada.' },
  chr: { description: 'Crea caracteres a partir de puntos de código Unicode.' },
  ord: { description: 'Devuelve el punto de código Unicode del primer carácter.' },
  search: { description: 'Busca índices de elementos coincidentes en cadenas o listas.' },
  textmetrics: { description: 'Devuelve dimensiones y métricas de posicionamiento de un texto.' },
  version: { description: 'Devuelve la versión de OpenSCAD como vector [año, mes, parche].' },
  version_num: { description: 'Devuelve la versión de OpenSCAD como entero AAAAMMDD.' },
  is_undef: { description: 'Comprueba si x no está definido.' },
  is_bool: { description: 'Comprueba si x es un booleano.' },
  is_num: { description: 'Comprueba si x es un número.' },
  is_string: { description: 'Comprueba si x es una cadena.' },
  is_list: { description: 'Comprueba si x es una lista/vector.' },
  is_function: { description: 'Comprueba si x es un literal de función.' },
  PI: { description: 'Constante π.' },
  true: { description: 'Valor booleano «verdadero».' },
  false: { description: 'Valor booleano «falso».' },
  undef: { description: 'Valor especial para variables/parámetros sin definir.' }
};
