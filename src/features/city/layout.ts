import type { Vec3 } from '../../engine/index.ts';
import type { Experience, Profile } from '../../content/profile.ts';

/** Street geometry, meters. The street runs along +z from the spawn plaza. */
export const STREET = {
  roadHalfWidth: 3,
  sidewalkHalfWidth: 5,
  /** House center distance from the road center. */
  houseOffsetX: 11,
  firstHouseZ: 12,
  houseSpacingZ: 10,
  house: { width: 8, depth: 7, wallHeight: 4.2 },
  /** Extra ground around the street. */
  margin: 14,
} as const;

/** The Gadget Stall on the right of the plaza, facing the plaza (opposite the welcome sign). */
export const STORE = { x: 6.4, z: -2, yaw: -Math.PI / 2 };
/** You start at the stall's counter. */
export const SPAWN: Vec3 = { x: 3.6, y: 1, z: -2.8 };

export const PALETTE = ['#e9c46a', '#8ecae6', '#f4a261', '#b5e48c', '#cdb4db', '#ffafcc'];

export type HouseKind = { kind: 'experience'; experience: Experience } | { kind: 'projects' } | { kind: 'education' };

export interface HouseLot {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  /** House center on the ground. */
  x: number;
  z: number;
  /** Facing (the door side), Babylon yaw. Houses face the road. */
  yaw: number;
  /** -1 = left of the road, +1 = right. */
  side: -1 | 1;
  content: HouseKind;
}

export interface CityLayout {
  houses: HouseLot[];
  /** z where the street ends. */
  endZ: number;
  welcomeSign: { x: number; z: number; yaw: number };
}

/** Profile → where everything goes. Pure: no Babylon, no physics. */
export function layoutCity(profile: Profile): CityLayout {
  const entries: Omit<HouseLot, 'x' | 'z' | 'yaw' | 'side'>[] = [
    ...profile.experience.map((e, i) => ({
      id: `house-${e.id}`,
      title: e.company,
      subtitle: `${e.role} · ${e.period}`,
      color: e.color ?? PALETTE[i % PALETTE.length]!,
      content: { kind: 'experience' as const, experience: e },
    })),
    ...(profile.projects.length
      ? [
          {
            id: 'house-projects',
            title: 'Projects',
            subtitle: `${profile.projects.length} project${profile.projects.length === 1 ? '' : 's'} · more on GitHub`,
            color: '#bde0fe',
            content: { kind: 'projects' as const },
          },
        ]
      : []),
    {
      id: 'house-education',
      title: 'Education & Beyond',
      subtitle: `${profile.education.length} school${profile.education.length === 1 ? '' : 's'} · ${profile.certificates.length} certificate${profile.certificates.length === 1 ? '' : 's'}`,
      color: '#d8e2dc',
      content: { kind: 'education' as const },
    },
  ];

  const houses = entries.map((e, i): HouseLot => {
    const side = i % 2 === 0 ? 1 : -1;
    return {
      ...e,
      side,
      x: side * STREET.houseOffsetX,
      z: STREET.firstHouseZ + i * STREET.houseSpacingZ,
      yaw: (-side * Math.PI) / 2, // face the road
    };
  });

  const lastZ = houses.at(-1)?.z ?? STREET.firstHouseZ;
  return {
    houses,
    endZ: lastZ + STREET.houseSpacingZ,
    welcomeSign: { x: -7, z: 1, yaw: Math.PI }, // faces the spawn
  };
}

/** Local (house space) → world. Local +z = the door side. */
export function toWorld(lot: { x: number; z: number; yaw: number }, lx: number, lz: number): { x: number; z: number } {
  const s = Math.sin(lot.yaw);
  const c = Math.cos(lot.yaw);
  return { x: lot.x + lx * c + lz * s, z: lot.z - lx * s + lz * c };
}
