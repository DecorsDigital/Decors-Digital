// One short alert pulse per preset, kept local so previews also work offline.
export const tones = [
  { id: "clear", name: "Clear", type: "sine", frequency: 980, end: 880, duration: .34 },
  { id: "tap", name: "Tap", type: "triangle", frequency: 620, end: 240, duration: .17 },
  { id: "bright", name: "Bright", type: "sine", frequency: 1280, end: 1550, duration: .26 },
  { id: "soft", name: "Soft", type: "sine", frequency: 510, end: 490, duration: .46 },
  { id: "pulse", name: "Pulse", type: "triangle", frequency: 830, end: 900, duration: .21 },
];

export function preferredTone(userId, stored) {
  const selected = tones.find((tone) => tone.id === stored);
  if (selected) return selected;
  let index = 0;
  for (const letter of String(userId)) index = (index * 31 + letter.charCodeAt(0)) % tones.length;
  return tones[index];
}
export function playAlert(context, tone) {
  const start = context.currentTime, end = start + tone.duration;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  gain.gain.setValueAtTime(.001, start);
  gain.gain.exponentialRampToValueAtTime(.22, start + .012);
  gain.gain.exponentialRampToValueAtTime(.001, end);
  gain.connect(context.destination);
  oscillator.type = tone.type;
  oscillator.frequency.setValueAtTime(tone.frequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(tone.end, end);
  oscillator.connect(gain);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  oscillator.start(start);
  oscillator.stop(end + .01);
}
