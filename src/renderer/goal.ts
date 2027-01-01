// Setting a daily goal. Off unless someone turns it on.
import type { Settings } from '../shared/api';
import { GOALS, sayPages } from '../shared/goal';
import { api, ask, attempt, h } from './ui';
export async function goalDialog(): Promise<Settings | undefined> {
  const now = (await api.getSettings()).goal, pick = h('select', { 'aria-label': 'Daily goal' }, GOALS.map(g => h('option', { value: g, selected: g === now }, g ? sayPages(g).replace(/^h/, 'H') : 'No goal')));
  if (!(await ask('Daily goal', [h('p', {}, 'How much would you like to write each day? It counts what you write today, in any script, and starts fresh tomorrow.'), pick], 'Save'))) return undefined;
  return attempt(() => api.setSettings({ goal: +pick.value }));
}
