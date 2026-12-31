import { useEffect } from 'react';
import { isNativeIOS } from '../native/bridge';
import { useGymDraft } from './draft';
import { useGymOn } from './section';

/** Two short notes at a moment, on the audio clock so a tab in the background is not late. Returns how to cancel them. */
export function ringAt(end: number) {
  if (end <= Date.now() || typeof AudioContext === 'undefined') return () => {};
  const audio = new AudioContext();
  const close = () => { if (audio.state !== 'closed') void audio.close(); };
  // Until the page may sound, the audio clock stands still, so the wait is measured once it runs.
  void audio.resume().then(() => {
    const wait = (end - Date.now()) / 1000;
    if (wait < 0 || audio.state === 'closed') return close();
    [880, 1318.5].forEach((frequency, index) => {
      const start = audio.currentTime + wait + index * .18;
      const note = audio.createOscillator(), volume = audio.createGain();
      note.frequency.value = frequency;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(.3, start + .01);
      volume.gain.exponentialRampToValueAtTime(.001, start + .5);
      note.connect(volume).connect(audio.destination);
      note.start(start); note.stop(start + .5);
      if (index) note.onended = close;
    });
  }).catch(() => {});
  // One that is already sounding ends by itself.
  return () => { if (Date.now() < end) close(); };
}

/** Rings when the rest ends, wherever the user is. On the iPhone a notice does it, so it also sounds with the screen locked. */
export function useRestSound() {
  const on = useGymDraft((state) => state.restSound);
  const end = useGymDraft((state) => state.restUntil);
  const gymOn = useGymOn();
  useEffect(() => {
    if (!on || !gymOn || !end || isNativeIOS()) return;
    let cancel = ringAt(end);
    // The audio clock stops while a phone sleeps.
    const visible = () => { if (!document.hidden) { cancel(); cancel = ringAt(end); } };
    document.addEventListener('visibilitychange', visible);
    return () => { document.removeEventListener('visibilitychange', visible); cancel(); };
  }, [on, gymOn, end]);
}
