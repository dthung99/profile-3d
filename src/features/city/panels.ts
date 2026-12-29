import type { Experience, Link, Profile, Project } from '../../content/profile.ts';
import { logoSvg } from './logos.ts';

/** Small DOM helper: text is always set via textContent (content is never parsed as HTML). */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string } = {},
  ...children: (Node | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  for (const c of children) if (c) node.appendChild(c);
  return node;
}

function links(list: Link[] | undefined): HTMLElement | null {
  if (!list?.length) return null;
  return el(
    'p',
    { className: 'links' },
    ...list.map((l) => {
      const a = el('a', { text: l.label });
      a.href = l.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    }),
  );
}

function chips(items: string[]): HTMLElement | null {
  if (!items.length) return null;
  return el('ul', { className: 'chips' }, ...items.map((t) => el('li', {}, logoSvg(t), document.createTextNode(t))));
}

export function aboutPanel(p: Profile): HTMLElement {
  return el(
    'article',
    {},
    el('h2', { text: p.name }),
    el('p', { className: 'meta', text: p.title }),
    el('p', { text: p.about }),
    links(p.links),
    messageMe(),
  );
}

/** Opens the guestbook's message form (the feedback feature listens for [data-feedback]). */
function messageMe(): HTMLElement {
  const b = el('button', { className: 'game-btn', text: '💌 Message me' });
  b.type = 'button';
  b.dataset.feedback = 'message';
  return el('p', {}, b);
}

export function projectPanel(p: Project): HTMLElement {
  return el(
    'article',
    {},
    el('h2', { text: p.name }),
    el('p', { text: p.summary }),
    p.details?.length ? el('ul', {}, ...p.details.map((d) => el('li', { text: d }))) : null,
    chips(p.tech),
    links(p.links),
  );
}

export function experiencePanel(e: Experience): HTMLElement {
  return el(
    'article',
    {},
    el('h2', { text: e.company }),
    el('p', { className: 'meta', text: [e.role, e.period, e.location].filter(Boolean).join(' · ') }),
    el('p', { text: e.summary }),
    e.highlights.length ? el('ul', {}, ...e.highlights.map((h) => el('li', { text: h }))) : null,
    chips(e.tech),
    links(e.links),
  );
}

export function awardsPanel(p: Profile): HTMLElement {
  return el(
    'article',
    {},
    el('h2', { text: 'Math Awards' }),
    el('ul', {}, ...p.awards.map((a) => el('li', { text: a.title }))),
  );
}

export function communityPanel(p: Profile): HTMLElement {
  return el(
    'article',
    {},
    el('h2', { text: 'Extracurricular Activities' }),
    el(
      'ul',
      {},
      ...p.community.map((c) =>
        el('li', {}, el('strong', { text: c.title }), el('span', { className: 'meta', text: ` — ${c.role}` })),
      ),
    ),
  );
}

export function educationPanel(p: Profile): HTMLElement {
  return el(
    'article',
    {},
    el('h2', { text: 'Education & Beyond' }),
    el('h3', { text: 'Education' }),
    el(
      'ul',
      {},
      ...p.education.map((e) =>
        el(
          'li',
          {},
          el('strong', { text: e.degree }),
          el('span', { className: 'meta', text: ` — ${e.school}, ${e.period}` }),
          e.notes ? el('p', { className: 'muted', text: e.notes }) : null,
        ),
      ),
    ),
    ...(p.research.length
      ? [
          el('h3', { text: 'Research' }),
          el(
            'ul',
            {},
            ...p.research.map((r) =>
              el(
                'li',
                {},
                el('strong', { text: r.role }),
                el('span', { className: 'meta', text: ` — ${r.company}, ${r.period}` }),
                el('p', { className: 'muted', text: [r.summary, ...r.highlights].join(' ') }),
              ),
            ),
          ),
        ]
      : []),
    el('h3', { text: 'Certificates' }),
    el(
      'ul',
      {},
      ...p.certificates.map((c) => {
        const name: HTMLElement = c.url ? el('a', { text: c.name }) : el('strong', { text: c.name });
        if (name instanceof HTMLAnchorElement && c.url) {
          name.href = c.url;
          name.target = '_blank';
          name.rel = 'noopener noreferrer';
        }
        return el(
          'li',
          {},
          name,
          el('span', { className: 'meta', text: ` — ${[c.issuer, c.year].filter(Boolean).join(', ')}` }),
        );
      }),
    ),
  );
}
