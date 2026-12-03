"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const CONFIG = require("../config.js");
const SCORING = require("../scoring.js");
const AUDIO = require("../audio_engine.js");

/**
 * Einfacher RFC-4180-CSV-Parser für Export-Prüfungen (inkl. Anführungszeichen & Newlines).
 */
function parseCsv(csvText) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\r") {
      // ignore CR
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// ===========================================================================
// 1. STUDIENKONFIGURATION (config.js)
// ===========================================================================
test("Config: exakt 15 eindeutige finale VLMT-Substantive ohne Platzhalter-Flag", () => {
  assert.equal(CONFIG.isPlaceholderWords, false);
  assert.equal(Array.isArray(CONFIG.words), true);
  assert.equal(CONFIG.words.length, 15);

  const normalized = CONFIG.words.map((w) => SCORING.normalizeWord(w));
  for (const w of normalized) {
    assert.ok(w.length >= 3, `Wort zu kurz oder leer: "${w}"`);
  }
  assert.equal(new Set(normalized).size, 15, "Wortliste enthält Duplikate");
});

test("Config: keine der 15 VLMT-Zielwörter kollidieren im Fuzzy-Matching miteinander", () => {
  for (let i = 0; i < CONFIG.words.length; i++) {
    for (let j = i + 1; j < CONFIG.words.length; j++) {
      const a = SCORING.normalizeWord(CONFIG.words[i]);
      const b = SCORING.normalizeWord(CONFIG.words[j]);
      assert.equal(
        SCORING.isFuzzyCandidate(a, b),
        false,
        `Fuzzy-Kollision zwischen "${CONFIG.words[i]}" und "${CONFIG.words[j]}"`
      );
    }
  }
});

test("Config: Bedingungen, Versuchsleitungen und Timing stimmen mit Studienprotokoll überein", () => {
  assert.deepEqual(CONFIG.conditions, ["Stille", "Instrumental", "Vokal"]);
  assert.deepEqual(CONFIG.vlOptions, ["Martin", "Julius", "Lillie", "Sirka"]);

  const t = CONFIG.timing;
  const totalEncodingMs = t.leadInMs + CONFIG.words.length * (t.wordVisibleMs + t.isiBlankMs);
  assert.equal(totalEncodingMs, 35000, "Enkodierungsphase muss exakt 35.000 ms dauern");
  assert.equal(t.transitionMaxMs, 8000);
  assert.equal(t.recallDurationMs, 90000);
  assert.ok(t.earlyFinishEnableAfterMs > 0 && t.earlyFinishEnableAfterMs < t.recallDurationMs);
  assert.ok(t.fadeOutMs > 0 && t.fadeOutMs <= 1000);
});

// ===========================================================================
// 2. NORMALISIERUNG & LEVENSHTEIN (scoring.js)
// ===========================================================================
test("Scoring-Helfer: normalizeWord, foldGerman und levenshtein", () => {
  assert.equal(SCORING.normalizeWord("  Zitrone  "), "zitrone");
  assert.equal(SCORING.normalizeWord("  Großer   Tisch\t"), "großer tisch");
  assert.equal(SCORING.normalizeWord(null), "");
  assert.equal(SCORING.normalizeWord(undefined), "");

  assert.equal(SCORING.foldGerman("Äpfel Öl Übung Straße"), "aepfel oel uebung strasse");

  assert.equal(SCORING.levenshtein("tisch", "tisch"), 0);
  assert.equal(SCORING.levenshtein("", "abc"), 3);
  assert.equal(SCORING.levenshtein("hamer", "hammer"), 1);
  assert.equal(SCORING.levenshtein("spigel", "spiegel"), 1);
  assert.equal(SCORING.levenshtein("zitrone", "zitronee"), 1);
});

// ===========================================================================
// 3. VLMT-SCORING (scoreRecall)
// ===========================================================================
test("scoreRecall: perfekter Abruf aller 15 Zielwörter", () => {
  const res = SCORING.scoreRecall(CONFIG.words, CONFIG.words);
  assert.equal(res.woerter_korrekt, 15);
  assert.equal(res.intrusionen, 0);
  assert.equal(res.perseverationen, 0);
  assert.equal(res.details.length, 15);
  assert.ok(res.details.every((d) => d.status === "korrekt" && d.points === 1));
});

