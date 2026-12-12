import type { BuiltinDocsMap } from './types';
import type { BuiltinSymbolKey } from './en';

export const BUILTIN_DOCS_FR: BuiltinDocsMap<BuiltinSymbolKey> = {
  cube: {
    description: "Crée un pavé ou un cube à l'origine ou centré.",
    params: {
      size: 'Longueur de côté ou vecteur [x, y, z]',
      center: "Centrer sur l'origine des coordonnées"
    }
  },
  sphere: {
    description: 'Crée une sphère de rayon r ou de diamètre d.',
    params: {
      r: 'Rayon de la sphère',
      d: 'Diamètre (alternatif à r)',
      $fn: 'Nombre de segments',
      $fa: 'Angle minimal par fragment',
      $fs: 'Taille minimale de segment'
    }
  },
  cylinder: {
    description: 'Crée un cylindre ou un tronc de cône.',
    params: {
      h: "Hauteur le long de l'axe Z",
      r1: 'Rayon inférieur',
      r2: 'Rayon supérieur',
      center: 'Centrer verticalement sur Z = 0',
      r: 'Rayon uniforme (définit r1 = r2 = r)',
      d: 'Diamètre uniforme',
      d1: 'Diamètre inférieur',
      d2: 'Diamètre supérieur'
    }
  },
  polyhedron: {
    description: 'Crée un polyèdre 3D quelconque à partir de points et d’indices de faces.',
    params: {
      points: 'Liste des sommets 3D [x, y, z]',
      faces: 'Liste des faces en indices de points',
      convexity: "Indice de convexité pour l'aperçu"
    }
  },
  circle: {
    description: 'Crée un disque 2D dans le plan XY.',
    params: {
      r: 'Rayon du cercle',
      d: 'Diamètre du cercle',
      $fn: 'Nombre de segments (ex. 6 pour un hexagone)'
    }
  },
  square: {
    description: 'Crée un rectangle ou un carré 2D dans le plan XY.',
    params: {
      size: 'Longueur de côté ou vecteur [x, y]',
      center: "Centrer sur l'origine"
    }
  },
  polygon: {
    description: 'Crée un polygone 2D à partir de coordonnées (avec trous optionnels via paths).',
    params: {
      points: 'Liste de points 2D [x, y]',
      paths: "Chemins d'indices pour contour externe et trous",
      convexity: 'Convexité pour le rendu'
    }
  },
  text: {
    description: 'Génère une géométrie de texte 2D (ex. pour linear_extrude).',
    params: {
      text: 'Texte à afficher',
      size: 'Hauteur de police',
      font: 'Police (ex. "Liberation Sans")',
      halign: '"left", "center" ou "right"',
      valign: '"top", "center", "baseline" ou "bottom"',
      spacing: "Facteur d'espacement des caractères",
      direction: 'Sens d’écriture ("ltr", "rtl", "ttb", "btt")',
      language: 'Code langue',
      script: "Système d'écriture"
    }
  },
  translate: {
    description: 'Déplace les objets enfants selon le vecteur [x, y, z].',
    params: {
      v: 'Vecteur de translation [x, y, z]'
    }
  },
  rotate: {
    description: "Pivote les objets enfants d'un angle a (degrés) ou autour de l'axe v.",
    params: {
      a: 'Angle de rotation en degrés (scalaire ou [x, y, z])',
      v: 'Axe de rotation optionnel [x, y, z] si a est scalaire'
    }
  },
  scale: {
    description: 'Met à l’échelle les objets enfants le long des axes.',
    params: {
      v: "Facteur d'échelle ou vecteur [x, y, z]"
    }
  },
  resize: {
    description: 'Redimensionne la géométrie enfant exactement aux dimensions cibles newsize.',
    params: {
      newsize: 'Dimensions cibles [x, y, z] (0 = inchangé/auto)',
      auto: 'Mise à l’échelle proportionnelle des axes (bool ou [x, y, z])'
    }
  },
  mirror: {
    description: 'Effectue une symétrie des objets enfants par rapport au plan de normale v.',
    params: {
      v: 'Vecteur normal du plan de symétrie'
    }
  },
  multmatrix: {
    description: 'Applique une matrice de transformation affine 4×4 m aux objets enfants.',
    params: {
      m: 'Matrice de transformation 4×4 (liste de 4 lignes de 4 valeurs)'
    }
  },
  color: {
    description: 'Colore les objets enfants dans l’aperçu F5 (ex. "red" ou [r, g, b]).',
    params: {
      c: 'Nom de couleur, code hex ou [r, g, b] / [r, g, b, a] (0..1)',
      alpha: 'Opacité de 0.0 (invisible) à 1.0'
    }
  },
  offset: {
    description: 'Décale des contours 2D vers l’extérieur/intérieur (ex. pour arrondis).',
    params: {
      r: "Rayon d'arrondi (positif = extérieur, négatif = intérieur)",
      delta: 'Décalage linéaire sans arc de cercle',
      chamfer: 'Chanfreiner les coins avec delta'
    }
  },
  hull: {
    description: "Calcule l'enveloppe convexe de tous les objets enfants."
  },
  minkowski: {
    description: 'Calcule la somme de Minkowski des objets enfants (ex. chanfrein/arrondi).',
    params: {
      convexity: 'Indice de convexité'
    }
  },
  linear_extrude: {
    description: 'Extrude linéairement des objets 2D selon Z en géométrie 3D.',
    params: {
      height: "Hauteur d'extrusion (doit être > 0)",
      center: 'Centrer le long de Z = 0',
      convexity: "Convexité pour l'aperçu F5",
      twist: 'Torsion en degrés sur la hauteur',
      slices: 'Subdivisions le long de Z avec twist/scale',
      scale: 'Échelle du sommet (scalaire ou [x, y])',
      $fn: 'Résolution des arcs / torsions'
    }
  },
  rotate_extrude: {
    description: "Fait tourner une géométrie 2D (X >= 0) autour de l'axe Z en solide de révolution.",
    params: {
      angle: 'Angle de révolution en degrés',
      convexity: "Convexité pour l'aperçu F5",
      $fn: 'Nombre de segments de révolution'
    }
  },
  projection: {
    description: 'Projette des objets 3D sur le plan XY (ou coupe à Z = 0 avec cut = true).',
    params: {
      cut: 'true = coupe à Z = 0, false = projection en silhouette'
    }
  },
  render: {
    description: "Force l'évaluation anticipée de la géométrie même dans l'aperçu F5.",
    params: {
      convexity: 'Convexité pour le rendu OpenCSG'
    }
  },
  surface: {
    description: "Crée une carte d'élévation 3D depuis une image ou un fichier de hauteurs.",
    params: {
      file: 'Chemin vers le fichier PNG ou DAT',
      center: 'Centrer en X/Y',
      invert: 'Inverser les valeurs de hauteur',
      convexity: 'Indice de convexité'
    }
  },
  import: {
    description: 'Importe un fichier 3D/2D externe (.stl, .3mf, .svg, .dxf, .off, .amf).',
    params: {
      file: 'Chemin relatif vers le fichier du projet',
      convexity: "Indice de convexité pour l'aperçu",
      layer: 'Calque DXF/SVG optionnel',
      dpi: "Résolution pour l'import SVG",
      center: "Centrer l'objet importé (selon le format)"
    }
  },
  children: {
    description: 'Rend les modules enfants passés à un module personnalisé.',
    params: {
      idx: 'Index ou plage d’indices optionnels de l’enfant'
    }
  },
  union: {
    description: 'Réunit tous les objets enfants en un seul solide.'
  },
  difference: {
    description: 'Soustrait tous les objets enfants suivants du premier objet enfant.'
  },
  intersection: {
    description: "Calcule l'intersection de tous les objets enfants."
  },
  module: {
    description: 'Définit un module géométrique OpenSCAD réutilisable.'
  },
  function: {
    description: 'Définit une fonction mathématique ou de liste.'
  },
  for: {
    description: 'Répète une géométrie ou des valeurs dans une boucle.'
  },
  intersection_for: {
    description: "Calcule l'intersection sur toutes les itérations de la boucle."
  },
  if: {
    description: 'Exécution conditionnelle de géométrie ou de branches.'
  },
  else: {
    description: 'Branche alternative après une condition if.'
  },
  let: {
    description: "Lie des variables locales temporaires dans une expression ou un module."
  },
  each: {
    description: 'Déplie des sous-listes à plat dans une compréhension de liste.'
  },
  include: {
    signature: 'include <fichier.scad>',
    description:
      'Inclut les modules, fonctions ET variables globales d’un fichier (avec exécution du code).'
  },
  use: {
    signature: 'use <fichier.scad>',
    description: "Importe uniquement les modules et fonctions d'une bibliothèque sans variables globales."
  },
  assert: {
    description: "Vérifie une condition et interrompt avec message si elle est fausse.",
    params: {
      condition: 'Condition booléenne à vérifier',
      message: "Message d'erreur en cas d'échec"
    },
    snippet: 'assert(${1:condition}, "${2:Valeur invalide}");'
  },
  echo: {
    description: 'Écrit des valeurs de débogage dans la console OpenSCAD.'
  },
  $fn: {
    description:
      'Nombre fixe de segments pour cercles, sphères et cylindres (> 0 remplace $fa/$fs).'
  },
  $fa: {
    description: 'Angle minimal en degrés par segment de cercle (défaut : 12).'
  },
  $fs: {
    description: 'Longueur minimale d’arête par segment de cercle en mm (défaut : 2).'
  },
  $preview: {
    description: "true en mode aperçu (F5), false lors du rendu complet / export (F6)."
  },
  $t: {
    description: "Progression de l'animation entre 0 et 1."
  },
  $webscad: {
    description:
      'Toujours true dans WebSCAD (undef dans OpenSCAD bureau). Test sans avertissement : !is_undef($webscad) && $webscad'
  },
  $webscad_version: {
    description:
      'Version de WebSCAD en vecteur [{major}, {minor}, {patch}] (analogue à version(), comparable avec >=).'
  },
  $webscad_version_num: {
    description:
      'Version de WebSCAD en entier {num} (Major*10000 + Minor*100 + Patch, analogue à version_num()).'
  },
  $children: {
    description: 'Nombre de modules enfants passés au module courant.'
  },
  $vpr: {
    description: 'Rotation actuelle de la caméra dans la vue.'
  },
  $vpt: {
    description: 'Point cible actuel (translation) de la caméra.'
  },
  $vpd: {
    description: 'Distance actuelle de la caméra.'
  },
  $vpf: {
    description: 'Champ de vision (Field of View) de la caméra en degrés.'
  },
  abs: { description: "Valeur absolue d'un nombre." },
  sign: { description: 'Signe de x (-1, 0 ou 1).' },
  sin: { description: 'Sinus (angle en degrés).' },
  cos: { description: 'Cosinus (angle en degrés).' },
  tan: { description: 'Tangente (angle en degrés).' },
  acos: { description: 'Arc cosinus (résultat en degrés).' },
  asin: { description: 'Arc sinus (résultat en degrés).' },
  atan: { description: 'Arc tangente (résultat en degrés).' },
  atan2: { description: 'Arc tangente complète de y/x en degrés (-180..180).' },
  floor: { description: "Arrondit à l'entier inférieur." },
  round: { description: "Arrondit à l'entier le plus proche." },
  ceil: { description: "Arrondit à l'entier supérieur." },
  ln: { description: 'Logarithme népérien (base e).' },
  log: { description: 'Logarithme décimal (base 10).' },
  pow: { description: 'Puissance base^exponent.' },
  sqrt: { description: 'Racine carrée de x.' },
  exp: { description: 'Fonction exponentielle e^x.' },
  rands: { description: 'Génère une liste de nombres aléatoires uniformes.' },
  min: { description: 'Plus petite valeur parmi les arguments ou la liste.' },
  max: { description: 'Plus grande valeur parmi les arguments ou la liste.' },
  norm: { description: "Norme euclidienne (longueur) d'un vecteur v." },
  cross: { description: 'Produit vectoriel de deux vecteurs 2D ou 3D.' },
  len: { description: "Longueur d'une liste ou d'une chaîne." },
  concat: { description: 'Concatène plusieurs listes ou valeurs en une seule liste.' },
  lookup: { description: 'Interpolation linéaire via une table clé-valeur.' },
  str: { description: 'Convertit des valeurs en une chaîne concaténée.' },
  chr: { description: 'Crée des caractères à partir de points de code Unicode.' },
  ord: { description: 'Renvoie le point de code Unicode du premier caractère.' },
  search: { description: 'Recherche les indices correspondants dans des chaînes ou listes.' },
  textmetrics: { description: 'Renvoie les dimensions et métriques de positionnement d’un texte.' },
  version: { description: 'Renvoie la version OpenSCAD en vecteur [année, mois, correctif].' },
  version_num: { description: 'Renvoie la version OpenSCAD en entier AAAAMMJJ.' },
  is_undef: { description: 'Vérifie si x est indéfini.' },
  is_bool: { description: 'Vérifie si x est un booléen.' },
  is_num: { description: 'Vérifie si x est un nombre.' },
  is_string: { description: 'Vérifie si x est une chaîne de caractères.' },
  is_list: { description: 'Vérifie si x est une liste/un vecteur.' },
  is_function: { description: 'Vérifie si x est une fonction littérale.' },
  PI: { description: 'Constante π.' },
  true: { description: 'Valeur booléenne « vrai ».' },
  false: { description: 'Valeur booléenne « faux ».' },
  undef: { description: 'Valeur spéciale pour les variables/paramètres non définis.' }
};
