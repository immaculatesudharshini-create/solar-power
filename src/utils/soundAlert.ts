/**
 * Browser-generated Low Battery Warning sound using the Web Audio API.
 * Requires no external audio files and works offline even if Arduino is disconnected.
 */

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks the AudioContext on a user gesture so subsequent alerts play cleanly.
 */
export async function unlockAudio(): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
}

/**
 * Plays a clear, non-harsh 3-pulse warning chime for low battery alerts.
 * Returns true if the audio was successfully scheduled/played.
 */
export async function playLowBatteryAlertSound(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    const pulses: Array<{ freq: number; start: number; duration: number; gain: number }> = [
      { freq: 880, start: 0.0, duration: 0.18, gain: 0.18 },
      { freq: 659.25, start: 0.24, duration: 0.18, gain: 0.16 },
      { freq: 880, start: 0.48, duration: 0.22, gain: 0.18 },
      { freq: 1046.5, start: 0.76, duration: 0.32, gain: 0.16 },
    ];

    for (const p of pulses) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(p.freq, now + p.start);

      gainNode.gain.setValueAtTime(0.0001, now + p.start);
      gainNode.gain.exponentialRampToValueAtTime(p.gain, now + p.start + 0.025);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + p.start + p.duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + p.start);
      osc.stop(now + p.start + p.duration + 0.03);
    }

    return true;
  } catch {
    return false;
  }
}