test("scoreRecall: ignoriert Groß-/Kleinschreibung, Leerzeichen und leere Felder", () => {
  const res = SCORING.scoreRecall(
    ["  tisch ", "", "   ", "WOLKE", null, "Hammer"],
    CONFIG.words
  );
  assert.equal(res.woerter_korrekt, 3);
  assert.equal(res.intrusionen, 0);
  assert.equal(res.perseverationen, 0);
  assert.equal(res.details.length, 3);
});

test("scoreRecall: erkennt Singular/Plural-Beugung und Tippfehler als 'pruefen' (+1)", () => {
  const res = SCORING.scoreRecall(
    ["Tische", "Wolken", "Hamer", "Zitronen", "Spigel"],
    CONFIG.words
  );
  assert.equal(res.woerter_korrekt, 5);
  assert.equal(res.intrusionen, 0);
  assert.equal(res.perseverationen, 0);
  assert.deepEqual(
    res.details.map((d) => [d.matchedTarget, d.status, d.points]),
    [
      ["Tisch", "pruefen", 1],
      ["Wolke", "pruefen", 1],
      ["Hammer", "pruefen", 1],
      ["Zitrone", "pruefen", 1],
      ["Spiegel", "pruefen", 1]
    ]
  );
});

test("scoreRecall: zählt exakte und fuzzy Doppelnennungen als Perseverationen (0 Punkte)", () => {
  const res = SCORING.scoreRecall(
    ["Tisch", "tisch", "Tische", "Wolke", "Wolken"],
    CONFIG.words
  );
  assert.equal(res.woerter_korrekt, 2);
  assert.equal(res.perseverationen, 3);
  assert.equal(res.intrusionen, 0);
  assert.deepEqual(
    res.details.map((d) => d.status),
    ["korrekt", "perseveration", "perseveration", "korrekt", "perseveration"]
  );
});

test("scoreRecall: zählt nicht-enthaltene Wörter als Intrusionen (0 Punkte)", () => {
  const res = SCORING.scoreRecall(
    ["Hund", "Auto", "Banane", "Brief"],
    CONFIG.words
  );
  assert.equal(res.woerter_korrekt, 1);
  assert.equal(res.intrusionen, 3);
  assert.equal(res.perseverationen, 0);
  assert.equal(res.details[0].status, "intrusion");
  assert.equal(res.details[0].matchedTarget, null);
  assert.equal(res.details[3].status, "korrekt");
});

test("scoreRecall: realistisches gemischtes VP-Antwortprofil", () => {
  const res = SCORING.scoreRecall(
    [
      "Tisch",
      "wolke",
      "Banane",      // Intrusion
      "Tische",      // Perseveration von Tisch
      "Hamer",       // Fuzzy -> Hammer (pruefen)
      "Anker",
      "Pfeife",
      "Katze",       // Intrusion
      "anker"        // Perseveration von Anker
    ],
    CONFIG.words
  );
  assert.equal(res.woerter_korrekt, 5);
  assert.equal(res.intrusionen, 2);
  assert.equal(res.perseverationen, 2);
});

