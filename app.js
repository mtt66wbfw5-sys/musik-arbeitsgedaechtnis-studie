/**
 * Hauptlogik der Offline-Webanwendung (Zustandsmaschine, Timing, Validierung, Admin)
 */
(function () {
  "use strict";

  var STORAGE_KEY = "uibk_musik_ag_sessions_v1";
  var VL_STORAGE_KEY = "uibk_musik_ag_vl_v1";
  var CAL_VOLUME_STORAGE_KEY = "uibk_musik_ag_cal_vol_v1";

  var CFG = window.STUDY_CONFIG;
  var SCORING = window.StudyScoring;
  var AUDIO = window.StudyAudio;

  var STEP_LABELS = {
    "screen-vl-setup": "Vorbereitung (VL)",
    "screen-consent": "Einwilligung & Code",
    "screen-part-a": "Teil A · Fragebogen",
    "screen-instruction": "Aufgaben-Anleitung",
    "screen-experiment": "Experiment",
    "screen-transition": "Übergang",
    "screen-part-b": "Teil B · Wortabruf",
    "screen-part-c": "Teil C · Nachbefragung",
    "screen-debrief": "Abschluss",
    "screen-admin": "VL-Verwaltung"
  };

  var VP_PROGRESS_STEPS = {
    "screen-consent": { label: "Schritt 1 von 5 · Einwilligung & Code", pct: 20 },
    "screen-part-a": { label: "Schritt 2 von 5 · Vorab-Fragebogen", pct: 40 },
    "screen-instruction": { label: "Schritt 3 von 5 · Aufgaben-Anleitung", pct: 60 },
    "screen-transition": { label: "Schritt 4 von 5 · Wortabruf", pct: 80 },
    "screen-part-b": { label: "Schritt 4 von 5 · Wortabruf", pct: 80 },
    "screen-part-c": { label: "Schritt 5 von 5 · Nachbefragung", pct: 100 },
    "screen-debrief": { label: "Abgeschlossen (5 von 5)", pct: 100 }
  };

  var PLAY_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 3.2v9.6a.6.6 0 0 0 .92.5l7.6-4.8a.6.6 0 0 0 0-1L4.92 2.7A.6.6 0 0 0 4 3.2Z"/></svg>';
  var STOP_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/></svg>';

  var state = {
    currentSession: null,
    experimentTimerIds: [],
    transitionIntervalId: null,
    transitionStartTs: 0,
    recallIntervalId: null,
    recallStartTs: 0,
    recallEnded: false,
    tabLeaveCount: 0,
    experimentActive: false,
    audioModus: "stille",
    editingSessionIndex: -1,
    pinSuccessCallback: null,
    confirmCallback: null
  };

  function $(id) {
    return document.getElementById(id);
  }

  function loadSessions() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveSessions(sessions) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  }

  function getSavedVl() {
    try {
      var val = localStorage.getItem(VL_STORAGE_KEY);
      return CFG.vlOptions.indexOf(val) !== -1 ? val : CFG.vlOptions[0];
    } catch (e) {
      return CFG.vlOptions[0];
    }
  }

  function setSavedVl(vl) {
    try {
      localStorage.setItem(VL_STORAGE_KEY, vl);
    } catch (e) {
      // Ignore storage error
    }
  }

  function todayIso() {
    var d = new Date();
    var yyyy = d.getFullYear();
    var mm = String(d.getMonth() + 1).padStart(2, "0");
    var dd = String(d.getDate()).padStart(2, "0");
    return yyyy + "-" + mm + "-" + dd;
  }

  function showScreen(screenId) {
    var screens = document.querySelectorAll(".screen, .experiment-screen");
    for (var i = 0; i < screens.length; i++) {
      screens[i].hidden = screens[i].id !== screenId;
    }

    var isVlScreen = screenId === "screen-vl-setup" || screenId === "screen-admin";
    document.body.setAttribute("data-mode", isVlScreen ? "vl" : "vp");
    document.body.setAttribute("data-screen", screenId);

    var shell = $("app-shell");
    if (screenId === "screen-admin") {
      shell.classList.add("app-container--wide");
    } else {
      shell.classList.remove("app-container--wide");
    }

    var stepEl = $("header-step");
    if (stepEl) {
      stepEl.textContent = STEP_LABELS[screenId] || "";
    }

    var progressWrap = $("vp-progress");
    var progressInfo = VP_PROGRESS_STEPS[screenId];
    if (progressWrap) {
      if (progressInfo) {
        progressWrap.hidden = false;
        $("vp-progress-label").textContent = progressInfo.label;
        $("vp-progress-fill").style.width = progressInfo.pct + "%";
      } else {
        progressWrap.hidden = true;
      }
    }

    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function getRadioValue(name) {
    var el = document.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : null;
  }

  function clearValidationMarkers(containerId, errorBannerId) {
    var container = $(containerId);
    if (container) {
      var bad = container.querySelectorAll(".question-block--invalid");
      for (var i = 0; i < bad.length; i++) {
        bad[i].classList.remove("question-block--invalid");
      }
      var inlineErrors = container.querySelectorAll('[data-inline-error="1"]');
      for (var j = 0; j < inlineErrors.length; j++) {
        inlineErrors[j].parentNode.removeChild(inlineErrors[j]);
      }
    }
    var banner = $(errorBannerId);
    if (banner) {
      banner.hidden = true;
      banner.textContent = "";
    }
  }

  function showValidationError(errorBannerId, invalidBlockId, message) {
    var banner = $(errorBannerId);
    if (banner) {
      banner.textContent = message;
      banner.hidden = false;
    }
    if (invalidBlockId) {
      var block = $(invalidBlockId);
      if (block) {
        block.classList.add("question-block--invalid");
        var inlineEl = document.createElement("p");
        inlineEl.className = "field-error";
        inlineEl.setAttribute("data-inline-error", "1");
        inlineEl.setAttribute("role", "alert");
        inlineEl.textContent = message;
        block.appendChild(inlineEl);
        block.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    } else if (banner) {
      banner.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function syncSegmentedGroup(groupId, value) {
    var group = $(groupId);
    if (!group) return;
    var btns = group.querySelectorAll(".segmented__btn");
    for (var i = 0; i < btns.length; i++) {
      var isSelected = btns[i].getAttribute("data-value") === value;
      btns[i].setAttribute("aria-checked", isSelected ? "true" : "false");
    }
  }

  // =========================================================================
  // SCREEN 0: VL-SETUP & RANDOMISIERUNG
  // =========================================================================
  function pickBalancedRandomCondition() {
    var sessions = loadSessions().filter(function (s) {
      return Number(s.ausschluss) !== 1;
    });
    var conditions = CFG.conditions || ["Stille", "Instrumental", "Vokal"];
    var counts = {};
    var i;
    for (i = 0; i < conditions.length; i++) {
      counts[conditions[i]] = 0;
    }
    for (i = 0; i < sessions.length; i++) {
      var cond = sessions[i].bedingung;
      if (Object.prototype.hasOwnProperty.call(counts, cond)) {
        counts[cond] += 1;
      }
    }

    var minCount = Infinity;
    for (i = 0; i < conditions.length; i++) {
      if (counts[conditions[i]] < minCount) {
        minCount = counts[conditions[i]];
      }
    }

    var candidates = conditions.filter(function (c) {
      return counts[c] === minCount;
    });
    var chosen = candidates[Math.floor(Math.random() * candidates.length)];

    $("condition-select").value = chosen;
    syncSegmentedGroup("condition-segmented", chosen);
    $("condition-auto-hint").textContent =
      "Zufällig ausbalanciert gewählt: " + chosen + " (jederzeit manuell änderbar).";
    return chosen;
  }

  function renderVlSetup(autoSuggestCondition) {
    var vl = $("vl-select").value;
    setSavedVl(vl);
    syncSegmentedGroup("vl-segmented", vl);

    var sessions = loadSessions();
    $("admin-count-badge").textContent = String(sessions.length);

    // Platzhalter-Hinweis (nur VL sichtbar)
    $("setup-placeholder-banner").hidden = !CFG.isPlaceholderWords;

    var kept = sessions.filter(function (s) {
      return Number(s.ausschluss) !== 1;
    });
    var cStille = kept.filter(function (s) { return s.bedingung === "Stille"; }).length;
    var cInstr = kept.filter(function (s) { return s.bedingung === "Instrumental"; }).length;
    var cVokal = kept.filter(function (s) { return s.bedingung === "Vokal"; }).length;

    $("setup-count-total").textContent = String(kept.length);
    $("setup-count-stille").textContent = String(cStille);
    $("setup-count-instrumental").textContent = String(cInstr);
    $("setup-count-vokal").textContent = String(cVokal);

    $("local-counts-text").textContent =
      "Auf diesem Laptop (behalten): " + kept.length +
      " Gesamt · Stille: " + cStille +
      " · Instrumental: " + cInstr +
      " · Vokal: " + cVokal;

    if (autoSuggestCondition === true) {
      pickBalancedRandomCondition();
    } else {
      syncSegmentedGroup("condition-segmented", $("condition-select").value);
    }

    updateAudioStatusBanner();
  }

  function updateCalButtonState(btnId, isActive) {
    var btn = $(btnId);
    if (!btn) return;
    btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    if (isActive) {
      btn.classList.add("is-playing");
      btn.innerHTML = STOP_ICON_SVG + '<span class="cal-btn-label">Testton stoppen</span>';
    } else {
      btn.classList.remove("is-playing");
      btn.innerHTML = PLAY_ICON_SVG + '<span class="cal-btn-label">Testton starten</span>';
    }
  }

  function updateAudioStatusBanner() {
    var status = AUDIO.getStatus();
    var banner = $("setup-audio-banner");
    if (!banner) return;

    var instrLabel = $("label-file-instrumental");
    if (instrLabel) {
      if (status.instrumentalReady) {
        instrLabel.textContent =
          status.instrumentalSource === "local_file"
            ? "Lokal geladen: " + status.instrumentalFileName
            : "Aus audio/ geladen (instrumental.mp3)";
      } else {
        instrLabel.textContent = "Nicht gefunden (Demo-Ton aktiv)";
      }
    }

    var vokalLabel = $("label-file-vokal");
    if (vokalLabel) {
      if (status.vokalReady) {
        vokalLabel.textContent =
          status.vokalSource === "local_file"
            ? "Lokal geladen: " + status.vokalFileName
            : "Aus audio/ geladen (vokal.mp3)";
      } else {
        vokalLabel.textContent = "Nicht gefunden (Demo-Ton aktiv)";
      }
    }

    if (status.instrumentalReady && status.vokalReady) {
      banner.className = "banner banner--success";
      banner.innerHTML =
        "<div><strong>Audio bereit:</strong> Beide Musikdateien (Instrumental &amp; Vokal) sind erfolgreich geladen.</div>";
    } else {
      var missing = [];
      if (!status.instrumentalReady) missing.push("<code>Instrumental</code>");
      if (!status.vokalReady) missing.push("<code>Vokal</code>");
      banner.className = "banner banner--info";
      banner.innerHTML =
        "<div><strong>Demo-/Platzhalter-Audio aktiv:</strong> Noch nicht geladen: " +
        missing.join(" &amp; ") +
        ". Zum Testen wird ein eingebauter Web-Audio-Testton verwendet (alternativ lokale MP3-Dateien unten wählen).</div>";
    }

    updateCalButtonState("btn-cal-instrumental", status.calibrationActiveCondition === "Instrumental");
    updateCalButtonState("btn-cal-vokal", status.calibrationActiveCondition === "Vokal");

    var calText = $("cal-status-text");
    if (calText) {
      if (status.calibrationActiveCondition) {
        calText.textContent =
          "Testton läuft gerade (" + status.calibrationActiveCondition + "). Zum Stoppen erneut klicken.";
      } else {
        calText.textContent = "Kein Testton aktiv.";
      }
    }
  }

  function registerServiceWorker() {
    var statusEl = $("setup-offline-status");
    var proto = window.location.protocol;
    var host = window.location.hostname;

    if (proto === "file:") {
      if (statusEl) {
        statusEl.textContent = "Lokaler Dateimodus (file://): Läuft vollständig ohne Internet.";
      }
      return;
    }

    var isSupportedOrigin = proto === "https:" || host === "localhost" || host === "127.0.0.1";
    if ("serviceWorker" in navigator && isSupportedOrigin) {
      navigator.serviceWorker
        .register("./sw.js")
        .then(function () {
          if (statusEl) {
            statusEl.textContent =
              "Offline-Cache (Service Worker): Aktiv. App läuft nach dem ersten Laden auch ohne WLAN.";
          }
        })
        .catch(function () {
          if (statusEl) {
            statusEl.textContent =
              "Offline-Cache konnte nicht aktiviert werden (App läuft normal im Browser-Tab).";
          }
        });
    } else if (statusEl) {
      statusEl.textContent = "Browser-Modus aktiv (alle Daten bleiben lokal im Browser).";
    }
  }

  function resetAllParticipantInputs() {
    // Consent
    $("consent-checkbox").checked = false;
    $("vp-mother").value = "";
    $("vp-day").value = "";
    $("vp-own").value = "";
    updateVpCodePreview();
    clearValidationMarkers("screen-consent", "consent-error");

    // Part A
    $("input-alter").value = "";
    $("input-studienfach").value = "";
    $("input-fachsemester").value = "";
    $("input-musik-jahre").value = "";
    $("input-musik-stunden").value = "";
    $("wrap-deutsch-niveau").hidden = true;
    $("wrap-musik-details").hidden = true;
    $("wrap-musik-stunden").hidden = true;

    var partARadios = document.querySelectorAll('#screen-part-a input[type="radio"]');
    for (var i = 0; i < partARadios.length; i++) {
      partARadios[i].checked = false;
    }
    clearValidationMarkers("screen-part-a", "part-a-error");

    // Part B
    var recallInputs = document.querySelectorAll(".recall-input");
    for (var j = 0; j < recallInputs.length; j++) {
      recallInputs[j].value = "";
      recallInputs[j].disabled = false;
    }

    // Part C
    $("input-stoerung-text").value = "";
    $("wrap-stoerung-text").hidden = true;
    var partCRadios = document.querySelectorAll('#screen-part-c input[type="radio"]');
    for (var k = 0; k < partCRadios.length; k++) {
      partCRadios[k].checked = false;
    }
    clearValidationMarkers("screen-part-c", "part-c-error");
  }

  function startSessionFromSetup() {
    AUDIO.stopImmediate();
    updateAudioStatusBanner();
    resetAllParticipantInputs();

    var vl = $("vl-select").value;
    var bedingung = $("condition-select").value;

    state.currentSession = {
      id: "S_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      datum: todayIso(),
      vl: vl,
      bedingung: bedingung,
      einwilligung: 0,
      vp_id: "",
      woerter_korrekt: 0,
      intrusionen: 0,
      perseverationen: 0,
      woerter_roh: "",
      raw_words_array: [],
      uebergang_sek: null,
      enkodierung_dauer_ms: null,
      abruf_dauer_sek: null,
      tab_verlassen_anzahl: 0,
      audio_modus: "stille",
      ausschluss: 0,
      ausschluss_grund: null
    };

    showScreen("screen-consent");
  }

  // =========================================================================
  // SCREEN 1: EINWILLIGUNG & VP-CODE
  // =========================================================================
  function sanitizeLetters(val) {
    return (val || "").replace(/[^a-zA-ZäöüÄÖÜß]/g, "").toUpperCase().slice(0, 2);
  }

  function sanitizeDigits(val) {
    return (val || "").replace(/[^0-9]/g, "").slice(0, 2);
  }

  function updateVpCodePreview() {
    var m = sanitizeLetters($("vp-mother").value);
    var d = sanitizeDigits($("vp-day").value);
    var o = sanitizeLetters($("vp-own").value);

    $("vp-mother").value = m;
    $("vp-day").value = d;
    $("vp-own").value = o;

    var preview = (m.padEnd(2, "_")) + (d.padEnd(2, "_")) + (o.padEnd(2, "_"));
    $("vp-code-preview-text").textContent = preview;

    var slotsWrap = $("vp-code-slots");
    if (slotsWrap) {
      var slots = slotsWrap.querySelectorAll(".vp-code-slot");
      for (var i = 0; i < 6; i++) {
        var ch = preview.charAt(i) || "_";
        if (slots[i]) {
          slots[i].textContent = ch;
          if (ch === "_") {
            slots[i].classList.add("vp-code-slot--empty");
          } else {
            slots[i].classList.remove("vp-code-slot--empty");
          }
        }
      }

      var fullCode = m + d + o;
      var dayNum = parseInt(d, 10);
      var isComplete =
        fullCode.length === 6 &&
        /^[A-ZÄÖÜß]{2}[0-9]{2}[A-ZÄÖÜß]{2}$/i.test(fullCode) &&
        !Number.isNaN(dayNum) &&
        dayNum >= 1 &&
        dayNum <= 31;

      if (isComplete) {
        slotsWrap.classList.add("vp-code-slots--complete");
      } else {
        slotsWrap.classList.remove("vp-code-slots--complete");
      }
    }

    return m + d + o;
  }

  function handleConsentNext() {
    clearValidationMarkers("screen-consent", "consent-error");

    if (!$("consent-checkbox").checked) {
      showValidationError(
        "consent-error",
        "q-einwilligung",
        "Bitte bestätige die Einwilligungserklärung, um fortzufahren."
      );
      return;
    }

    var code = updateVpCodePreview();
    if (code.length !== 6 || !/^[A-ZÄÖÜß]{2}[0-9]{2}[A-ZÄÖÜß]{2}$/i.test(code)) {
      showValidationError(
        "consent-error",
        "q-vp-code",
        "Bitte gib einen vollständigen 6-stelligen VP-Code ein (2 Buchstaben, 2 Ziffern, 2 Buchstaben)."
      );
      return;
    }

    var dayNum = parseInt($("vp-day").value, 10);
    if (Number.isNaN(dayNum) || dayNum < 1 || dayNum > 31) {
      showValidationError(
        "consent-error",
        "q-vp-code",
        "Bitte gib beim Geburtstag einen gültigen Tag zwischen 01 und 31 ein."
      );
      return;
    }

    state.currentSession.einwilligung = 1;
    state.currentSession.vp_id = code;
    showScreen("screen-part-a");
  }

  // =========================================================================
  // SCREEN 2: TEIL A – VORAB-FRAGEBOGEN
  // =========================================================================
  function bindPartAConditionals() {
    var deutschRadios = document.querySelectorAll('input[name="deutsch_erstsprache"]');
    for (var i = 0; i < deutschRadios.length; i++) {
      deutschRadios[i].addEventListener("change", function () {
        var isNo = getRadioValue("deutsch_erstsprache") === "0";
        $("wrap-deutsch-niveau").hidden = !isNo;
        if (!isNo) {
          var sub = document.querySelectorAll('input[name="deutsch_niveau"]');
          for (var j = 0; j < sub.length; j++) sub[j].checked = false;
        }
      });
    }

    var musikAusbRadios = document.querySelectorAll('input[name="musik_ausbildung_jn"]');
    for (var k = 0; k < musikAusbRadios.length; k++) {
      musikAusbRadios[k].addEventListener("change", function () {
        var isYes = getRadioValue("musik_ausbildung_jn") === "1";
        $("wrap-musik-details").hidden = !isYes;
        if (!isYes) {
          $("input-musik-jahre").value = "";
          $("input-musik-stunden").value = "";
          $("wrap-musik-stunden").hidden = true;
          var activeRadios = document.querySelectorAll('input[name="musik_aktiv"]');
          for (var m = 0; m < activeRadios.length; m++) activeRadios[m].checked = false;
        }
      });
    }

    var musikAktivRadios = document.querySelectorAll('input[name="musik_aktiv"]');
    for (var n = 0; n < musikAktivRadios.length; n++) {
      musikAktivRadios[n].addEventListener("change", function () {
        var isYes = getRadioValue("musik_aktiv") === "1";
        $("wrap-musik-stunden").hidden = !isYes;
        if (!isYes) {
          $("input-musik-stunden").value = "";
        }
      });
    }
  }

  function handlePartANext() {
    clearValidationMarkers("screen-part-a", "part-a-error");

    var alter = parseInt($("input-alter").value, 10);
    if (Number.isNaN(alter) || alter < 18 || alter > 99) {
      showValidationError("part-a-error", "q-alter", "Bitte gib ein gültiges Alter (ab 18 Jahren) ein.");
      return;
    }

    var geschlecht = getRadioValue("geschlecht");
    if (!geschlecht) {
      showValidationError("part-a-error", "q-geschlecht", "Bitte wähle eine Angabe beim Geschlecht aus.");
      return;
    }

    var studienfach = $("input-studienfach").value.trim();
    var fachsemester = parseInt($("input-fachsemester").value, 10);
    if (!studienfach || Number.isNaN(fachsemester) || fachsemester < 1) {
      showValidationError("part-a-error", "q-studium", "Bitte gib dein Hauptstudienfach und Fachsemester ein.");
      return;
    }

    var deutschErst = getRadioValue("deutsch_erstsprache");
    if (deutschErst === null) {
      showValidationError("part-a-error", "q-deutsch", "Bitte gib an, ob Deutsch deine Erstsprache ist.");
      return;
    }
    var deutschNiveau = null;
    if (deutschErst === "0") {
      deutschNiveau = getRadioValue("deutsch_niveau");
      if (!deutschNiveau) {
        showValidationError("part-a-error", "q-deutsch", "Bitte schätze deine Deutschkenntnisse ein.");
        return;
      }
    }

    var hoeren = getRadioValue("hoerbeeintraechtigung");
    if (hoeren === null) {
      showValidationError("part-a-error", "q-hoeren", "Bitte beantworte Frage 5 zur Hörbeeinträchtigung.");
      return;
    }

    var sehen = getRadioValue("sehvermoegen_ok");
    if (sehen === null) {
      showValidationError("part-a-error", "q-sehen", "Bitte beantworte Frage 6 zum Sehvermögen.");
      return;
    }

    var wachheit = getRadioValue("wachheit");
    if (!wachheit) {
      showValidationError("part-a-error", "q-wachheit", "Bitte bewerte deine aktuelle Wachheit (1–7).");
      return;
    }

    var musikAusb = getRadioValue("musik_ausbildung_jn");
    if (musikAusb === null) {
      showValidationError("part-a-error", "q-musik-ausbildung", "Bitte beantworte Frage 8 zur musikalischen Ausbildung.");
      return;
    }

    var musikJahre = 0;
    var musikAktiv = 0;
    var musikStunden = 0;

    if (musikAusb === "1") {
      var rawJahre = parseFloat($("input-musik-jahre").value);
      if (Number.isNaN(rawJahre) || rawJahre < 0 || rawJahre > 80) {
        showValidationError("part-a-error", "q-musik-jahre", "Bitte gib die Gesamtjahre deiner musikalischen Ausbildung ein.");
        return;
      }
      musikJahre = rawJahre;

      var aktivVal = getRadioValue("musik_aktiv");
      if (aktivVal === null) {
        showValidationError("part-a-error", "q-musik-aktiv", "Bitte gib an, ob du derzeit noch aktiv musizierst.");
        return;
      }
      musikAktiv = parseInt(aktivVal, 10);

      if (musikAktiv === 1) {
        var rawStd = parseFloat($("input-musik-stunden").value);
        if (Number.isNaN(rawStd) || rawStd < 0 || rawStd > 80) {
          showValidationError("part-a-error", "q-musik-aktiv", "Bitte gib deine ungefähren Übungsstunden pro Woche ein.");
          return;
        }
        musikStunden = rawStd;
      }
    }

    var lernFreq = getRadioValue("lerngewohnheit_freq");
    if (!lernFreq) {
      showValidationError("part-a-error", "q-lern-freq", "Bitte beantworte Frage 11 (Häufigkeit Lernen mit Musik).");
      return;
    }

    var lernArt = getRadioValue("lerngewohnheit_art");
    if (!lernArt) {
      showValidationError("part-a-error", "q-lern-art", "Bitte beantworte Frage 12 (Musikart beim Lernen).");
      return;
    }

    var lernAbl = getRadioValue("lerngewohnheit_ablenkung");
    if (!lernAbl) {
      showValidationError("part-a-error", "q-lern-ablenkung", "Bitte beantworte Frage 13 (Ablenkbarkeit beim Lernen).");
      return;
    }

    var s = state.currentSession;
    s.alter = alter;
    s.geschlecht = geschlecht;
    s.studienfach = studienfach;
    s.fachsemester = fachsemester;
    s.deutsch_erstsprache = parseInt(deutschErst, 10);
    s.deutsch_niveau = deutschNiveau;
    s.hoerbeeintraechtigung = parseInt(hoeren, 10);
    s.sehvermoegen_ok = parseInt(sehen, 10);
    s.wachheit = parseInt(wachheit, 10);
    s.musik_ausbildung_jn = parseInt(musikAusb, 10);
    s.musik_jahre = musikJahre;
    s.musik_aktiv = musikAktiv;
    s.musik_stunden_woche = musikStunden;
    s.lerngewohnheit_freq = parseInt(lernFreq, 10);
    s.lerngewohnheit_art = lernArt;
    s.lerngewohnheit_ablenkung = parseInt(lernAbl, 10);

    showScreen("screen-instruction");
  }

  // =========================================================================
  // SCREEN 3 & 4: EXPERIMENTELLE PHASE (DRIFT-KOMPENSIERTES TIMING)
  // =========================================================================
  function clearExperimentTimers() {
    for (var i = 0; i < state.experimentTimerIds.length; i++) {
      clearTimeout(state.experimentTimerIds[i]);
    }
    state.experimentTimerIds = [];
  }

  function tryRequestFullscreen() {
    var el = document.documentElement;
    if (el && el.requestFullscreen) {
      try {
        var p = el.requestFullscreen();
        if (p && typeof p.catch === "function") p.catch(function () {});
      } catch (e) {
        // Fullscreen optional
      }
    }
  }

  function tryExitFullscreen() {
    if (document.fullscreenElement && document.exitFullscreen) {
      try {
        var p = document.exitFullscreen();
        if (p && typeof p.catch === "function") p.catch(function () {});
      } catch (e) {
        // Ignore
      }
    }
  }

  function runExperimentPhase() {
    AUDIO.unlockAudio();
    tryRequestFullscreen();

    clearExperimentTimers();
    state.tabLeaveCount = 0;
    state.experimentActive = true;

    var stimEl = $("experiment-stimulus");
    stimEl.className = "experiment-stimulus experiment-fixation";
    stimEl.textContent = "+";

    showScreen("screen-experiment");

    var tCfg = CFG.timing;
    var words = CFG.words;
    var startTs = performance.now();

    // Musik exakt bei t = 0 mit dem Fixationskreuz starten
    var audioRes = AUDIO.start(state.currentSession.bedingung);
    state.audioModus = audioRes.audio_modus;
    state.currentSession.audio_modus = audioRes.audio_modus;

    function scheduleAt(offsetMs, fn) {
      var delay = Math.max(0, offsetMs - (performance.now() - startTs));
      var id = setTimeout(fn, delay);
      state.experimentTimerIds.push(id);
    }

    var cursor = tCfg.leadInMs; // 5000 ms Vorlauf
    for (var i = 0; i < words.length; i++) {
      (function (wordText, onset) {
        scheduleAt(onset, function () {
          stimEl.className = "experiment-stimulus";
          stimEl.textContent = wordText;
        });
        scheduleAt(onset + tCfg.wordVisibleMs, function () {
          stimEl.textContent = "";
        });
      })(words[i], cursor);
      cursor += tCfg.wordVisibleMs + tCfg.isiBlankMs;
    }

    // Ende der Enkodierungsphase (exakt 35.000 ms)
    scheduleAt(cursor, function () {
      state.experimentActive = false;
      state.currentSession.enkodierung_dauer_ms = Math.round(performance.now() - startTs);
      state.currentSession.tab_verlassen_anzahl = state.tabLeaveCount;
      AUDIO.stopWithFade(tCfg.fadeOutMs);
      tryExitFullscreen();
      startTransitionScreen();
    });
  }

  // =========================================================================
  // SCREEN 5: ÜBERGANG (KOPFHÖRER ABSETZEN)
  // =========================================================================
  function startTransitionScreen() {
    if (state.transitionIntervalId !== null) {
      clearInterval(state.transitionIntervalId);
      state.transitionIntervalId = null;
    }

    showScreen("screen-transition");
    state.transitionStartTs = performance.now();
    var maxSec = Math.round(CFG.timing.transitionMaxMs / 1000);
    var countdownEl = $("transition-countdown-text");
    var progressEl = $("transition-progress-fill");
    if (progressEl) {
      progressEl.style.width = "100%";
    }
    countdownEl.textContent =
      "Der Abruf startet automatisch in " + maxSec + " Sekunden oder direkt per Klick.";

    state.transitionIntervalId = setInterval(function () {
      var elapsedMs = performance.now() - state.transitionStartTs;
      var remainingMs = Math.max(0, CFG.timing.transitionMaxMs - elapsedMs);
      var remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
      countdownEl.textContent =
        "Der Abruf startet automatisch in " + remainingSec + " Sekunden oder direkt per Klick.";
      if (progressEl) {
        progressEl.style.width = Math.max(0, (remainingMs / CFG.timing.transitionMaxMs) * 100) + "%";
      }
      if (elapsedMs >= CFG.timing.transitionMaxMs) {
        proceedToRecall();
      }
    }, 150);
  }

  function proceedToRecall() {
    if (state.transitionIntervalId !== null) {
      clearInterval(state.transitionIntervalId);
      state.transitionIntervalId = null;
    }
    var elapsedSec = (performance.now() - state.transitionStartTs) / 1000;
    state.currentSession.uebergang_sek = Math.round(elapsedSec * 10) / 10;
    startPartBRecall();
  }

  // =========================================================================
  // SCREEN 6: TEIL B – 15 EINZELNE TEXTFELDER (90 SEK.)
  // =========================================================================
  function buildRecallGrid() {
    var grid = $("recall-grid");
    grid.innerHTML = "";
    for (var i = 0; i < 15; i++) {
      var row = document.createElement("div");
      row.className = "recall-row";

      var num = document.createElement("span");
      num.className = "recall-num";
      num.textContent = (i + 1) + ".";

      var input = document.createElement("input");
      input.type = "text";
      input.id = "recall-word-" + i;
      input.className = "recall-input";
      input.placeholder = " ";
      input.setAttribute("spellcheck", "false");
      input.setAttribute("autocomplete", "off");
      input.setAttribute("autocorrect", "off");
      input.setAttribute("autocapitalize", "off");
      input.setAttribute("aria-label", "Wort " + (i + 1));

      (function (idx) {
        input.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter") {
            ev.preventDefault();
            var nextEl = $("recall-word-" + (idx + 1));
            if (nextEl && !nextEl.disabled) {
              nextEl.focus();
            }
          }
        });
      })(i);

      row.appendChild(num);
      row.appendChild(input);
      grid.appendChild(row);
    }
  }

  function formatMmSs(totalSeconds) {
    var sec = Math.max(0, Math.ceil(totalSeconds));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function startPartBRecall() {
    if (state.recallIntervalId !== null) {
      clearInterval(state.recallIntervalId);
      state.recallIntervalId = null;
    }

    state.recallEnded = false;
    state.recallStartTs = performance.now();

    var inputs = document.querySelectorAll(".recall-input");
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].value = "";
      inputs[i].disabled = false;
    }

    var finishBtn = $("btn-finish-recall");
    finishBtn.disabled = true;
    finishBtn.textContent = "Mir fällt nichts mehr ein (ab 30 Sek.)";
    $("recall-early-hint").textContent = "Bitte nutze die Zeit, um in Ruhe zu überlegen.";
    $("recall-timer-box").className = "timer-box";
    $("recall-timer-text").textContent = formatMmSs(CFG.timing.recallDurationMs / 1000);
    $("recall-progress-fill").className = "progress-fill";
    $("recall-progress-fill").style.width = "100%";

    showScreen("screen-part-b");

    var firstInput = $("recall-word-0");
    if (firstInput) firstInput.focus();

    state.recallIntervalId = setInterval(function () {
      var elapsedMs = performance.now() - state.recallStartTs;
      var totalMs = CFG.timing.recallDurationMs;
      var remainingMs = Math.max(0, totalMs - elapsedMs);

      $("recall-timer-text").textContent = formatMmSs(remainingMs / 1000);
      $("recall-progress-fill").style.width = Math.max(0, (remainingMs / totalMs) * 100) + "%";

      if (remainingMs <= 15000) {
        $("recall-timer-box").className = "timer-box timer-box--urgent";
        $("recall-progress-fill").className = "progress-fill progress-fill--urgent";
      }

      if (elapsedMs >= CFG.timing.earlyFinishEnableAfterMs && finishBtn.disabled) {
        finishBtn.disabled = false;
        finishBtn.textContent = "Mir fällt nichts mehr ein, weiter";
      }

      if (remainingMs <= 0) {
        finalizePartBRecall();
      }
    }, 200);
  }

  function finalizePartBRecall() {
    closeConfirmModal();
    if (state.recallEnded) return;

    state.recallEnded = true;
    if (state.recallIntervalId !== null) {
      clearInterval(state.recallIntervalId);
      state.recallIntervalId = null;
    }

    var rawWords = [];
    for (var i = 0; i < 15; i++) {
      var el = $("recall-word-" + i);
      if (el) {
        el.disabled = true;
        var val = el.value.trim();
        if (val) rawWords.push(val);
      }
    }

    var scored = SCORING.scoreRecall(rawWords, CFG.words);
    var abrufSec = Math.round(((performance.now() - state.recallStartTs) / 1000) * 10) / 10;

    var s = state.currentSession;
    s.raw_words_array = rawWords;
    s.woerter_roh = rawWords.join(" | ");
    s.woerter_korrekt = scored.woerter_korrekt;
    s.intrusionen = scored.intrusionen;
    s.perseverationen = scored.perseverationen;
    s.abruf_dauer_sek = Math.min(CFG.timing.recallDurationMs / 1000, abrufSec);

    preparePartC();
    showScreen("screen-part-c");
  }

  function finishPartBRecall(isEarlyClick) {
    if (state.recallEnded) return;

    if (isEarlyClick) {
      openConfirmModal({
        title: "Eingabe beenden?",
        message:
          "Bist du sicher, dass du die Eingabe beenden möchtest? Du kannst danach keine weiteren Wörter mehr eintragen.",
        confirmLabel: "Eingabe beenden",
        danger: false,
        onConfirm: finalizePartBRecall
      });
      return;
    }

    finalizePartBRecall();
  }

  // =========================================================================
  // SCREEN 7: TEIL C – NACHBEFRAGUNG
  // =========================================================================
  function bindPartCConditionals() {
    var stoerungRadios = document.querySelectorAll('input[name="stoerung_jn"]');
    for (var i = 0; i < stoerungRadios.length; i++) {
      stoerungRadios[i].addEventListener("change", function () {
        var isYes = getRadioValue("stoerung_jn") === "1";
        $("wrap-stoerung-text").hidden = !isYes;
        if (!isYes) {
          $("input-stoerung-text").value = "";
        }
      });
    }
  }

  function preparePartC() {
    var isMusic = state.currentSession.bedingung !== "Stille";
    $("wrap-part-c2").hidden = !isMusic;
    clearValidationMarkers("screen-part-c", "part-c-error");
  }

  function handlePartCSubmit() {
    clearValidationMarkers("screen-part-c", "part-c-error");

    var schw = getRadioValue("aufgabe_schwierigkeit");
    if (!schw) {
      showValidationError("part-c-error", "q-aufgabe-schwierigkeit", "Bitte bewerte die Schwierigkeit der Aufgabe.");
      return;
    }

    var konz = getRadioValue("konzentration_task");
    if (!konz) {
      showValidationError("part-c-error", "q-konzentration-task", "Bitte bewerte deine Konzentration während der Aufgabe.");
      return;
    }

    var strat = getRadioValue("strategie");
    if (!strat) {
      showValidationError("part-c-error", "q-strategie", "Bitte wähle eine Angabe zur Merkstrategie.");
      return;
    }

    var stoerungJn = getRadioValue("stoerung_jn");
    if (stoerungJn === null) {
      showValidationError("part-c-error", "q-stoerung", "Bitte gib an, ob es äußere Störungen gab.");
      return;
    }
    var stoerungText = null;
    if (stoerungJn === "1") {
      stoerungText = $("input-stoerung-text").value.trim();
      if (!stoerungText) {
        showValidationError("part-c-error", "q-stoerung", "Bitte beschreibe kurz die aufgetretene Störung.");
        return;
      }
    }

    var isMusic = state.currentSession.bedingung !== "Stille";
    var vertrautheit = null;
    var songBekannt = null;
    var gefallen = null;
    var ablenkungMusik = null;
    var checkGesang = null;

    if (isMusic) {
      vertrautheit = getRadioValue("vertrautheit");
      if (!vertrautheit) {
        showValidationError("part-c-error", "q-vertrautheit", "Bitte bewerte die Vertrautheit des Musikstücks.");
        return;
      }
      songBekannt = getRadioValue("song_bekannt");
      if (!songBekannt) {
        showValidationError("part-c-error", "q-song-bekannt", "Bitte gib an, ob du das Musikstück bereits kanntest.");
        return;
      }
      gefallen = getRadioValue("gefallen");
      if (!gefallen) {
        showValidationError("part-c-error", "q-gefallen", "Bitte bewerte, wie gut dir das Musikstück gefallen hat.");
        return;
      }
      ablenkungMusik = getRadioValue("ablenkung_musik");
      if (!ablenkungMusik) {
        showValidationError("part-c-error", "q-ablenkung-musik", "Bitte bewerte, wie stark dich die Musik abgelenkt hat.");
        return;
      }
      checkGesang = getRadioValue("check_gesang");
      if (checkGesang === null) {
        showValidationError("part-c-error", "q-check-gesang", "Bitte gib an, ob du Gesang/Liedtext wahrgenommen hast.");
        return;
      }
    }

    var s = state.currentSession;
    s.aufgabe_schwierigkeit = parseInt(schw, 10);
    s.konzentration_task = parseInt(konz, 10);
    s.strategie = strat;
    s.stoerung_jn = parseInt(stoerungJn, 10);
    s.stoerung_text = stoerungText;

    s.vertrautheit = isMusic ? parseInt(vertrautheit, 10) : null;
    s.song_bekannt = isMusic ? songBekannt : null;
    s.gefallen = isMusic ? parseInt(gefallen, 10) : null;
    s.ablenkung_musik = isMusic ? parseInt(ablenkungMusik, 10) : null;
    s.check_gesang = isMusic ? parseInt(checkGesang, 10) : null;

    // Transparente Hinweise für spätere Datenbereinigung vormerken (ohne automatischen Ausschluss)
    var hinweise = [];
    if (s.hoerbeeintraechtigung === 1) hinweise.push("Hoerbeeintraechtigung_angegeben");
    if (s.sehvermoegen_ok === 0) hinweise.push("Sehvermoegen_eingeschraenkt");
    if (s.song_bekannt === "ja") hinweise.push("Song_bekannt");
    if (s.stoerung_jn === 1) hinweise.push("Stoerung_gemeldet");
    if (hinweise.length > 0) {
      s.ausschluss_grund = "Pruefen: " + hinweise.join("; ");
    }

    var sessions = loadSessions();
    sessions.push(s);
    saveSessions(sessions);

    $("debrief-vp-id").textContent = s.vp_id;
    $("debrief-condition").textContent =
      s.bedingung === "Stille"
        ? "Stille"
        : s.bedingung === "Instrumental"
        ? "Instrumentalmusik"
        : "Vokalmusik (mit Gesang)";

    showScreen("screen-debrief");
  }

  // =========================================================================
  // MODALS: PIN & BESTÄTIGUNG
  // =========================================================================
  function openPinModal(onSuccess) {
    state.pinSuccessCallback = typeof onSuccess === "function" ? onSuccess : null;
    var input = $("input-pin-code");
    var err = $("pin-error-text");
    input.value = "";
    err.hidden = true;
    err.textContent = "";
    $("modal-pin").hidden = false;
    input.focus();
  }

  function closePinModal() {
    $("modal-pin").hidden = true;
    state.pinSuccessCallback = null;
  }

  function submitPinModal() {
    var input = $("input-pin-code");
    var err = $("pin-error-text");
    if (input.value.trim() !== String(CFG.adminPin)) {
      err.textContent = "Falsche PIN. Bitte erneut versuchen.";
      err.hidden = false;
      input.focus();
      input.select();
      return;
    }
    var cb = state.pinSuccessCallback;
    closePinModal();
    if (cb) cb();
  }

  function openConfirmModal(opts) {
    state.confirmCallback = opts && typeof opts.onConfirm === "function" ? opts.onConfirm : null;
    $("confirm-modal-title").textContent = (opts && opts.title) || "Bestätigung";
    $("confirm-modal-message").textContent = (opts && opts.message) || "";
    var okBtn = $("btn-confirm-ok");
    okBtn.textContent = (opts && opts.confirmLabel) || "Bestätigen";
    okBtn.className = opts && opts.danger ? "btn btn--danger" : "btn btn--primary";
    $("modal-confirm").hidden = false;
    $("btn-confirm-cancel").focus();
  }

  function closeConfirmModal() {
    $("modal-confirm").hidden = true;
    state.confirmCallback = null;
  }

  function showAdminStatus(kind, message) {
    var banner = $("admin-status-banner");
    if (!banner) return;
    banner.className = "banner banner--" + kind;
    banner.textContent = message;
    banner.hidden = false;
  }

  function clearAdminStatus() {
    var banner = $("admin-status-banner");
    if (!banner) return;
    banner.hidden = true;
    banner.textContent = "";
  }

  // =========================================================================
  // SCREEN 8 & 9: DEBRIEFING, ADMIN-DASHBOARD & SCORING-REVIEW
  // =========================================================================
  function renderAdminDashboard() {
    var sessions = loadSessions();
    var kept = sessions.filter(function (s) { return Number(s.ausschluss) !== 1; });
    var countStille = kept.filter(function (s) { return s.bedingung === "Stille"; }).length;
    var countInstr = kept.filter(function (s) { return s.bedingung === "Instrumental"; }).length;
    var countVokal = kept.filter(function (s) { return s.bedingung === "Vokal"; }).length;

    $("kpi-total").textContent = String(kept.length);
    $("kpi-stille").textContent = String(countStille);
    $("kpi-instrumental").textContent = String(countInstr);
    $("kpi-vokal").textContent = String(countVokal);

    var tbody = $("admin-table-body");
    tbody.innerHTML = "";

    if (sessions.length === 0) {
      var emptyTr = document.createElement("tr");
      emptyTr.innerHTML = '<td colspan="9" class="muted">Noch keine Datensätze gespeichert.</td>';
      tbody.appendChild(emptyTr);
      return;
    }

    for (var i = 0; i < sessions.length; i++) {
      var s = sessions[i];
      var tr = document.createElement("tr");

      var statusBadge = "";
      if (Number(s.ausschluss) === 1) {
        statusBadge = '<span class="badge badge--danger">Ausgeschlossen</span>';
      } else if (s.ausschluss_grund && s.ausschluss_grund.indexOf("Pruefen:") === 0) {
        statusBadge = '<span class="badge badge--warn">Prüfen</span>';
      } else {
        statusBadge = '<span class="badge badge--ok">Behalten</span>';
      }

      tr.innerHTML =
        "<td>" + escapeHtml(s.datum) + "</td>" +
        "<td><strong>" + escapeHtml(s.vp_id) + "</strong></td>" +
        "<td>" + escapeHtml(s.vl) + "</td>" +
        "<td>" + escapeHtml(s.bedingung) + "</td>" +
        '<td class="num-col">' + escapeHtml(String(s.woerter_korrekt)) + " / 15</td>" +
        '<td class="num-col">' + escapeHtml(String(s.intrusionen)) + "</td>" +
        '<td class="num-col">' + escapeHtml(String(s.perseverationen)) + "</td>" +
        "<td>" + statusBadge + "</td>" +
        '<td><button type="button" class="btn btn--secondary btn--sm" data-review-idx="' + i + '">Prüfen</button></td>';

      tbody.appendChild(tr);
    }

    var reviewBtns = tbody.querySelectorAll("[data-review-idx]");
    for (var b = 0; b < reviewBtns.length; b++) {
      reviewBtns[b].addEventListener("click", function (ev) {
        var idx = parseInt(ev.currentTarget.getAttribute("data-review-idx"), 10);
        openReviewModal(idx);
      });
    }
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function openReviewModal(idx) {
    var sessions = loadSessions();
    var s = sessions[idx];
    if (!s) return;

    state.editingSessionIndex = idx;
    $("modal-vp-id").textContent = s.vp_id + " (" + s.bedingung + ")";
    $("modal-meta-info").textContent =
      "Datum: " + s.datum + " · VL: " + s.vl + " · Audio-Modus: " + (s.audio_modus || "unbekannt") +
      " · Enkodierung: " + (s.enkodierung_dauer_ms || "?") + " ms";

    var rawArr = Array.isArray(s.raw_words_array)
      ? s.raw_words_array
      : (s.woerter_roh ? s.woerter_roh.split(" | ") : []);
    var scored = SCORING.scoreRecall(rawArr, CFG.words);

    var detailsEl = $("modal-word-details");
    detailsEl.innerHTML = "";
    if (scored.details.length === 0) {
      detailsEl.innerHTML = '<p class="muted">Keine Wörter eingegeben.</p>';
    } else {
      for (var i = 0; i < scored.details.length; i++) {
        var d = scored.details[i];
        var badgeClass = "badge--neutral";
        var label = d.status;
        if (d.status === "korrekt") {
          badgeClass = "badge--ok";
          label = "korrekt (+1) → " + d.matchedTarget;
        } else if (d.status === "pruefen") {
          badgeClass = "badge--warn";
          label = "prüfen (+1?) → " + d.matchedTarget;
        } else if (d.status === "perseveration") {
          badgeClass = "badge--neutral";
          label = "Perseveration (0) → " + d.matchedTarget;
        } else if (d.status === "intrusion") {
          badgeClass = "badge--danger";
          label = "Intrusion (0)";
        }

        var row = document.createElement("div");
        row.className = "review-row";
        row.innerHTML =
          "<span><strong>" + escapeHtml(d.input) + "</strong></span>" +
          '<span class="badge ' + badgeClass + '">' + escapeHtml(label) + "</span>";
        detailsEl.appendChild(row);
      }
    }

    $("modal-korrekt").value = String(s.woerter_korrekt);
    $("modal-intrusionen").value = String(s.intrusionen);
    $("modal-perseverationen").value = String(s.perseverationen);
    $("modal-ausschluss").value = String(Number(s.ausschluss) === 1 ? 1 : 0);
    $("modal-ausschluss-grund").value = s.ausschluss_grund || "";

    $("modal-review").hidden = false;
  }

  function closeReviewModal() {
    $("modal-review").hidden = true;
    state.editingSessionIndex = -1;
  }

  function saveReviewModal() {
    var idx = state.editingSessionIndex;
    var sessions = loadSessions();
    if (!sessions[idx]) return;

    var korr = parseInt($("modal-korrekt").value, 10);
    var intr = parseInt($("modal-intrusionen").value, 10);
    var pers = parseInt($("modal-perseverationen").value, 10);

    sessions[idx].woerter_korrekt = Number.isNaN(korr) ? 0 : Math.max(0, Math.min(15, korr));
    sessions[idx].intrusionen = Number.isNaN(intr) ? 0 : Math.max(0, intr);
    sessions[idx].perseverationen = Number.isNaN(pers) ? 0 : Math.max(0, pers);
    sessions[idx].ausschluss = parseInt($("modal-ausschluss").value, 10) === 1 ? 1 : 0;
    var grund = $("modal-ausschluss-grund").value.trim();
    sessions[idx].ausschluss_grund = grund || null;

    saveSessions(sessions);
    closeReviewModal();
    renderAdminDashboard();
    showAdminStatus("success", "Änderungen an Datensatz " + sessions[idx].vp_id + " gespeichert.");
  }

  function deleteReviewSession() {
    var idx = state.editingSessionIndex;
    var sessions = loadSessions();
    if (!sessions[idx]) return;
    var vpId = sessions[idx].vp_id;

    openConfirmModal({
      title: "Datensatz löschen?",
      message: "Datensatz " + vpId + " wirklich unwiderruflich löschen?",
      confirmLabel: "Unwiderruflich löschen",
      danger: true,
      onConfirm: function () {
        var latest = loadSessions();
        if (!latest[idx]) return;
        latest.splice(idx, 1);
        saveSessions(latest);
        closeReviewModal();
        renderAdminDashboard();
        showAdminStatus("info", "Datensatz " + vpId + " wurde gelöscht.");
      }
    });
  }

  function downloadTextFile(filename, content, mimeType) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function handleExportCsv() {
    var sessions = loadSessions();
    if (sessions.length === 0) {
      showAdminStatus("warn", "Es sind noch keine Datensätze für den Export vorhanden.");
      return;
    }
    var csv = SCORING.toCsv(sessions);
    downloadTextFile("rohdaten_musik_ag.csv", csv, "text/csv;charset=utf-8");
    showAdminStatus("success", "CSV-Datei (rohdaten_musik_ag.csv) mit " + sessions.length + " Datensätzen exportiert.");
  }

  function handleExportJson() {
    var sessions = loadSessions();
    var json = JSON.stringify(sessions, null, 2);
    downloadTextFile("backup_musik_ag_" + todayIso() + ".json", json, "application/json;charset=utf-8");
    showAdminStatus("success", "JSON-Backup mit " + sessions.length + " Datensätzen gespeichert.");
  }

  function handleImportJsonFile(ev) {
    var file = ev.target.files && ev.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var imported = JSON.parse(String(reader.result));
        if (!Array.isArray(imported)) {
          showAdminStatus("error", "Ungültiges JSON-Format (Array erwartet).");
          return;
        }
        var current = loadSessions();
        var existingIds = {};
        for (var i = 0; i < current.length; i++) {
          if (current[i].id) existingIds[current[i].id] = true;
        }
        var added = 0;
        for (var j = 0; j < imported.length; j++) {
          var item = imported[j];
          if (item && item.vp_id) {
            if (item.id && existingIds[item.id]) continue;
            current.push(item);
            if (item.id) existingIds[item.id] = true;
            added += 1;
          }
        }
        saveSessions(current);
        renderAdminDashboard();
        showAdminStatus("success", added + " neue Datensätze erfolgreich zusammengeführt.");
      } catch (e) {
        showAdminStatus("error", "Fehler beim Lesen der JSON-Datei.");
      }
      ev.target.value = "";
    };
    reader.readAsText(file, "utf-8");
  }

  // =========================================================================
  // INITIALISIERUNG & EVENT-BINDINGS
  // =========================================================================
  function bindSegmentedEvents() {
    var vlGroup = $("vl-segmented");
    if (vlGroup) {
      vlGroup.addEventListener("click", function (ev) {
        var btn = ev.target.closest(".segmented__btn");
        if (!btn) return;
        var val = btn.getAttribute("data-value");
        $("vl-select").value = val;
        renderVlSetup(false);
      });
    }

    var condGroup = $("condition-segmented");
    if (condGroup) {
      condGroup.addEventListener("click", function (ev) {
        var btn = ev.target.closest(".segmented__btn");
        if (!btn) return;
        var val = btn.getAttribute("data-value");
        $("condition-select").value = val;
        syncSegmentedGroup("condition-segmented", val);
        $("condition-auto-hint").textContent = "Manuell ausgewählt: " + val + ".";
      });
    }
  }

  function bindVpCodeEvents() {
    var motherEl = $("vp-mother");
    var dayEl = $("vp-day");
    var ownEl = $("vp-own");

    motherEl.addEventListener("input", function () {
      updateVpCodePreview();
      if (document.activeElement === motherEl && motherEl.value.length === 2) {
        dayEl.focus();
      }
    });

    dayEl.addEventListener("input", function () {
      updateVpCodePreview();
      if (document.activeElement === dayEl && dayEl.value.length === 2) {
        ownEl.focus();
      }
    });

    ownEl.addEventListener("input", updateVpCodePreview);

    dayEl.addEventListener("keydown", function (ev) {
      if (ev.key === "Backspace" && dayEl.value.length === 0) {
        motherEl.focus();
      }
    });

    ownEl.addEventListener("keydown", function (ev) {
      if (ev.key === "Backspace" && ownEl.value.length === 0) {
        dayEl.focus();
      }
    });
  }

  function bindModalEvents() {
    // Review modal
    $("btn-modal-close").addEventListener("click", closeReviewModal);
    $("btn-modal-save").addEventListener("click", saveReviewModal);
    $("btn-modal-delete").addEventListener("click", deleteReviewSession);
    $("modal-review").addEventListener("click", function (ev) {
      if (ev.target === $("modal-review")) closeReviewModal();
    });

    // PIN modal
    $("btn-pin-cancel").addEventListener("click", closePinModal);
    $("btn-pin-confirm").addEventListener("click", submitPinModal);
    $("input-pin-code").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        submitPinModal();
      }
    });
    $("modal-pin").addEventListener("click", function (ev) {
      if (ev.target === $("modal-pin")) closePinModal();
    });

    // Confirm modal
    $("btn-confirm-cancel").addEventListener("click", closeConfirmModal);
    $("btn-confirm-ok").addEventListener("click", function () {
      var cb = state.confirmCallback;
      closeConfirmModal();
      if (cb) cb();
    });
    $("modal-confirm").addEventListener("click", function (ev) {
      if (ev.target === $("modal-confirm")) closeConfirmModal();
    });

    // Global Escape handler for open modals
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape") return;
      if (!$("modal-confirm").hidden) {
        closeConfirmModal();
      } else if (!$("modal-pin").hidden) {
        closePinModal();
      } else if (!$("modal-review").hidden) {
        closeReviewModal();
      }
    });
  }

  function initApp() {
    AUDIO.init();
    AUDIO.onStatusChange(updateAudioStatusBanner);
    registerServiceWorker();

    buildRecallGrid();
    bindPartAConditionals();
    bindPartCConditionals();
    bindSegmentedEvents();
    bindVpCodeEvents();
    bindModalEvents();

    $("vl-select").value = getSavedVl();
    $("vl-select").addEventListener("change", function () {
      renderVlSetup(false);
    });
    $("condition-select").addEventListener("change", function () {
      var val = $("condition-select").value;
      syncSegmentedGroup("condition-segmented", val);
      $("condition-auto-hint").textContent = "Manuell ausgewählt: " + val + ".";
    });
    $("btn-random-condition").addEventListener("click", pickBalancedRandomCondition);

    $("btn-pick-instrumental").addEventListener("click", function () {
      $("input-pick-instrumental").click();
    });
    $("input-pick-instrumental").addEventListener("change", function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (file) {
        AUDIO.loadLocalFile("Instrumental", file);
      }
    });

    $("btn-pick-vokal").addEventListener("click", function () {
      $("input-pick-vokal").click();
    });
    $("input-pick-vokal").addEventListener("change", function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (file) {
        AUDIO.loadLocalFile("Vokal", file);
      }
    });

    $("btn-cal-instrumental").addEventListener("click", function () {
      AUDIO.toggleCalibration("Instrumental");
      updateAudioStatusBanner();
    });

    $("btn-cal-vokal").addEventListener("click", function () {
      AUDIO.toggleCalibration("Vokal");
      updateAudioStatusBanner();
    });

    try {
      $("input-cal-volume").value = localStorage.getItem(CAL_VOLUME_STORAGE_KEY) || "";
    } catch (e) {
      // Ignore storage error
    }
    $("input-cal-volume").addEventListener("input", function () {
      try {
        localStorage.setItem(CAL_VOLUME_STORAGE_KEY, $("input-cal-volume").value);
      } catch (e) {
        // Ignore storage error
      }
    });

    $("btn-start-session").addEventListener("click", startSessionFromSetup);

    $("btn-open-admin").addEventListener("click", function () {
      openPinModal(function () {
        AUDIO.stopImmediate();
        clearAdminStatus();
        renderAdminDashboard();
        showScreen("screen-admin");
      });
    });

    // Consent & VP-Code
    $("btn-consent-next").addEventListener("click", handleConsentNext);

    // Part A
    $("btn-part-a-next").addEventListener("click", handlePartANext);

    // Instruction -> Experiment
    $("btn-start-experiment").addEventListener("click", runExperimentPhase);

    // Transition -> Part B
    $("btn-start-recall").addEventListener("click", proceedToRecall);

    // Part B early finish
    $("btn-finish-recall").addEventListener("click", function () {
      finishPartBRecall(true);
    });

    // Part C submit
    $("btn-part-c-submit").addEventListener("click", handlePartCSubmit);

    // Debrief -> VL Setup
    $("btn-debrief-to-setup").addEventListener("click", function () {
      openPinModal(function () {
        renderVlSetup(true);
        showScreen("screen-vl-setup");
      });
    });

    // Admin actions
    $("btn-admin-back").addEventListener("click", function () {
      renderVlSetup(true);
      showScreen("screen-vl-setup");
    });
    $("btn-export-csv").addEventListener("click", handleExportCsv);
    $("btn-export-json").addEventListener("click", handleExportJson);
    $("btn-import-json").addEventListener("click", function () {
      $("input-import-json").click();
    });
    $("input-import-json").addEventListener("change", handleImportJsonFile);

    // Tab-Wechsel während Enkodierung protokollieren
    document.addEventListener("visibilitychange", function () {
      if (state.experimentActive && document.hidden) {
        state.tabLeaveCount += 1;
      }
    });

    renderVlSetup(true);
    showScreen("screen-vl-setup");
  }

  document.addEventListener("DOMContentLoaded", initApp);
})();
