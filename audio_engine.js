/**
 * Audio-Engine für die Hintergrundmusik (Offline, file:// und localhost)
 *
 * - Prüft automatisch, ob echte MP3-Dateien unter audio/instrumental.mp3
 *   und audio/vokal.mp3 vorliegen.
 * - Falls nicht (und allowSynthFallback === true), wird ein sanfter
 *   Web-Audio-Platzhalter abgespielt, damit Timing & Ablauf getestet werden können.
 */
(function (root) {
  "use strict";

  var audioCtx = null;
  var activeHandle = null;
  var calibrationActiveCondition = null;
  var statusListeners = [];

  var tracks = {
    Instrumental: {
      el: null,
      ready: false,
      error: false,
      src: "",
      sourceType: "none",
      fileName: "",
      objectUrl: null
    },
    Vokal: {
      el: null,
      ready: false,
      error: false,
      src: "",
      sourceType: "none",
      fileName: "",
      objectUrl: null
    }
  };

  function getConfigAudio() {
    var cfg = root.STUDY_CONFIG && root.STUDY_CONFIG.audio;
    return cfg || {
      instrumental: "audio/instrumental.mp3",
      vokal: "audio/vokal.mp3",
      allowSynthFallback: true
    };
  }

  function notifyStatus() {
    var status = getStatus();
    for (var i = 0; i < statusListeners.length; i++) {
      try {
        statusListeners[i](status);
      } catch (e) {
        // Ignore listener errors
      }
    }
  }

  function bindTrackEvents(track, el, sourceTypeOnSuccess) {
    el.addEventListener("canplaythrough", function () {
      track.ready = true;
      track.error = false;
      track.sourceType = sourceTypeOnSuccess;
      notifyStatus();
    });

    el.addEventListener("loadeddata", function () {
      track.ready = true;
      track.error = false;
      track.sourceType = sourceTypeOnSuccess;
      notifyStatus();
    });

    el.addEventListener("error", function () {
      track.ready = false;
      track.error = true;
      track.sourceType = "none";
      notifyStatus();
    });
  }

  function initAudioElement(key, src) {
    var track = tracks[key];
    track.src = src;
    track.ready = false;
    track.error = false;
    track.sourceType = "none";
    track.fileName = src;

    if (typeof Audio === "undefined") {
      track.error = true;
      return;
    }

    var el = new Audio();
    el.preload = "auto";
    el.loop = true;

    bindTrackEvents(track, el, "file");

    el.src = src;
    try {
      el.load();
    } catch (e) {
      track.error = true;
    }
    track.el = el;
  }

  function loadLocalFile(condition, file) {
    var track = tracks[condition];
    if (!track || !file) return;

    stopImmediate();

    if (track.objectUrl && typeof URL !== "undefined" && URL.revokeObjectURL) {
      try {
        URL.revokeObjectURL(track.objectUrl);
      } catch (e) {
        // Ignore revoke error
      }
      track.objectUrl = null;
    }

    var url = URL.createObjectURL(file);
    track.objectUrl = url;
    track.src = url;
    track.fileName = file.name || "lokale Datei";
    track.sourceType = "local_file";
    track.ready = false;
    track.error = false;

    if (typeof Audio === "undefined") {
      track.error = true;
      notifyStatus();
      return;
    }

    var el = new Audio();
    el.preload = "auto";
    el.loop = true;

    bindTrackEvents(track, el, "local_file");

    el.src = url;
    try {
      el.load();
    } catch (e) {
      track.error = true;
    }
    track.el = el;
    notifyStatus();
  }

  function init() {
    var audioCfg = getConfigAudio();
    initAudioElement("Instrumental", audioCfg.instrumental);
    initAudioElement("Vokal", audioCfg.vokal);
    notifyStatus();
  }

  function getAudioContext() {
    var Ctx = root.AudioContext || root.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      try {
        audioCtx.resume();
      } catch (e) {
        // Ignore resume error
      }
    }
    return audioCtx;
  }

  function unlockAudio() {
    var ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      return ctx.resume().catch(function () {});
    }
    return Promise.resolve();
  }

  function startSynthPlaceholder(condition) {
    var ctx = getAudioContext();
    if (!ctx) {
      return {
        mode: "synth_unavailable",
        stop: function () {}
      };
    }

    var masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.15);
    masterGain.connect(ctx.destination);

    var osc1 = ctx.createOscillator();
    var osc2 = ctx.createOscillator();
    osc1.type = "sine";
    osc2.type = "triangle";
    osc1.frequency.setValueAtTime(220, ctx.currentTime); // A3
    osc2.frequency.setValueAtTime(329.63, ctx.currentTime); // E4

    var padGain = ctx.createGain();
    padGain.gain.value = 0.35;
    osc1.connect(padGain);
    osc2.connect(padGain);
    padGain.connect(masterGain);

    osc1.start();
    osc2.start();

    var vocalOsc = null;
    var vocalGain = null;
    var intervalId = null;

    if (condition === "Vokal") {
      // Zusätzliche pulsierende Melodielinie als Platzhalter für Gesang
      vocalOsc = ctx.createOscillator();
      vocalOsc.type = "sawtooth";
      var filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 950;
      filter.Q.value = 2.5;

      vocalGain = ctx.createGain();
      vocalGain.gain.value = 0.22;
      vocalOsc.connect(filter);
      filter.connect(vocalGain);
      vocalGain.connect(masterGain);

      var notes = [440, 493.88, 523.25, 493.88, 392.0, 440];
      var step = 0;
      vocalOsc.frequency.setValueAtTime(notes[0], ctx.currentTime);
      vocalOsc.start();

      intervalId = root.setInterval(function () {
        if (!ctx || ctx.state === "closed") return;
        step = (step + 1) % notes.length;
        vocalOsc.frequency.setTargetAtTime(notes[step], ctx.currentTime, 0.04);
      }, 450);
    }

    var stopped = false;

    function cleanupNow() {
      if (stopped) return;
      stopped = true;
      if (intervalId !== null) {
        root.clearInterval(intervalId);
        intervalId = null;
      }
      try { osc1.stop(); } catch (e) {}
      try { osc2.stop(); } catch (e) {}
      if (vocalOsc) {
        try { vocalOsc.stop(); } catch (e) {}
      }
      try { masterGain.disconnect(); } catch (e) {}
    }

    return {
      mode: "synth_placeholder",
      stop: function (fadeOutMs) {
        if (stopped) return Promise.resolve();
        var fadeSec = Math.max(0.05, (fadeOutMs || 0) / 1000);
        try {
          var now = ctx.currentTime;
          masterGain.gain.cancelScheduledValues(now);
          masterGain.gain.setValueAtTime(masterGain.gain.value, now);
          masterGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        } catch (e) {
          cleanupNow();
          return Promise.resolve();
        }
        return new Promise(function (resolve) {
          root.setTimeout(function () {
            cleanupNow();
            resolve();
          }, (fadeOutMs || 0) + 30);
        });
      }
    };
  }

  function startFileTrack(condition) {
    var track = tracks[condition];
    var el = track.el;
    el.pause();
    el.currentTime = 0;
    el.volume = 1;

    var playPromise = el.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(function () {
        // Browser-Blockade ignorieren, Fehler wird geloggt falls nötig
      });
    }

    var stopped = false;
    return {
      mode: track.sourceType || "file",
      stop: function (fadeOutMs) {
        if (stopped) return Promise.resolve();
        stopped = true;

        var duration = fadeOutMs || 0;
        if (duration <= 0) {
          el.pause();
          el.currentTime = 0;
          el.volume = 1;
          return Promise.resolve();
        }

        return new Promise(function (resolve) {
          var startVol = el.volume;
          var startTs = performance.now();

          function tick(now) {
            var elapsed = now - startTs;
            var progress = Math.min(1, elapsed / duration);
            el.volume = Math.max(0, startVol * (1 - progress));
            if (progress < 1) {
              requestAnimationFrame(tick);
            } else {
              el.pause();
              el.currentTime = 0;
              el.volume = 1;
              resolve();
            }
          }
          requestAnimationFrame(tick);
        });
      }
    };
  }

  function stopImmediate() {
    calibrationActiveCondition = null;
    if (activeHandle) {
      var handle = activeHandle;
      activeHandle = null;
      return handle.stop(0);
    }
    return Promise.resolve();
  }

  function start(condition) {
    stopImmediate();

    if (condition === "Stille") {
      return { audio_modus: "stille" };
    }

    var track = tracks[condition];
    var audioCfg = getConfigAudio();

    if (track && track.el && track.ready && !track.error) {
      activeHandle = startFileTrack(condition);
      return { audio_modus: activeHandle.mode };
    }

    if (audioCfg.allowSynthFallback) {
      activeHandle = startSynthPlaceholder(condition);
      return { audio_modus: activeHandle.mode };
    }

    return { audio_modus: "missing_file" };
  }

  function stopWithFade(fadeOutMs) {
    calibrationActiveCondition = null;
    if (!activeHandle) {
      return Promise.resolve();
    }
    var handle = activeHandle;
    activeHandle = null;
    return handle.stop(fadeOutMs);
  }

  function toggleCalibration(condition) {
    unlockAudio();
    if (calibrationActiveCondition === condition) {
      stopImmediate();
      return { active: false, condition: null, audio_modus: null };
    }
    var res = start(condition);
    calibrationActiveCondition = condition;
    return { active: true, condition: condition, audio_modus: res.audio_modus };
  }

  function getStatus() {
    var instrReady = tracks.Instrumental.ready && !tracks.Instrumental.error;
    var vokalReady = tracks.Vokal.ready && !tracks.Vokal.error;
    return {
      instrumentalReady: instrReady,
      vokalReady: vokalReady,
      instrumentalSource: instrReady ? tracks.Instrumental.sourceType : "none",
      vokalSource: vokalReady ? tracks.Vokal.sourceType : "none",
      instrumentalFileName: tracks.Instrumental.fileName,
      vokalFileName: tracks.Vokal.fileName,
      calibrationActiveCondition: calibrationActiveCondition
    };
  }

  function onStatusChange(fn) {
    if (typeof fn === "function") {
      statusListeners.push(fn);
    }
  }

  var api = {
    init: init,
    loadLocalFile: loadLocalFile,
    unlockAudio: unlockAudio,
    start: start,
    stopWithFade: stopWithFade,
    stopImmediate: stopImmediate,
    toggleCalibration: toggleCalibration,
    getStatus: getStatus,
    onStatusChange: onStatusChange
  };

  root.StudyAudio = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
