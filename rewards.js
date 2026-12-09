// In-app rewards only: ranks, badges and unlockable themes, all worked out from
// completed missions. Nothing here is stored; it's recomputed from the mission list.

export const RANKS = [
  { name: 'Rookie', at: 0 },
  { name: 'Runner', at: 10 },
  { name: 'Fixer', at: 25 },
  { name: 'Ace', at: 60 },
  { name: 'Hero', at: 120 },
  { name: 'Legend', at: 200 },
  { name: 'Icon', at: 350 },
];

export const THEMES = [
  { id: 'dusk', name: 'Dusk', at: 0, sw: ['#16172e', '#ff5fa2'] },
  { id: 'sunset', name: 'Sunset', at: 25, sw: ['#2a1530', '#ff7a45'] },
  { id: 'mint', name: 'Mint', at: 60, sw: ['#10262a', '#3ee6b0'] },
  { id: 'royal', name: 'Royal', at: 120, sw: ['#1d1240', '#b18cff'] },
  { id: 'neon', name: 'Neon', at: 200, sw: ['#0c0c14', '#c6ff3d'] },
];

const count = (list, icon) => list.filter(m => m.icon === icon).length;
const hour = t => new Date(t).getHours();
const dayKey = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

export const BADGES = [
  { id: 'first', name: 'First steps', how: 'Complete your first mission', test: l => l.length >= 1 },
  { id: 'coffee', name: 'Caffeine courier', how: 'Complete 3 coffee missions', test: l => count(l, 'coffee') >= 3 },
  { id: 'laundry', name: 'Laundry day', how: 'Complete 3 clothes missions', test: l => count(l, 'shirt') >= 3 },
  { id: 'flowers', name: 'Romantic', how: 'Complete 3 flower missions', test: l => count(l, 'flower') >= 3 },
  { id: 'home', name: 'Flat-pack master', how: 'Complete 2 home missions', test: l => count(l, 'home') >= 2 },
  { id: 'speed', name: 'Speed run', how: 'Finish a mission within 30 minutes of getting it', test: l => l.some(m => m.doneAt - m.createdAt <= 30 * 60e3) },
  { id: 'night', name: 'Night owl', how: 'Finish a mission between 10pm and 5am', test: l => l.some(m => hour(m.doneAt) >= 22 || hour(m.doneAt) < 5) },
  { id: 'big', name: 'Big ticket', how: 'Finish a mission worth 10 or more hearts', test: l => l.some(m => (Number(m.hearts) || 0) >= 10) },
  { id: 'ten', name: 'Marathon', how: 'Complete 10 missions', test: l => l.length >= 10 },
  { id: 'streak', name: 'On a roll', how: 'Complete missions 3 days in a row', test: l => {
    const days = [...new Set(l.map(m => dayKey(m.doneAt)))].sort((a, b) => a - b);
    let run = 1;
    for (let i = 1; i < days.length; i++) { run = days[i] - days[i - 1] <= 25 * 36e5 ? run + 1 : 1; if (run >= 3) return true; }
    return false;
  } },
];

export function progress(missions, name) {
  const mine = missions.filter(m => m.status === 'done' && m.doneBy === name && m.doneAt);
  const hearts = mine.reduce((s, m) => s + (Number(m.hearts) || 0), 0);
  let rank = RANKS[0], next = null;
  for (const r of RANKS) { if (hearts >= r.at) rank = r; else { next = r; break; } }
  const badges = BADGES.map(b => ({ ...b, got: b.test(mine) }));
  const themes = THEMES.map(t => ({ ...t, open: hearts >= t.at }));
  return { hearts, rank, next, badges, themes, done: mine.length };
}

export function leaderboard(missions) {
  const by = {};
  for (const m of missions) if (m.status === 'done' && m.doneBy) by[m.doneBy] = (by[m.doneBy] || 0) + (Number(m.hearts) || 0);
  return Object.entries(by).sort((a, b) => b[1] - a[1]);
}

// Little synth jingles, so no sound files are needed. Browsers only allow sound
// after the person has tapped the page once, so unlock() runs on the first tap.
let ctx;
export function unlockAudio() {
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch {}
}
function tone(f, t0, dur, type = 'square', vol = .12) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + .01); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
  o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + dur + .05);
}
export function playNewMission() {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + .02;
  [523.25, 659.25, 783.99].forEach((f, i) => tone(f, t + i * .09, .16));
  tone(1046.5, t + .3, .45, 'triangle', .16);
}
export function playComplete() {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + .02;
  [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + i * .07, .2, 'triangle', .14));
  tone(1318.5, t + .4, .7, 'sine', .12);
}
