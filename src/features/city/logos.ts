import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { ExtrudePolygon } from '@babylonjs/core/Meshes/Builders/polygonBuilder';
import { Mesh as BMesh } from '@babylonjs/core/Meshes/mesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import earcut from 'earcut';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import {
  siApachekafka,
  siBabylondotjs,
  siGithub,
  siRos,
  siClaude,
  siDocker,
  siGo,
  siGooglescholar,
  siMongodb,
  siMysql,
  siNestjs,
  siNextdotjs,
  siNodedotjs,
  siOpenjdk,
  siPostgresql,
  siPython,
  siR,
  siReact,
  siRedis,
  siRust,
  siSpringboot,
  siTypescript,
  type SimpleIcon,
} from 'simple-icons';

/** Tech name (lowercase, as written in profile.ts) → logo. Unknown names get a text tile. */
const ICONS: Record<string, SimpleIcon> = {
  java: siOpenjdk,
  rust: siRust,
  python: siPython,
  'node.js': siNodedotjs,
  node: siNodedotjs,
  kafka: siApachekafka,
  postgresql: siPostgresql,
  postgres: siPostgresql,
  claude: siClaude,
  'claude code': siClaude,
  go: siGo,
  'google scholar': siGooglescholar,
  nestjs: siNestjs,
  react: siReact,
  'next.js': siNextdotjs,
  nextjs: siNextdotjs,
  typescript: siTypescript,
  docker: siDocker,
  redis: siRedis,
  mongodb: siMongodb,
  mysql: siMysql,
  r: siR,
  ros: siRos,
  'spring boot': siSpringboot,
  'babylon.js': siBabylondotjs,
  github: siGithub,
};
/** Brand colors for techs without a logo in the library. */
const TEXT_COLORS: Record<string, string> = { aws: '#ff9900', ielts: '#c8102e' };

const SIZE = 256;
const cache = new Map<string, StandardMaterial>();

/** Small inline SVG of the tech's logo for HTML (null when there is no logo). Built with DOM APIs, no innerHTML. */
export function logoSvg(name: string, size = 14): SVGSVGElement | null {
  const icon = ICONS[name.toLowerCase()];
  if (!icon) return null;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', icon.path);
  path.setAttribute('fill', `#${icon.hex}`);
  svg.appendChild(path);
  return svg;
}

/** Material with the tech's logo and name on a white disc (cached per name). */
function logoMaterial(scene: Scene, name: string): StandardMaterial {
  const key = name.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;

  const tex = new DynamicTexture(`logo-${key}`, { width: SIZE, height: SIZE }, scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D;
  // Disc UVs are flipped vertically compared to planes: draw upside down so it reads right.
  g.translate(0, SIZE);
  g.scale(1, -1);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, SIZE, SIZE);
  // Laid out to fit inside the circle.
  const icon = ICONS[key];
  // Text badges: first word small in the brand color as a label, the rest big underneath
  // ("AWS" / "SA Pro"), so badges from the same issuer are easy to tell apart.
  const [head = name, ...rest] = name.split(' ');
  const color = icon ? `#${icon.hex}` : (TEXT_COLORS[head.toLowerCase()] ?? '#2b2d42');
  if (icon) {
    // simple-icons paths use a 24×24 viewBox.
    const s = 120 / 24;
    g.save();
    g.translate((SIZE - 120) / 2, 42);
    g.scale(s, s);
    g.fillStyle = color;
    g.fill(new Path2D(icon.path));
    g.restore();
  } else {
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (rest.length) {
      g.font = '900 44px system-ui, sans-serif';
      g.fillText(head, SIZE / 2, 78, SIZE - 90);
      g.fillStyle = '#2b2d42';
      g.font = '900 64px system-ui, sans-serif';
      g.fillText(rest.join(' '), SIZE / 2, 146, SIZE - 50);
    } else {
      g.font = '900 84px system-ui, sans-serif';
      g.fillText(head, SIZE / 2, 128, SIZE - 60);
    }
  }
  if (icon) {
    g.fillStyle = '#2b2d42';
    g.font = '700 28px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText(name, SIZE / 2, 205, 190);
  }
  tex.update();

  const m = new StandardMaterial(`logo-${key}`, scene);
  m.diffuseTexture = tex;
  m.emissiveColor = new Color3(0.55, 0.55, 0.55); // glows a little, readable in dim rooms
  m.specularColor = Color3.Black();
  cache.set(key, m);
  return m;
}