// ===========================================================================
// 4. CSV-EXPORT & R-CODEBOOK-TREUE (scoring.js)
// ===========================================================================
test("CSV_COLUMNS: enthält exakt die 36 Pflichtspalten aus Codebook_und_Randomisierung.md plus 6 Metadaten-Spalten", () => {
  const expectedCodebook36 = [
    "vp_id", "datum", "vl", "bedingung", "einwilligung",
    "woerter_korrekt", "intrusionen", "perseverationen",
    "alter", "geschlecht", "studienfach", "fachsemester",
    "deutsch_erstsprache", "deutsch_niveau", "hoerbeeintraechtigung",
    "sehvermoegen_ok", "wachheit", "musik_ausbildung_jn", "musik_jahre",
    "musik_aktiv", "musik_stunden_woche", "lerngewohnheit_freq",
    "lerngewohnheit_art", "lerngewohnheit_ablenkung", "aufgabe_schwierigkeit",
    "konzentration_task", "strategie", "stoerung_jn", "stoerung_text",
    "vertrautheit", "song_bekannt", "gefallen", "ablenkung_musik",
    "check_gesang", "ausschluss", "ausschluss_grund"
  ];
  const expectedMeta6 = [
    "woerter_roh", "uebergang_sek", "enkodierung_dauer_ms",
    "abruf_dauer_sek", "tab_verlassen_anzahl", "audio_modus"
  ];

  assert.equal(SCORING.CSV_COLUMNS.length, 42);
  assert.deepEqual(SCORING.CSV_COLUMNS.slice(0, 36), expectedCodebook36);
  assert.deepEqual(SCORING.CSV_COLUMNS.slice(36), expectedMeta6);
});

test("formatCsvValue: NA-Kodierung, Nullen, Dezimalzahlen und RFC-4180-Escaping", () => {
  assert.equal(SCORING.formatCsvValue(null), "NA");
  assert.equal(SCORING.formatCsvValue(undefined), "NA");
  assert.equal(SCORING.formatCsvValue(""), "NA");
  assert.equal(SCORING.formatCsvValue(NaN), "NA");

  assert.equal(SCORING.formatCsvValue(0), "0");
  assert.equal(SCORING.formatCsvValue(4.5), "4.5");
  assert.equal(SCORING.formatCsvValue("Stille"), "Stille");

  assert.equal(SCORING.formatCsvValue("Tisch, Wolke"), '"Tisch, Wolke"');
  assert.equal(SCORING.formatCsvValue('Laute "Baustelle"'), '"Laute ""Baustelle"""');
  assert.equal(SCORING.formatCsvValue("Zeile 1\nZeile 2"), '"Zeile 1\nZeile 2"');
});

test("toCsv: erzeugt R-kompatibles CSV mit NA für Stille-Musikitems und sauberem Escaping bei Sonderzeichen", () => {
  const stilleRecord = {
    vp_id: "MA07IN",
    datum: "2026-12-08",
    vl: "Martin",
    bedingung: "Stille",
    einwilligung: 1,
    woerter_korrekt: 9,
    intrusionen: 1,
    perseverationen: 0,
    alter: 22,
    geschlecht: "weiblich",
    studienfach: "Psychologie, B.Sc.",
    fachsemester: 3,
    deutsch_erstsprache: 1,
    deutsch_niveau: null,
    hoerbeeintraechtigung: 0,
    sehvermoegen_ok: 1,
    wachheit: 6,
    musik_ausbildung_jn: 0,
    musik_jahre: 0,
    musik_aktiv: 0,
    musik_stunden_woche: 0,
    lerngewohnheit_freq: 3,
    lerngewohnheit_art: "instrumental",
    lerngewohnheit_ablenkung: 4,
    aufgabe_schwierigkeit: 4,
    konzentration_task: 6,
    strategie: "wiederholen",
    stoerung_jn: 1,
    stoerung_text: 'Tür auf dem Flur, "kurz laut"\naber ok',
    vertrautheit: null,
    song_bekannt: null,
    gefallen: null,
    ablenkung_musik: null,
    check_gesang: null,
    ausschluss: 0,
    ausschluss_grund: null,
    woerter_roh: "Tisch | Wolke | Anker",
    uebergang_sek: 4.2,
    enkodierung_dauer_ms: 35004,
    abruf_dauer_sek: 62.5,
    tab_verlassen_anzahl: 0,
    audio_modus: "stille"
  };

  const vokalRecord = {
    ...stilleRecord,
    vp_id: "JU14LI",
    bedingung: "Vokal",
    vertrautheit: 1,
    song_bekannt: "nein",
    gefallen: 5,
    ablenkung_musik: 6,
    check_gesang: 1,
    audio_modus: "file"
  };

  const csv = SCORING.toCsv([stilleRecord, vokalRecord]);
  assert.ok(csv.endsWith("\n"));

  const rows = parseCsv(csv);
  assert.equal(rows.length, 3, "Header + 2 Datensätze erwartet");
  assert.equal(rows[0].length, 42);
  assert.equal(rows[1].length, 42);
  assert.equal(rows[2].length, 42);

  const colIdx = (name) => rows[0].indexOf(name);

  // Stille-Gruppe: Musik-Items müssen NA sein
  for (const col of ["vertrautheit", "song_bekannt", "gefallen", "ablenkung_musik", "check_gesang"]) {
    assert.equal(rows[1][colIdx(col)], "NA", `Stille-Gruppe muss NA in ${col} haben`);
  }
  assert.equal(rows[1][colIdx("studienfach")], "Psychologie, B.Sc.");
  assert.equal(rows[1][colIdx("stoerung_text")], 'Tür auf dem Flur, "kurz laut"\naber ok');
  assert.equal(rows[1][colIdx("musik_jahre")], "0");

  // Vokal-Gruppe: Musik-Items gesetzt
  assert.equal(rows[2][colIdx("vertrautheit")], "1");
  assert.equal(rows[2][colIdx("song_bekannt")], "nein");
  assert.equal(rows[2][colIdx("check_gesang")], "1");
});

