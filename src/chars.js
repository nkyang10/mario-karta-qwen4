// Character roster with Mario-Kart-style stats (speed/accel/weight/handling multipliers).
export const CHARACTERS = [
  { id: 'mario',  name: 'Mario',  face: '😎', color: 0xe53935, kart: 0xd32f2f,
    stats: { speed: 0.95, accel: 1.00, weight: 1.00, handling: 1.00 } },
  { id: 'luigi',  name: 'Luigi',  face: '😏', color: 0x43a047, kart: 0x2e7d32,
    stats: { speed: 0.97, accel: 1.00, weight: 0.95, handling: 1.05 } },
  { id: 'peach',  name: 'Peach',  face: '👑', color: 0xf48fb1, kart: 0xf06292,
    stats: { speed: 0.93, accel: 1.08, weight: 0.85, handling: 1.10 } },
  { id: 'bowser', name: 'Bowser', face: '👹', color: 0xfb8c00, kart: 0xef6c00,
    stats: { speed: 1.12, accel: 0.82, weight: 1.35, handling: 0.80 } },
  { id: 'toad',   name: 'Toad',   face: '🍄', color: 0xef5350, kart: 0xffb300,
    stats: { speed: 0.88, accel: 1.18, weight: 0.80, handling: 1.12 } },
  { id: 'yoshi',  name: 'Yoshi',  face: '🦖', color: 0x66bb6a, kart: 0x43a047,
    stats: { speed: 0.96, accel: 1.05, weight: 0.90, handling: 1.06 } },
];

export const CC_SETTINGS = {
  50:  { baseSpeed: 26, aiRubber: 0.5, aiSkill: 0.80 },
  100: { baseSpeed: 30, aiRubber: 1.0, aiSkill: 0.92 },
  150: { baseSpeed: 34, aiRubber: 1.4, aiSkill: 1.00 },
};