/**
 * A glowing plate (disc) with the tech's logo on both sides and a glowing rim.
 * Returns the node to move and spin, and the meshes that should glow (the rim:
 * a glowing face would wash the logo out).
 */
export function logoDisc(
  scene: Scene,
  name: string,
  diameter: number,
  rim: StandardMaterial,
  parent: TransformNode,
): { node: TransformNode; glowing: Mesh[] } {
  const glowing: Mesh[] = [];
  const node = new TransformNode(`logo-${name}`, scene);
  node.parent = parent;
  const mat = logoMaterial(scene, name);
  for (const side of [0, Math.PI]) {
    const face = CreateDisc(`logo-face-${name}`, { radius: diameter / 2, tessellation: 40 }, scene);
    face.material = mat;
    face.parent = node;
    face.rotation.y = side; // front and back both read correctly
    face.position.z = side ? 0.012 : -0.012;
    face.isPickable = false;
  }
  const ring = CreateTorus(`logo-rim-${name}`, { diameter, thickness: 0.05, tessellation: 40 }, scene);
  ring.material = rim;
  ring.rotation.x = Math.PI / 2;
  ring.parent = node;
  ring.isPickable = false;
  glowing.push(ring);
  return { node, glowing };
}

/**
 * The tech's logo as a solid 3D badge (its outline extruded), e.g. the GitHub mark.
 * Uses the logo's first outline only, which is the whole mark for single-shape logos.
 */
export function extrudedLogo(
  scene: Scene,
  name: string,
  size: number,
  depth: number,
  color: string,
  parent: TransformNode,
  /** Fill the cut-out parts (e.g. the GitHub cat) with this color, as a slightly thinner disc inside. */
  fill?: string,
): TransformNode {
  const icon = ICONS[name.toLowerCase()];
  if (!icon) throw new Error(`No logo for ${name}`);
  // Sample the SVG outline into points with the browser's own path geometry.
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('d', icon.path.split(/(?=[Mm])/)[0]!);
  const len = svg.getTotalLength();
  const steps = 220;
  const shape: Vector3[] = [];
  for (let i = 0; i < steps; i++) {
    const p = svg.getPointAtLength((i / steps) * len);
    // 24×24 viewBox, y down → centered, z up (the badge is stood upright below).
    shape.push(new Vector3(((p.x - 12) / 24) * size, 0, (-(p.y - 12) / 24) * size));
  }
  const node = new TransformNode(`logo3d-${name}`, scene);
  node.parent = parent;
  const mesh = ExtrudePolygon(
    `logo3d-${name}-mesh`,
    { shape, depth, sideOrientation: BMesh.DOUBLESIDE },
    scene,
    earcut,
  );
  mesh.rotation.x = -Math.PI / 2; // stand it up, facing -z
  mesh.position.z = -depth / 2;
  mesh.parent = node;
  mesh.isPickable = false;
  const m = new StandardMaterial(`logo3d-${name}`, scene);
  m.diffuseColor = Color3.FromHexString(color);
  m.emissiveColor = Color3.FromHexString(color).scale(0.4);
  m.specularColor = new Color3(0.3, 0.3, 0.3);
  mesh.material = m;
  if (fill) {
    const disc = CreateCylinder(
      `logo3d-${name}-fill`,
      { diameter: size * 0.97, height: depth * 0.8, tessellation: 48 },
      scene,
    );
    disc.rotation.x = Math.PI / 2; // face -z like the badge
    disc.parent = node;
    disc.isPickable = false;
    const f = new StandardMaterial(`logo3d-${name}-fill`, scene);
    f.diffuseColor = Color3.FromHexString(fill);
    f.emissiveColor = Color3.FromHexString(fill).scale(0.4);
    f.specularColor = Color3.Black();
    disc.material = f;
  }
  return node;
}
