/**
 * Zentrale Studienkonfiguration (Offline-WebApp)
 *
 * Hinweis: Hier können die 15 VLMT-Wörter sowie die Pfade zu den beiden
 * Musikdateien (Instrumental / Vokal) direkt angepasst werden.
 * Es ist kein Build-Schritt notwendig.
 */
window.STUDY_CONFIG = {
  studyTitle: "Einfluss von Hintergrundmusik auf das verbale Arbeitsgedächtnis",
  institution: "Institut für Psychologie – Universität Innsbruck (LV 720413)",
  adminPin: "7204",

  // Auf false setzen, sobald die finalen 15 VLMT-Substantive eingetragen wurden.
  // Hinweis erscheint ausschließlich im Versuchsleiter-Setup, niemals für Teilnehmende.
  isPlaceholderWords: true,

  // 15 deutsche Substantive (Platzhalter – durch finale VLMT-Wortliste ersetzen)
  words: [
    "Apfel",
    "Brücke",
    "Fenster",
    "Stuhl",
    "Wolke",
    "Kerze",
    "Hammer",
    "Gitarre",
    "Spiegel",
    "Koffer",
    "Insel",
    "Mantel",
    "Treppe",
    "Bleistift",
    "Fahrrad"
  ],

  timing: {
    leadInMs: 5000,               // 5,0 Sek. Fixationskreuz + Musikstart
    wordVisibleMs: 1500,          // 1,5 Sek. Wort sichtbar
    isiBlankMs: 500,              // 0,5 Sek. leere weiße Pause (2,0 Sek. SOA; gesamt 35,0 Sek.)
    fadeOutMs: 300,               // 0,3 Sek. sanfter Fade-out nach Wort 15
    transitionMaxMs: 8000,        // max. 8,0 Sek. zum Kopfhörer-Absetzen vor automatischem Abruf-Start
    recallDurationMs: 90000,      // 90,0 Sek. freie Reproduktion
    earlyFinishEnableAfterMs: 30000 // Button "Mir fällt nichts mehr ein" erst nach 30 Sek. aktiv
  },

  audio: {
    instrumental: "audio/instrumental.mp3",
    vokal: "audio/vokal.mp3",
    // Eingebauter Web-Audio-Testton als Platzhalter, solange die MP3-Dateien fehlen
    allowSynthFallback: true
  },

  vlOptions: ["VL1", "VL2", "VL3", "VL4"],

  // Stratifizierte Blockrandomisierung (N = 36, seed = 20261201, exakt wie in Codebook_und_Randomisierung.md)
  randomization: {
    VL1: [
      "Instrumental", "Vokal", "Stille",
      "Instrumental", "Vokal", "Stille",
      "Instrumental", "Stille", "Vokal"
    ],
    VL2: [
      "Instrumental", "Vokal", "Stille",
      "Instrumental", "Vokal", "Stille",
      "Instrumental", "Vokal", "Stille"
    ],
    VL3: [
      "Stille", "Instrumental", "Stille",
      "Instrumental", "Vokal", "Vokal",
      "Stille", "Vokal", "Instrumental"
    ],
    VL4: [
      "Stille", "Instrumental", "Vokal",
      "Stille", "Vokal", "Vokal",
      "Instrumental", "Instrumental", "Stille"
    ],
    reserve: [
      "Vokal", "Instrumental", "Vokal",
      "Stille", "Stille", "Instrumental"
    ]
  }
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = window.STUDY_CONFIG;
}
