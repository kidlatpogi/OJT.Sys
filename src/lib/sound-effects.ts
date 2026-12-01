export type SoundEffectType =
  | 'click'
  | 'nav'
  | 'save'
  | 'time-in'
  | 'time-out'
  | 'delete'
  | 'error';

export const SOUND_MUTED_STORAGE_KEY = 'ojt_sound_muted';
export const SOUND_MUTED_EVENT = 'ojt_sound_muted_change';

interface AudioWindow extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

let cachedContext: AudioContext | null = null;

export function isSoundMuted(): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return false;
  }
  try {
    return localStorage.getItem(SOUND_MUTED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(SOUND_MUTED_STORAGE_KEY, muted ? 'true' : 'false');
    window.dispatchEvent(new Event(SOUND_MUTED_EVENT));
  } catch {
    // Ignore storage / dispatch failures in restricted environments
  }
}

export function toggleSoundMuted(): boolean {
  const next = !isSoundMuted();
  setSoundMuted(next);
  return next;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  try {
    if (cachedContext && cachedContext.state !== 'closed') {
      return cachedContext;
    }

    const win = window as AudioWindow;
    const AudioCtx = win.AudioContext || win.webkitAudioContext;
    if (!AudioCtx) return null;

    cachedContext = new AudioCtx();
    return cachedContext;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  startOffsetSec: number,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  peakGain: number,
  waveType: OscillatorType = 'sine'
): void {
  const startTime = ctx.currentTime + startOffsetSec;
  const endTime = startTime + durationSec;
  const attackTime = startTime + Math.min(0.008, durationSec * 0.25);

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = waveType;
  osc.frequency.setValueAtTime(freqStart, startTime);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), endTime);
  }

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, attackTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {
      // Ignore disconnect errors on already-disposed nodes
    }
  };

  osc.start(startTime);
  osc.stop(endTime + 0.006);
}

export function playSound(effect: SoundEffectType): void {
  if (typeof window === 'undefined' || isSoundMuted()) {
    return;
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      void ctx.resume().catch(() => {
        // Ignore autoplay policy rejection when not triggered by a gesture
      });
    }

    switch (effect) {
      case 'click':
        // Crisp, damped micro-pop (32ms)
        scheduleTone(ctx, 0, 720, 420, 0.032, 0.045, 'sine');
        break;
      case 'nav':
        // Subtle airy tab pop (38ms)
        scheduleTone(ctx, 0, 560, 780, 0.038, 0.04, 'sine');
        break;
      case 'save':
        // Warm ascending fifth (C5 -> G5)
        scheduleTone(ctx, 0, 523.25, 523.25, 0.065, 0.05, 'sine');
        scheduleTone(ctx, 0.055, 783.99, 783.99, 0.085, 0.055, 'sine');
        break;
      case 'time-in':
        // Warm ascending fifth (A4 -> E5)
        scheduleTone(ctx, 0, 440, 440, 0.075, 0.055, 'sine');
        scheduleTone(ctx, 0.065, 659.25, 659.25, 0.105, 0.065, 'triangle');
        break;
      case 'time-out':
        // Gentle completion triad (C5 -> E5 -> G5)
        scheduleTone(ctx, 0, 523.25, 523.25, 0.065, 0.05, 'sine');
        scheduleTone(ctx, 0.05, 659.25, 659.25, 0.065, 0.05, 'sine');
        scheduleTone(ctx, 0.1, 783.99, 783.99, 0.11, 0.06, 'sine');
        break;
      case 'delete':
        // Soft muted low double-blip
        scheduleTone(ctx, 0, 280, 220, 0.045, 0.05, 'triangle');
        scheduleTone(ctx, 0.055, 220, 165, 0.055, 0.045, 'triangle');
        break;
      case 'error':
        // Soft muted low double-blip warning
        scheduleTone(ctx, 0, 230, 210, 0.055, 0.06, 'triangle');
        scheduleTone(ctx, 0.065, 185, 155, 0.075, 0.055, 'triangle');
        break;
      default:
        break;
    }
  } catch {
    // Gracefully ignore Web Audio failures on unsupported browsers/WebViews
  }
}
