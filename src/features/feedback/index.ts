import type { Feature, GameContext } from '../../engine/index.ts';
import { sendMail } from './emailjs.ts';

const LINK_ICONS: Record<string, string> = { GitHub: '🐙', LinkedIn: '💼', 'Google Scholar': '🎓', Email: '✉️' };

/** Ask for a rating once, after this many different houses (or this long, whichever first). */
const ASK_AFTER_HOUSES = 3;
const ASK_AFTER_MS = 6 * 60_000;
/** No two sends closer than this (stops double clicks and spam bursts). */
const COOLDOWN_MS = 20_000;
const STAR_WORDS = ['', 'Meh', 'Okay', 'Nice', 'Great', 'Love it!'];

type Tab = 'rate' | 'message';

/**
 * Guestbook: rate the town (1-5 stars and a comment) or send a message, both by email
 * (EmailJS). A 💌 HUD button, any `[data-feedback]` button in panels, and a one-time
 * "Enjoying it?" popup after a few houses.
 */
export const feedbackFeature: Feature = {
  name: 'feedback',
  setup(ctx) {
    const open = (tab: Tab = 'rate') => ctx.hud.openPanel('feedback', guestbook(ctx, tab), { accent: '#ffd166' });
    ctx.hud
      .button({
        id: 'feedback',
        icon: '💌',
        title: 'Contact / rate the town',
        order: 90,
        onClick: () => open(),
      })
      .classList.add('hud-btn-mail');

    // Buttons inside other panels (About: "Message me").
    document.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-feedback]');
      if (!btn) return;
      e.preventDefault();
      open(btn.dataset.feedback === 'message' ? 'message' : 'rate');
    });

    // One gentle ask per visitor.
    if (ctx.save.get('feedback.asked', false)) return;
    const houses = new Set<string>();
    let timer = 0;
    const ask = () => {
      if (ctx.save.get('feedback.asked', false)) return;
      ctx.save.set('feedback.asked', true);
      window.removeEventListener('hashchange', onRoute);
      clearTimeout(timer);
      const close = ctx.hud.popup(
        `<div class="intro-ghost">⭐</div><div><b>Enjoying Folioville?</b><small>Rate it in two clicks, or send me a message.</small><button class="game-btn fb-ask" type="button">Rate it</button></div>`,
        { className: 'fb-popup', autoClose: 12000 },
      );
      document.querySelector('.fb-ask')?.addEventListener('click', () => {
        close();
        open('rate');
      });
    };
    const onRoute = () => {
      const h = location.hash.replace(/^#\/?/, '');
      if (h && h !== 'about') houses.add(h.split('/')[0]!);
      if (houses.size >= ASK_AFTER_HOUSES) setTimeout(ask, 2500); // after the door fade
    };
    window.addEventListener('hashchange', onRoute);
    timer = window.setTimeout(ask, ASK_AFTER_MS);
  },
};

let lastSent = 0;

