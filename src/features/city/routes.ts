/**
 * Hash routes for places in the city, so each one has its own shareable link:
 *   #/                         the street
 *   #/about                    the welcome sign's About panel
 *   #/<house>                  inside a house, e.g. #/projects, #/education, #/starack
 * Pure string helpers; the city feature does the moving.
 */

export const ABOUT_ROUTE = 'about';

/** Route slug of a house lot id: 'house-projects' → 'projects'. */
export function houseSlug(lotId: string): string {
  return lotId.replace(/^house-/, '');
}

/** Slug in a location hash: '#/projects' → 'projects', '' or '#/' → ''. */
export function parseRoute(hash: string): string {
  return decodeURIComponent(hash.replace(/^#\/?/, '')).replace(/\/+$/, '').toLowerCase();
}

/** Hash for a slug ('' = the street). */
export function routeHash(slug: string): string {
  return slug ? `#/${slug}` : '';
}