// ===========================================================================
// 5. AUSBALANCIERTE ZUFALLSZUWEISUNG (chooseBalancedCondition)
// ===========================================================================
test("chooseBalancedCondition: wählt stets eine unterrepräsentierte Bedingung", () => {
  const sessions = [
    { bedingung: "Stille", ausschluss: 0 },
    { bedingung: "Instrumental", ausschluss: 0 }
  ];
  assert.equal(
    SCORING.chooseBalancedCondition(sessions, CONFIG.conditions, () => 0.5),
    "Vokal"
  );
});

test("chooseBalancedCondition: ignoriert ausgeschlossene VPs (ausschluss === 1) für automatische Nachrekrutierung", () => {
  const sessions = [
    { bedingung: "Stille", ausschluss: 0 },
    { bedingung: "Instrumental", ausschluss: 0 },
    { bedingung: "Vokal", ausschluss: 1 } // ausgeschlossen -> Vokal zählt als 0!
  ];
  assert.equal(
    SCORING.chooseBalancedCondition(sessions, CONFIG.conditions, () => 0.0),
    "Vokal"
  );
});

test("chooseBalancedCondition: 36 gültige Durchläufe + 3 Ausschlüsse ergeben exakt n = 12 pro Gruppe", () => {
  const sessions = [];
  // Deterministischer Pseudo-Zufallsgenerator
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 39; i++) {
    const cond = SCORING.chooseBalancedCondition(sessions, CONFIG.conditions, rng);
    const isExcluded = i === 5 || i === 17 || i === 28 ? 1 : 0;
    sessions.push({ bedingung: cond, ausschluss: isExcluded });
  }

  const kept = sessions.filter((s) => s.ausschluss !== 1);
  assert.equal(kept.length, 36);
  assert.equal(kept.filter((s) => s.bedingung === "Stille").length, 12);
  assert.equal(kept.filter((s) => s.bedingung === "Instrumental").length, 12);
  assert.equal(kept.filter((s) => s.bedingung === "Vokal").length, 12);
});

// ===========================================================================
// 6. AUDIO-ENGINE GRUNDVERHALTEN (audio_engine.js)
// ===========================================================================
test("Audio-Engine: Stille-Modus und sauberer Fallback ohne Browser-Audio", async () => {
  const resStille = AUDIO.start("Stille");
  assert.deepEqual(resStille, { audio_modus: "stille" });

  // Ohne geladene Dateien und ohne WebAudio in Node -> kein Crash
  const resFallback = AUDIO.start("Instrumental");
  assert.equal(resFallback.audio_modus, "synth_unavailable");

  const status = AUDIO.getStatus();
  assert.equal(status.instrumentalReady, false);
  assert.equal(status.vokalReady, false);

  await AUDIO.stopWithFade(300);
  await AUDIO.stopImmediate();
});