function guestbook(ctx: GameContext, first: Tab): HTMLElement {
  const root = document.createElement('div');
  root.className = 'fb';
  root.innerHTML = `
    <h2>Guestbook</h2>
    <div class="fb-tabs" role="tablist">
      <button type="button" role="tab" data-tab="rate">⭐ Rate the town</button>
      <button type="button" role="tab" data-tab="message">💌 Message me</button>
    </div>
    <form class="fb-form" data-form="rate" novalidate>
      <p class="fb-lead">How do you like Folioville?</p>
      <div class="fb-stars" role="radiogroup" aria-label="Rating">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="false" aria-label="${n} star${n > 1 ? 's' : ''}" data-star="${n}">★</button>`).join('')}
      </div>
      <p class="fb-word" aria-live="polite">&nbsp;</p>
      <textarea name="comment" rows="3" maxlength="1000" placeholder="Anything to add? (optional)"></textarea>
      <input name="name" maxlength="80" placeholder="Your name (optional)" autocomplete="name" />
      <input class="fb-trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />
      <button class="game-btn" type="submit" disabled>Send rating</button>
      <p class="fb-status" aria-live="polite"></p>
    </form>
    <form class="fb-form" data-form="message" novalidate>
      <p class="fb-lead">Job, project or just hello? I read everything.</p>
      <input name="name" maxlength="80" placeholder="Your name" autocomplete="name" required />
      <input name="email" type="email" maxlength="120" placeholder="Your email (so I can reply)" autocomplete="email" required />
      <textarea name="message" rows="5" maxlength="4000" placeholder="Your message" required></textarea>
      <input class="fb-trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />
      <button class="game-btn" type="submit">Send message</button>
      <p class="fb-status" aria-live="polite"></p>
    </form>
    <p class="fb-links"><span>or find me on</span>${(ctx.state.get('contactLinks') ?? [])
      .map(
        (l) =>
          `<a href="${l.url}" target="_blank" rel="noopener noreferrer">${LINK_ICONS[l.label] ?? '🔗'} ${l.label.replace('Google ', '')}</a>`,
      )
      .join('')}</p>`;

  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  const forms = [...root.querySelectorAll<HTMLFormElement>('[data-form]')];
  const show = (tab: Tab) => {
    for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.tab === tab));
    for (const f of forms) f.hidden = f.dataset.form !== tab;
  };
  for (const t of tabs) t.addEventListener('click', () => show(t.dataset.tab as Tab));
  show(first);

  // Stars.
  const rate = forms[0]!;
  const stars = [...rate.querySelectorAll<HTMLButtonElement>('[data-star]')];
  const word = rate.querySelector<HTMLElement>('.fb-word')!;
  const rateBtn = rate.querySelector<HTMLButtonElement>('[type=submit]')!;
  let score = ctx.save.get('feedback.stars', 0);
  const paint = (n: number) => {
    stars.forEach((s, i) => s.classList.toggle('on', i < n));
    word.textContent = STAR_WORDS[n] || '\u00a0';
  };
  const pick = (n: number) => {
    score = n;
    stars.forEach((s, i) => s.setAttribute('aria-checked', String(i === n - 1)));
    rateBtn.disabled = false;
    paint(n);
  };
  for (const s of stars) {
    const n = Number(s.dataset.star);
    s.addEventListener('click', () => pick(n));
    s.addEventListener('pointerenter', () => paint(n));
    s.addEventListener('pointerleave', () => paint(score));
  }
  if (score) pick(score);

  rate.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!score) return;
    const f = new FormData(rate);
    const comment = String(f.get('comment') ?? '').trim();
    void submit(ctx, rate, f, {
      user_name: String(f.get('name') ?? '').trim() || 'A Folioville visitor',
      user_email: '',
      message: `${'★'.repeat(score)}${'☆'.repeat(5 - score)} ${score}/5 (Folioville rating)\n\n${comment || '(no comment)'}`,
    }).then((ok) => {
      if (ok) ctx.save.set('feedback.stars', score);
    });
  });

  const msg = forms[1]!;
  msg.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!msg.reportValidity()) return;
    const f = new FormData(msg);
    void submit(ctx, msg, f, {
      user_name: String(f.get('name') ?? '').trim(),
      user_email: String(f.get('email') ?? '').trim(),
      message: `${String(f.get('message') ?? '').trim()}\n\n(sent from Folioville)`,
    });
  });

  return root;
}

/** Send, with status line, honeypot and cooldown. Resolves true when sent. */
async function submit(
  ctx: GameContext,
  form: HTMLFormElement,
  data: FormData,
  mail: Parameters<typeof sendMail>[0],
): Promise<boolean> {
  const status = form.querySelector<HTMLElement>('.fb-status')!;
  const btn = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const done = () => {
    status.className = 'fb-status ok';
    status.textContent = 'Sent. Thank you! 💛';
    form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not(.fb-trap)').forEach((i) => {
      if (i.type !== 'email' && i.name !== 'name') i.value = '';
    });
    ctx.hud.toast('💌 Thanks! Your note is on its way.');
  };
  if (String(data.get('website') ?? '')) {
    done(); // a bot filled the hidden field: pretend it worked
    return false;
  }
  if (Date.now() - lastSent < COOLDOWN_MS) {
    status.className = 'fb-status';
    status.textContent = 'Just sent one: give it a few seconds.';
    return false;
  }
  btn.disabled = true;
  status.className = 'fb-status';
  status.textContent = 'Sending…';
  try {
    await sendMail(mail);
    lastSent = Date.now();
    done();
    return true;
  } catch (err) {
    console.warn('Guestbook: send failed:', err);
    status.className = 'fb-status err';
    status.textContent = `Could not send right now (${String((err as Error).message ?? err).slice(0, 120)}). Try again, or use the email link in About.`;
    return false;
  } finally {
    btn.disabled = false;
  }
}
