// What's new in the app, newest first: one line per change someone would
// notice, in plain words, written by hand when it ships. Chores, fixes no one
// saw and medrec's own changes stay out; Updates tells what changed in the
// records.

export interface NewsEntry {
  /** The day it shipped. */
  day: string;
  text: string;
}

export const NEWS: readonly NewsEntry[] = [
  { day: '2026-12-15', text: 'A bill on a payment plan shows what is paid, what is left and the next payment, and no longer counts as unpaid, with medrec 0.12.0 and later. A missed payment is worth a call.' },
  { day: '2026-12-15', text: 'A card charge no longer shows the card’s last four digits.' },
  { day: '2026-12-12', text: 'A source says what its latest loads left out when the site did not answer, with medrec 0.9.25 and later.' },
  { day: '2026-12-02', text: 'Trends shows a person’s sleep, heart rate, blood oxygen, weight and steps from their watch, with medrec 0.9.23 and later.' },
  { day: '2026-12-02', text: 'Someone medrec says sees everything has every item on every screen, private ones marked, with medrec 0.9.21 and later.' },
  { day: '2026-12-02', text: 'A visit paid by card shows the charge, with medrec 0.9.20 and later. A charge that fits more than one visit is worth a call.' },
  { day: '2026-11-30', text: 'Everyone’s Costs and Money count private care in their totals, and list visits and claims one person at a time.' },
  { day: '2026-11-29', text: 'Updates says what changed in the records, day by day, with medrec 0.9.19 and later.' },
  { day: '2026-11-29', text: 'Each medicine has a page: its prescriptions, fills, refills and when it runs out.' },
  { day: '2026-11-29', text: 'A bill from a patient portal counts each payment once, toward the bill it paid.' },
  { day: '2026-11-29', text: 'A bill’s page lists each payment once, with the total when there are several.' },
  { day: '2026-11-29', text: 'Messages from a patient portal show on their visit and on a page of their own.' },
  { day: '2026-11-28', text: 'Vaccines that only an insurance claim tells of are listed, named as the CDC names them.' },
  { day: '2026-11-28', text: 'When the records folder can’t be read, the app says why once, with Read again.' },
  { day: '2026-11-25', text: 'A test result shows its parts and normal ranges.' },
  { day: '2026-11-25', text: 'Items marked private show only on their person’s own pages.' },
  { day: '2026-11-25', text: 'Anything entered in error is left out of every list, visit, bill and total.' },
  { day: '2026-11-25', text: 'Papers open in the app.' },
  { day: '2026-11-25', text: 'Each doctor, practice and pharmacy has a page of its own.' },
  { day: '2026-11-25', text: 'Home starts with what to do now, the bills, and what is coming up.' },
];

/** How many entries are newer than the day last seen: all of them the first time. */
export function unseenNews(seen: string | null, news: readonly NewsEntry[] = NEWS): number {
  return seen === null ? news.length : news.filter((n) => n.day > seen).length;
}
