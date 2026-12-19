# Spike: YouTube audio capture in Safari

## Purpose
Can we, on a YouTube watch page in Safari, route the `<video>` through Web Audio
(`createMediaElementSource` -> `destination` + tap) so that playback stays audible, the tap
receives non-silent PCM, and seeking / ads / quality changes do not break it? Task 10 reads the verdict.

## Instructions for the user (Step 2)
1. Open any Japanese YouTube video in Safari (Develop menu enabled in Settings > Advanced).
2. Develop > Show Web Inspector > Console.
3. Paste the whole contents of `docs/spikes/youtube-audio-snippet.js` and press Return.
   Note which path it logs (`worklet` or `scriptprocessor`). If it says "click the page once to start", click the page.
4. Play the video for about 20 s, then run `__km.dump(5)`. Note the logged RMS; a WAV downloads. Listen to it.
5. Seek (click elsewhere on the timeline), wait ~10 s, run `__km.dump(5)` again.
6. Trigger an ad (or a video with ads) and after it ends run `__km.dump(5)`; confirm main audio still plays.
7. Change quality (gear > Quality), wait ~10 s, run `__km.dump(5)`.
8. Optional: `__km.stop()` should leave audio playing. Re-pasting the snippet is safe.

Report: audible? RMS? WAV sounds right? Survives seek / ad / quality change? Path used?

## Results
| Check | Result | Notes |
|---|---|---|
| Path used (worklet / scriptprocessor) | | |
| Audio still audible | | |
| RMS > 0.01 | | |
| WAV correct (sounds right, mono 16-bit) | | |
| Survives seek | | |
| Survives ad | | |
| Survives quality change | | |

## Verdict
VERDICT: pending-e2e (recorder ships with worklet→scriptprocessor fallback; confirm in Task 16)
