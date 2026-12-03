// Called only after a user has opened the scanner, so browser audio policies allow the beep.
export function playScannerBeep(): void {
  try {
    const AudioContextClass = window.AudioContext;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "square";
    oscillator.frequency.value = 1800;
    gain.gain.setValueAtTime(0.25, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.15);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.15);
    oscillator.addEventListener("ended", () => void context.close());
  } catch {
    // A scan still succeeds on devices that disable audio.
  }
}

function playTones(notes: { frequency: number; at: number; length: number }[], volume: number) {
  try {
    const context = new window.AudioContext();
    let end = 0;
    for (const note of notes) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = note.frequency;
      const start = context.currentTime + note.at;
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + note.length);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + note.length);
      end = Math.max(end, note.at + note.length);
    }
    window.setTimeout(() => void context.close(), (end + 0.2) * 1000);
  } catch {
    // The visible notice still appears on devices that disable audio.
  }
}

/** Soft two-note ring on the owner's phone when a new sale is recorded. */
export function playSaleChime(): void {
  playTones(
    [
      { frequency: 880, at: 0, length: 0.35 },
      { frequency: 1320, at: 0.18, length: 0.5 },
    ],
    0.12,
  );
}

/** Three firm beeps on the cashier when the owner sends a message. */
export function playAlertTone(): void {
  playTones(
    [0, 0.3, 0.6].map((at) => ({ frequency: 1000, at, length: 0.2 })),
    0.3,
  );
}
