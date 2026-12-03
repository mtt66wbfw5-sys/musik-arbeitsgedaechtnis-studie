/**
 * VLMT-Scoring-Logik & R-kompatibler CSV-Export
 * Exakt abgestimmt auf Codebook_und_Randomisierung.md
 */
(function (root) {
  "use strict";

  var CSV_COLUMNS = [
    // 36 Pflichtspalten aus Codebook_und_Randomisierung.md
    "vp_id",
    "datum",
    "vl",
    "bedingung",
    "einwilligung",
    "woerter_korrekt",
    "intrusionen",
    "perseverationen",
    "alter",
    "geschlecht",
    "studienfach",
    "fachsemester",
    "deutsch_erstsprache",
    "deutsch_niveau",
    "hoerbeeintraechtigung",
    "sehvermoegen_ok",
    "wachheit",
    "musik_ausbildung_jn",
    "musik_jahre",
    "musik_aktiv",
    "musik_stunden_woche",
    "lerngewohnheit_freq",
    "lerngewohnheit_art",
    "lerngewohnheit_ablenkung",
    "aufgabe_schwierigkeit",
    "konzentration_task",
    "strategie",
    "stoerung_jn",
    "stoerung_text",
    "vertrautheit",
    "song_bekannt",
    "gefallen",
    "ablenkung_musik",
    "check_gesang",
    "ausschluss",
    "ausschluss_grund",
    // 6 transparente Qualitäts-/Metadaten-Spalten
    "woerter_roh",
    "uebergang_sek",
    "enkodierung_dauer_ms",
    "abruf_dauer_sek",
    "tab_verlassen_anzahl",
    "audio_modus"
  ];

  function normalizeWord(str) {
    if (typeof str !== "string") {
      return "";
    }
    return str
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  }

  function foldGerman(str) {
    return normalizeWord(str)
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss");
  }

  function levenshtein(a, b) {
    var m = a.length;
    var n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;

    var dp = new Array(m + 1);
    for (var i = 0; i <= m; i++) {
      dp[i] = new Array(n + 1);
      dp[i][0] = i;
    }
    for (var j = 0; j <= n; j++) {
      dp[0][j] = j;
    }

    for (var row = 1; row <= m; row++) {
      for (var col = 1; col <= n; col++) {
        var cost = a.charAt(row - 1) === b.charAt(col - 1) ? 0 : 1;
        var del = dp[row - 1][col] + 1;
        var ins = dp[row][col - 1] + 1;
        var sub = dp[row - 1][col - 1] + cost;
        dp[row][col] = Math.min(del, ins, sub);
      }
    }
    return dp[m][n];
  }

  function isSimpleInflectionMatch(inputNorm, targetNorm) {
    var suffixes = ["e", "en", "n", "er", "es", "s"];
    for (var i = 0; i < suffixes.length; i++) {
      var suf = suffixes[i];
      if (inputNorm === targetNorm + suf || targetNorm === inputNorm + suf) {
        return true;
      }
    }
    var inputFold = foldGerman(inputNorm);
    var targetFold = foldGerman(targetNorm);
    for (var k = 0; k < suffixes.length; k++) {
      var sufFold = suffixes[k];
      if (inputFold === targetFold + sufFold || targetFold === inputFold + sufFold) {
        return true;
      }
    }
    return false;
  }

  function isFuzzyCandidate(inputNorm, targetNorm) {
    if (!inputNorm || !targetNorm) return false;
    var inputFold = foldGerman(inputNorm);
    var targetFold = foldGerman(targetNorm);

    if (inputFold === targetFold) {
      return true;
    }
    if (isSimpleInflectionMatch(inputNorm, targetNorm)) {
      return true;
    }

    var maxLen = Math.max(inputFold.length, targetFold.length);
    var dist = levenshtein(inputFold, targetFold);
    if (maxLen >= 7 && dist <= 2) {
      return true;
    }
    if (maxLen >= 4 && dist <= 1) {
      return true;
    }
    return false;
  }

  function scoreRecall(rawWords, targetWords) {
    var targets = (targetWords || []).map(function (w) {
      return {
        original: w,
        norm: normalizeWord(w)
      };
    });

    var matchedIndices = {};
    var details = [];
    var woerterKorrekt = 0;
    var intrusionen = 0;
    var perseverationen = 0;

    for (var i = 0; i < (rawWords || []).length; i++) {
      var raw = typeof rawWords[i] === "string" ? rawWords[i].trim() : "";
      if (!raw) {
        continue;
      }
      var norm = normalizeWord(raw);

      // 1. Exakter Treffer auf ein Zielwort suchen
      var exactIdx = -1;
      for (var t = 0; t < targets.length; t++) {
        if (targets[t].norm === norm) {
          exactIdx = t;
          break;
        }
      }

      if (exactIdx !== -1) {
        if (matchedIndices[exactIdx]) {
          perseverationen += 1;
          details.push({
            input: raw,
            matchedTarget: targets[exactIdx].original,
            status: "perseveration",
            points: 0
          });
        } else {
          matchedIndices[exactIdx] = true;
          woerterKorrekt += 1;
          details.push({
            input: raw,
            matchedTarget: targets[exactIdx].original,
            status: "korrekt",
            points: 1
          });
        }
        continue;
      }

      // 2. Fehlertoleranter Treffer (Tippfehler, Umlaut-Umschreibung, Singular/Plural)
      var fuzzyIdx = -1;
      var bestDist = 999;
      for (var f = 0; f < targets.length; f++) {
        if (isFuzzyCandidate(norm, targets[f].norm)) {
          var d = levenshtein(foldGerman(norm), foldGerman(targets[f].norm));
          if (d < bestDist) {
            bestDist = d;
            fuzzyIdx = f;
          }
        }
      }

      if (fuzzyIdx !== -1) {
        if (matchedIndices[fuzzyIdx]) {
          perseverationen += 1;
          details.push({
            input: raw,
            matchedTarget: targets[fuzzyIdx].original,
            status: "perseveration",
            points: 0
          });
        } else {
          matchedIndices[fuzzyIdx] = true;
          woerterKorrekt += 1;
          details.push({
            input: raw,
            matchedTarget: targets[fuzzyIdx].original,
            status: "pruefen",
            points: 1
          });
        }
        continue;
      }

      // 3. Kein Zielwort -> Intrusion
      intrusionen += 1;
      details.push({
        input: raw,
        matchedTarget: null,
        status: "intrusion",
        points: 0
      });
    }

    return {
      woerter_korrekt: woerterKorrekt,
      intrusionen: intrusionen,
      perseverationen: perseverationen,
      details: details
    };
  }

  function formatCsvValue(val) {
    if (val === null || val === undefined || val === "") {
      return "NA";
    }
    if (typeof val === "number") {
      if (Number.isNaN(val)) return "NA";
      return String(val);
    }
    var str = String(val);
    if (str === "") return "NA";
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function toCsv(records) {
    var lines = [CSV_COLUMNS.join(",")];
    for (var i = 0; i < (records || []).length; i++) {
      var rec = records[i] || {};
      var row = CSV_COLUMNS.map(function (col) {
        return formatCsvValue(rec[col]);
      });
      lines.push(row.join(","));
    }
    return lines.join("\n") + "\n";
  }

  function chooseBalancedCondition(sessions, conditions, rng) {
    var condList = Array.isArray(conditions) && conditions.length > 0
      ? conditions
      : ["Stille", "Instrumental", "Vokal"];
    var rand = typeof rng === "function" ? rng : Math.random;

    var kept = (sessions || []).filter(function (s) {
      return s && Number(s.ausschluss) !== 1;
    });

    var counts = {};
    var i;
    for (i = 0; i < condList.length; i++) {
      counts[condList[i]] = 0;
    }
    for (i = 0; i < kept.length; i++) {
      var cond = kept[i].bedingung;
      if (Object.prototype.hasOwnProperty.call(counts, cond)) {
        counts[cond] += 1;
      }
    }

    var minCount = Infinity;
    for (i = 0; i < condList.length; i++) {
      if (counts[condList[i]] < minCount) {
        minCount = counts[condList[i]];
      }
    }

    var candidates = condList.filter(function (c) {
      return counts[c] === minCount;
    });
    var idx = Math.floor(rand() * candidates.length);
    if (idx < 0) idx = 0;
    if (idx >= candidates.length) idx = candidates.length - 1;
    return candidates[idx];
  }

  var api = {
    CSV_COLUMNS: CSV_COLUMNS,
    normalizeWord: normalizeWord,
    foldGerman: foldGerman,
    levenshtein: levenshtein,
    isFuzzyCandidate: isFuzzyCandidate,
    scoreRecall: scoreRecall,
    formatCsvValue: formatCsvValue,
    toCsv: toCsv,
    chooseBalancedCondition: chooseBalancedCondition
  };

  root.StudyScoring = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
