// What's new in the app: the hand-written list in src/whatsNew.ts, newest
// first, the entries since this browser last opened it marked New.

import { getNewsSeen, setNewsSeen } from '../../settings';
import { NEWS, unseenNews } from '../../whatsNew';
import { card, chip } from '../components';
import { h } from '../dom';
import { dateText } from '../format';

/** The day last seen, as it was when this page load first opened What's new. */
let seenAtOpen: string | null | undefined;

/** Whether the menu shows its New dot: an entry this browser has not shown. */
export const newsUnseen = (): boolean => unseenNews(getNewsSeen()) > 0;

export function newsView(): HTMLElement {
  if (seenAtOpen === undefined) {
    seenAtOpen = getNewsSeen();
    if (NEWS[0]) setNewsSeen(NEWS[0].day);
  }
  const seen = seenAtOpen;
  const days = [...new Set(NEWS.map((n) => n.day))];
  return h(
    'div',
    { class: 'stack' },
    h('h1', null, 'What’s new'),
    ...days.map((day) =>
      card(
        { title: dateText(day), actions: seen !== null && day > seen ? chip('New', 'ok') : null },
        h('ul', { class: 'news-list' }, NEWS.filter((n) => n.day === day).map((n) => h('li', null, n.text))),
      ),
    ),
  );
}
