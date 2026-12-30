/* ==========================================================================
   DoseCue — Free Web Audio Chimes & Multilingual Voice Prompts
   Zero external audio files required; respects volume & accessibility settings.
   ========================================================================== */
window.DoseCueAudio = (function () {
  let audioCtx = null;

  function getContext() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, startOffset, duration, volume, type = "sine") {
    const ctx = getContext();
    if (!ctx || volume <= 0) return;
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume * 0.25), now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  function vibrate(pattern, enabled) {
    if (enabled && navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (_) {}
    }
  }

  function playReminderChime(settings) {
    if (!settings.soundEnabled) return;
    const vol = Number(settings.volume ?? 0.75);
    playTone(587.33, 0.0, 0.28, vol, "sine");   // D5
    playTone(783.99, 0.2, 0.34, vol, "sine");   // G5
    playTone(987.77, 0.42, 0.45, vol, "sine");  // B5
    vibrate([180, 100, 180], settings.vibrationEnabled);
  }

  function playWrongWarning(settings) {
    if (!settings.soundEnabled) return;
    const vol = Number(settings.volume ?? 0.75);
    playTone(220, 0.0, 0.16, vol, "sawtooth");
    playTone(180, 0.18, 0.22, vol, "sawtooth");
    vibrate([300, 80, 300], settings.vibrationEnabled);
  }

  function playConfirmedChime(settings) {
    if (!settings.soundEnabled) return;
    const vol = Number(settings.volume ?? 0.75);
    playTone(523.25, 0.0, 0.14, vol, "triangle"); // C5
    playTone(659.25, 0.12, 0.16, vol, "triangle"); // E5
    playTone(783.99, 0.24, 0.28, vol, "triangle"); // G5
    vibrate([80], settings.vibrationEnabled);
  }

  function playMissedAlertTone(settings) {
    if (!settings.soundEnabled) return;
    const vol = Number(settings.volume ?? 0.75);
    playTone(660, 0.0, 0.2, vol, "square");
    playTone(494, 0.25, 0.25, vol, "square");
    playTone(660, 0.55, 0.25, vol, "square");
    vibrate([250, 100, 250, 100, 250], settings.vibrationEnabled);
  }

  function speak(text, settings) {
    if (!settings.voiceEnabled || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const langCfg = DoseCueConfig.LANGUAGES[settings.language] || DoseCueConfig.LANGUAGES.en;
      utter.lang = langCfg.bcp47;
      utter.volume = Math.max(0.1, Math.min(1, Number(settings.volume ?? 0.75)));
      utter.rate = 0.92; // slightly slower for effortless clarity

      const voices = window.speechSynthesis.getVoices();
      const match =
        voices.find(v => v.lang.toLowerCase() === langCfg.bcp47.toLowerCase()) ||
        voices.find(v => v.lang.toLowerCase().startsWith(settings.language));
      if (match) utter.voice = match;

      window.speechSynthesis.speak(utter);
    } catch (_) {
      // Speech synthesis gracefully skipped if blocked by browser policy
    }
  }

  function stopVoice() {
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  return {
    playReminderChime,
    playWrongWarning,
    playConfirmedChime,
    playMissedAlertTone,
    speak,
    stopVoice
  };
})();
