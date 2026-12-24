// Runs among the page's own scripts, on YouTube only. YouTube downloads a video's subtitles only once its
// captions are on, and Mannengo reads that download. So turn the Japanese ones on, once per video:
// whatever the user picks after that stays.
(() => {
  if (window !== top || !/(^|\.)youtube\.com$/.test(location.hostname)) return;
  const isJapanese = (t) => /^ja(-|$)/i.test(t?.languageCode ?? '');
  const say = (text) => window.webkit.messageHandlers.captions.postMessage(text);
  let shown = null, done = null;

  const check = () => {
    const player = document.getElementById('movie_player');
    const id = new URLSearchParams(location.search).get('v');
    if (id !== shown) { shown = id; done = null; say(null); }
    // During an advert the player answers for the advert.
    if (!id || done === id || !player?.getOption || player.classList.contains('ad-showing')) return;
    if (player.getVideoData?.().video_id !== id) return;

    const offered = player.getPlayerResponse?.()?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const current = player.getOption('captions', 'track');
    if (!offered.some(isJapanese)) {
      say(isJapanese(current?.translationLanguage) ? 'Japanese machine-translated by YouTube' : 'no Japanese subtitles on this video');
      return;
    }
    // Japanese that YouTube is translating into another language still says it is Japanese.
    if (isJapanese(current) && !current.translationLanguage) { done = id; say('Japanese subtitles on'); return; }
    player.loadModule('captions');
    const tracks = (player.getOption('captions', 'tracklist') ?? []).filter(isJapanese);
    // Written by a person rather than recognised from the sound, when there is a choice.
    const track = tracks.find((t) => t.kind !== 'asr') ?? tracks[0];
    if (track) player.setOption('captions', 'track', track);
  };
  setInterval(() => { try { check(); } catch { /* the player is still starting, or YouTube changed it */ } }, 1000);
})();
