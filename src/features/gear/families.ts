/** Badge families: destroying a tech logo gives a badge of its family. Items cost coins + badges. */
export type Family = 'lang' | 'backend' | 'cloud' | 'frontend' | 'ai';

export const FAMILIES: Record<Family, { name: string; color: string; techs: string[] }> = {
  lang: {
    name: 'Languages',
    color: '#4d96ff',
    techs: ['Java', 'Rust', 'Python', 'Go', 'TypeScript', 'R', 'IELTS 8.0'],
  },
  backend: {
    name: 'Backend & Data',
    color: '#43aa8b',
    techs: ['Node.js', 'NestJS', 'Spring Boot', 'Kafka', 'PostgreSQL', 'MongoDB', 'Redis'],
  },
  cloud: { name: 'Cloud & DevOps', color: '#f8961e', techs: ['AWS', 'AWS SA Pro', 'AWS Security', 'Docker', 'GitHub'] },
  frontend: { name: 'Frontend & 3D', color: '#9b5de5', techs: ['React', 'Next.js', 'Babylon.js'] },
  ai: { name: 'AI & Research', color: '#ef476f', techs: ['Claude', 'ROS', 'Google Scholar'] },
};

export const FAMILY_ORDER: Family[] = ['lang', 'backend', 'cloud', 'frontend', 'ai'];

/** Which family a tech logo belongs to (unknown techs count as Backend & Data). */
export function familyOf(tech: string): Family {
  const t = tech.toLowerCase();
  for (const f of FAMILY_ORDER) if (FAMILIES[f].techs.some((n) => n.toLowerCase() === t)) return f;
  return 'backend';
}

/** The symbol on each family's gem. */
const GLYPH: Record<Family, string> = { lang: '{}', backend: '≡', cloud: '☁︎', frontend: '◆', ai: '✦' };

/** A badge gem for a family (HTML), with the count beside it when given (dimmed at 0). */
export function chip(f: Family, count?: number): string {
  const c = FAMILIES[f];
  const n = count === undefined ? '' : `<b>${count}</b>`;
  const zero = count === 0 ? ' zero' : '';
  return `<span class="badge-chip ${f}${zero}" style="--c:${c.color}" title="${c.name} badge"><i>${GLYPH[f]}</i>${n}</span>`;
}
