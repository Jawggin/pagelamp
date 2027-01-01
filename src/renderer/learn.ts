// The Learn side: lessons, example scenes, and a practice page that is never connected to saving.
import type { Settings } from '../shared/api';
import { Block, Script, opensLeft, textOf } from '../shared/script';
import { EXAMPLES, Example, GUIDE, LESSONS, Lesson, SECTIONS, lesson, noteLines, practiceStart, sample } from '../shared/lessons';
import { newDoc, save } from '../shared/ydoc';
import { api, attempt, h } from './ui';
import { Writer, write } from './write';

/** Script text in its real layout, just smaller. */
export function page(blocks: Block[], from = 0) {
  return h('div', { class: 'sample-text' }, blocks.map((b, i) => h('p', { 'data-el': b.el, 'data-line': from + i, class: [!i && !from && 'page-top', opensLeft(b.el, textOf(b)) && 'opens-left'].filter(Boolean).join(' ') }, b.runs.map(r => {
    let n: Node = document.createTextNode(r.t);
    if (r.b) n = h('strong', {}, n); if (r.i) n = h('em', {}, n); if (r.u) n = h('u', {}, n);
    return n;
  }))));
}
export function learnView(root: HTMLElement, settings: Settings, openCopy: (s: Script) => void) {
  let at = '', practice: Writer | null = null, tidy: () => void = () => {};
  const learned = new Set(settings.learned);
  const list = h('nav', { class: 'lessons', 'aria-label': 'Lessons' }), main = h('div', { class: 'lesson', role: 'main' });
  root.replaceChildren(h('div', { class: 'learn' }, list, main));

  const mark = (id: string, on: boolean) => { if (learned.has(id) === on) return; on ? learned.add(id) : learned.delete(id); attempt(() => api.setSettings({ learned: [...learned] })); drawList(); };
  function drawList() {
    const link = (id: string, label: string, extra?: string) => h('li', {}, h('button', { type: 'button', class: id === at ? 'on' : '', 'aria-current': id === at ? 'true' : undefined, onclick: () => open(id) },
      h('span', { class: 'tick', 'aria-hidden': 'true' }, learned.has(id) ? '✓' : ''), h('span', {}, label), learned.has(id) && h('span', { class: 'hidden-text' }, ' (done)'), extra && h('span', { class: 'soft kind' }, extra)));
    list.replaceChildren(h('p', { class: 'soft progress' }, `${LESSONS.filter(l => learned.has(l.id)).length} of ${LESSONS.length} lessons done. Take them in any order.`),
      h('ul', {}, link('guide', 'When to use what')),
      ...SECTIONS.flatMap(s => [h('h2', {}, s), h('ul', {}, LESSONS.filter(l => l.section === s).map(l => link(l.id, l.title)))]),
      h('h2', {}, 'Example scenes'), h('ul', {}, EXAMPLES.map(e => link(e.id, e.title, e.kind))));
  }
  const nextOf = (l: Lesson) => LESSONS[(LESSONS.indexOf(l) + 1) % LESSONS.length];
  function leavePractice() { tidy(); tidy = () => {}; practice?.close(); practice = null; root.firstElementChild!.classList.remove('practicing'); }

  function drawGuide() {
    main.replaceChildren(h('article', {}, h('p', { class: 'soft' }, 'Quick guide'), h('h1', {}, 'When to use what'), h('p', {}, 'Find what is happening in your story on the left. These are the usual choices, not laws. Click one to see an example.'),
      GUIDE.map(g => h('section', { class: 'guide' }, h('h2', {}, g.title), g.tips.map(t => h('button', { type: 'button', onclick: () => open(t.lesson) }, h('span', {}, t.when), h('span', {}, t.use)))))));
  }
  function open(id: string) {
    const l = lesson(id), e = EXAMPLES.find(x => x.id === id); if (!l && !e && id !== 'guide') return;
    leavePractice(); at = id; drawList(); l ? drawLesson(l) : e ? drawExample(e) : drawGuide();
    main.scrollTop = 0; list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function drawLesson(l: Lesson) {
    const done = h('button', { type: 'button', onclick: () => { mark(l.id, !learned.has(l.id)); label(); } }), label = () => { done.textContent = learned.has(l.id) ? 'Mark as not done' : 'Mark as done'; }; label();
    main.replaceChildren(h('article', {}, h('p', { class: 'soft' }, `${l.section} · about a minute`), h('h1', {}, l.title), l.text.map(t => h('p', {}, t)),
      h('div', { class: 'pair' }, h('figure', {}, h('figcaption', { class: 'cap-bad' }, 'Not quite'), page(sample(l.bad))), h('figure', {}, h('figcaption', { class: 'cap-good' }, 'Fixed'), page(sample(l.good)))),
      h('p', { class: 'why' }, l.why),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => tryIt(l) }, 'Try it'), done, h('span', { class: 'fill' }), h('button', { type: 'button', class: 'quiet', onclick: () => open(nextOf(l).id) }, `Next: ${nextOf(l).title}`))));
  }
  function drawExample(e: Example) {
    const text = page(sample(e.script)), notes = noteLines(e), side = h('ol', { class: 'margin' }, notes.map((n, i) => h('li', { 'data-n': i + 1 }, n.text)));
    notes.forEach((n, i) => text.children[n.line].prepend(h('span', { class: 'num', 'aria-hidden': 'true' }, String(i + 1))));
    main.replaceChildren(h('article', {}, h('p', { class: 'soft' }, `Example scene · ${e.kind}`), h('h1', {}, e.title),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => openCopy({ blocks: sample(e.script), titlePage: { title: `${e.title} (my copy)` } }) }, 'Open a copy'), h('span', { class: 'soft' }, 'Yours to change. This one stays as it is.')),
      h('div', { class: 'annotated' }, h('figure', {}, text), side)));
    // Line each note up with its line of script, without letting two overlap.
    const place = () => {
      const wide = getComputedStyle(side).position === 'relative', top = side.getBoundingClientRect().top; let free = 0;
      [...side.children].forEach((li, i) => { const el = li as HTMLElement; if (!wide) { el.style.top = ''; return; } const y = Math.max(free, text.children[notes[i].line].getBoundingClientRect().top - top); el.style.top = `${y}px`; free = y + el.offsetHeight + 10; });
      side.style.minHeight = wide ? `${free}px` : '';
    };
    const watch = new ResizeObserver(place); watch.observe(main); document.fonts.ready.then(place); place(); tidy = () => watch.disconnect();
  }
  function tryIt(l: Lesson) {
    leavePractice(); root.firstElementChild!.classList.add('practicing');
    const checks = h('ul', { class: 'checks' }), verdict = h('p', { class: 'verdict', role: 'status' }), stage = h('div', { class: 'practice-stage' });
    const look = (b: Block[]) => {
      const ok = l.checks.map(c => c.ok(b)), all = ok.every(Boolean);
      checks.replaceChildren(...l.checks.map((c, i) => h('li', { class: ok[i] ? 'ok' : '' }, h('span', { 'aria-hidden': 'true' }, ok[i] ? '✓' : '○'), c.label, h('span', { class: 'hidden-text' }, ok[i] ? ' (yes)' : ' (not yet)'))));
      verdict.textContent = all ? 'The format looks right. Nice work.' : '';
      if (all) mark(l.id, true);
    };
    main.replaceChildren(h('div', { class: 'practice-page' }, h('aside', {}, h('p', { class: 'soft' }, 'Practice page'), h('h1', {}, l.title), h('p', {}, l.task), h('h2', {}, 'Format check'), checks, verdict,
      h('div', { class: 'stack' }, h('button', { type: 'button', class: 'primary', onclick: () => open(l.id) }, 'Back to the lesson'), h('button', { type: 'button', onclick: () => tryIt(l) }, 'Start over'), h('button', { type: 'button', class: 'quiet', onclick: () => open(nextOf(l).id) }, `Next: ${nextOf(l).title}`)),
      h('p', { class: 'soft' }, 'This page is only for trying things. It is not saved and does not touch your scripts. The check looks at format only. What you write is up to you.')), stage));
    const blocks = practiceStart(l), state = save(newDoc({ blocks, titlePage: { title: l.title } }));
    practice = write(stage, { info: { id: '', title: l.title, created: 0, updated: 0, pages: 1 }, state }, settings, () => open(l.id), undefined, look);
    look(blocks);
  }
  const first = LESSONS.find(l => !learned.has(l.id)) ?? LESSONS[0];
  open(first.id);
  return { open, menu: (c: string) => { if (['undo', 'redo', 'find'].includes(c)) practice?.menu(c); }, focus: () => practice?.focus() };
}
