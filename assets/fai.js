/* First Article Inspection report builder — pure logic, no DOM, no network.
   Dimensions are exact decimals: BigInt scaled by 10^6 (micro-units of mm or inch),
   so a reading of 10.05 against a 10.00 ±0.05 limit is compared exactly, never
   through binary floats. Works as a browser global (window.FAI) and a CommonJS module. */
(function (root) {
  "use strict";

  var DP = 6;
  var S = 1000000n;
  var ZONE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // I and O skipped: they read as 1 and 0

  var TYPES = {
    sym: "Nominal ± tolerance",
    asym: "Nominal + upper / lower deviation",
    limits: "Min / max limits",
    max: "Maximum only",
    min: "Minimum only",
    attr: "Attribute (accept / reject)",
    ref: "Reference / basic (not inspected)"
  };
  var TYPE_FIELDS = {
    sym: ["nominal", "tol"], asym: ["nominal", "upper", "lower"], limits: ["min", "max"],
    max: ["max"], min: ["min"], attr: [], ref: ["nominal"]
  };
  var FIELD_LABEL = {
    nominal: "Nominal", tol: "± tolerance", upper: "Upper deviation", lower: "Lower deviation",
    min: "Minimum", max: "Maximum"
  };
  var STATUS_LABEL = { pass: "PASS", fail: "FAIL", pending: "OPEN", ref: "REF", error: "CHECK" };

  function str(v) { return v == null ? "" : String(v); }
  function isBlank(t) { return str(t).trim() === ""; }

  // "-0.050" -> { v: -50000n, dp: 3 }. Blank or not a number -> null.
  // More than 6 decimals is rejected rather than rounded: rounding can flip a verdict.
  function parseDec(text) {
    var t = str(text).trim().replace(/−/g, "-");
    var m = /^([+-])?(\d*)(?:\.(\d*))?$/.exec(t);
    if (!m || (m[2] === "" && !m[3])) return null;
    var frac = m[3] || "";
    if (frac.length > DP) return null;
    var v = BigInt((m[2] || "0") + frac.padEnd(DP, "0"));
    return { v: m[1] === "-" ? -v : v, dp: frac.length };
  }

  // Exact render at `dp` decimals (dp <= 6; callers pass the precision the inputs had).
  function fmt(v, dp) {
    var neg = v < 0n;
    var a = (neg ? -v : v).toString().padStart(DP + 1, "0");
    var int = a.slice(0, a.length - DP), frac = a.slice(a.length - DP, a.length - DP + dp);
    return (neg ? "-" : "") + int + (dp ? "." + frac : "");
  }
  function fmtSigned(v, dp) { return (v > 0n ? "+" : "") + fmt(v, dp); } // a zero deviation reads "0"

  // Tolerance band of one characteristic: { lo, hi, dp } (lo/hi BigInt or null), or { error }.
  function limitsOf(c) {
    var type = TYPES[c.type] ? c.type : "sym";
    var got = {}, dp = 0, i, f, p;
    var fields = type === "ref" ? [] : TYPE_FIELDS[type];
    for (i = 0; i < fields.length; i++) {
      f = fields[i];
      if (isBlank(c[f])) return { error: FIELD_LABEL[f] + " is required" };
      p = parseDec(c[f]);
      if (!p) return { error: FIELD_LABEL[f] + " is not a number (max 6 decimals)" };
      got[f] = p.v; if (p.dp > dp) dp = p.dp;
    }
    // optional nominal on one-sided limits only sets display precision
    if ((type === "max" || type === "min") && !isBlank(c.nominal)) {
      p = parseDec(c.nominal);
      if (!p) return { error: "Nominal is not a number (max 6 decimals)" };
      if (p.dp > dp) dp = p.dp;
    }
    var lo = null, hi = null;
    if (type === "sym") {
      if (got.tol < 0n) return { error: "± tolerance cannot be negative" };
      lo = got.nominal - got.tol; hi = got.nominal + got.tol;
    } else if (type === "asym") {
      lo = got.nominal + got.lower; hi = got.nominal + got.upper;
      if (got.lower > got.upper) return { error: "Lower deviation is above the upper deviation" };
    } else if (type === "limits") {
      lo = got.min; hi = got.max;
      if (lo > hi) return { error: "Minimum is above the maximum" };
    } else if (type === "max") hi = got.max;
    else if (type === "min") lo = got.min;
    return { lo: lo, hi: hi, dp: dp };
  }

  // "10.02, 10.04; 9.98" -> { values: [{v,dp}...] } or { error }
  function parseResults(text) {
    var toks = str(text).trim().split(/[\s,;]+/).filter(Boolean), values = [], p, i;
    for (i = 0; i < toks.length; i++) {
      p = parseDec(toks[i]);
      if (!p) return { error: "\"" + toks[i] + "\" is not a number", values: [] };
      values.push(p);
    }
    return { values: values };
  }

  var ACCEPT = /^(accept|accepted|ok|pass|conforms?|yes|y|go)$/i;
  var REJECT = /^(reject|rejected|ng|fail|no|n|no-?go|nonconforming)$/i;

  // Verdict for one characteristic.
  function evaluate(c) {
    var type = TYPES[c.type] ? c.type : "sym";
    if (type === "ref") return { status: "ref", message: "Reference / basic — not inspected" };
    if (type === "attr") {
      var r = str(c.results).trim();
      if (r === "") return { status: "pending", message: "No result entered" };
      if (ACCEPT.test(r)) return { status: "pass", message: "Accepted" };
      if (REJECT.test(r)) return { status: "fail", message: "Rejected" };
      return { status: "error", message: "Attribute result must be Accept or Reject" };
    }
    var L = limitsOf(c);
    if (L.error) return { status: "error", message: L.error };
    var out = {
      lo: L.lo, hi: L.hi,
      loText: L.lo === null ? "" : fmt(L.lo, L.dp),
      hiText: L.hi === null ? "" : fmt(L.hi, L.dp)
    };
    var R = parseResults(c.results);
    if (R.error) { out.status = "error"; out.message = R.error; return out; }
    if (!R.values.length) { out.status = "pending"; out.message = "No result entered"; return out; }
    var dp = L.dp, worst = 0n, mn = null, mx = null, bad = 0;
    R.values.forEach(function (p) {
      if (p.dp > dp) dp = p.dp;
      if (mn === null || p.v < mn) mn = p.v;
      if (mx === null || p.v > mx) mx = p.v;
      var by = L.lo !== null && p.v < L.lo ? L.lo - p.v : L.hi !== null && p.v > L.hi ? p.v - L.hi : 0n;
      if (by > 0n) bad++;
      if (by > worst) worst = by;
    });
    out.count = R.values.length;
    out.minText = fmt(mn, dp); out.maxText = fmt(mx, dp);
    if (bad) {
      out.status = "fail";
      out.outBy = worst; out.outByText = fmt(worst, dp);
      out.message = bad + " of " + R.values.length + " reading(s) out of tolerance, worst by " + out.outByText;
    } else {
      out.status = "pass";
      out.message = R.values.length > 1 ? "All " + R.values.length + " readings within limits" : "Within limits";
    }
    return out;
  }

  // The drawing requirement as it should read on the report, e.g. "10.00 ±0.05".
  function requirementText(c) {
    var type = TYPES[c.type] ? c.type : "sym";
    var n = parseDec(c.nominal), a, b;
    if (type === "attr") return "Attribute / visual";
    if (type === "ref") return (n ? fmt(n.v, n.dp) : str(c.nominal).trim()) + " (REF)";
    if (type === "sym") {
      a = parseDec(c.tol);
      return n && a ? fmt(n.v, n.dp) + " ±" + fmt(a.v, a.dp) : "";
    }
    if (type === "asym") {
      a = parseDec(c.upper); b = parseDec(c.lower);
      return n && a && b ? fmt(n.v, n.dp) + " " + fmtSigned(a.v, a.dp) + "/" + fmtSigned(b.v, b.dp) : "";
    }
    if (type === "limits") {
      a = parseDec(c.min); b = parseDec(c.max);
      return a && b ? fmt(a.v, a.dp) + " – " + fmt(b.v, b.dp) : "";
    }
    if (type === "max") { a = parseDec(c.max); return a ? fmt(a.v, a.dp) + " MAX" : ""; }
    a = parseDec(c.min); return a ? fmt(a.v, a.dp) + " MIN" : "";
  }

  function clampInt(v, lo, hi, dflt) {
    var n = Math.floor(Number(v));
    return isFinite(n) && n >= lo ? Math.min(n, hi) : dflt;
  }
  function gridOf(g) {
    g = g || {};
    return {
      cols: clampInt(g.cols, 1, 99, 8),
      rows: clampInt(g.rows, 1, ZONE_LETTERS.length, 6),
      numFrom: g.numFrom === "right" ? "right" : "left",
      letterFrom: g.letterFrom === "bottom" ? "bottom" : "top"
    };
  }
  function placed(c) { return typeof c.x === "number" && typeof c.y === "number"; }

  // Drawing zone for a point given as fractions of the sheet (0..1), e.g. "C4".
  function zoneFor(x, y, grid) {
    var g = gridOf(grid);
    var ci = Math.min(g.cols - 1, Math.max(0, Math.floor(x * g.cols)));
    var ri = Math.min(g.rows - 1, Math.max(0, Math.floor(y * g.rows)));
    var num = g.numFrom === "right" ? g.cols - ci : ci + 1;
    var letter = ZONE_LETTERS[g.letterFrom === "bottom" ? g.rows - 1 - ri : ri];
    return letter + num;
  }

  function zoneOf(c, grid) {
    if (!isBlank(c.zone)) return str(c.zone).trim();
    return placed(c) ? zoneFor(c.x, c.y, grid) : "";
  }

  // "Sh 1 / C4" — the Form 3 reference location.
  function locationOf(c, report) {
    var z = zoneOf(c, report.grid);
    var multi = (report.sheets || []).length > 1;
    var sh = "Sh " + ((c.sheet | 0) + 1);
    return multi || !z ? (z ? sh + " / " + z : (placed(c) ? sh : "")) : z;
  }

  // Renumber in reading order: sheet, then zone row (top to bottom), then left to right.
  // Characteristics without a balloon keep their order and go last.
  function renumber(chars, grid) {
    var g = gridOf(grid);
    var idx = chars.map(function (c, i) { return { c: c, i: i }; });
    idx.sort(function (A, B) {
      var a = A.c, b = B.c, pa = placed(a), pb = placed(b);
      if (pa !== pb) return pa ? -1 : 1;
      if (!pa) return (numOf(a) - numOf(b)) || (A.i - B.i);
      var d = (a.sheet | 0) - (b.sheet | 0);
      if (d) return d;
      d = Math.min(g.rows - 1, Math.floor(a.y * g.rows)) - Math.min(g.rows - 1, Math.floor(b.y * g.rows));
      return d || (a.x - b.x) || (a.y - b.y) || (A.i - B.i);
    });
    return idx.map(function (e, i) {
      var c = Object.assign({}, e.c); c.num = String(i + 1); return c;
    });
  }
  function numOf(c) { var n = Number(c.num); return isFinite(n) ? n : Infinity; }

  function nextNumber(chars) {
    var m = 0;
    chars.forEach(function (c) { var n = Number(c.num); if (/^\d+$/.test(str(c.num).trim()) && n > m) m = n; });
    return String(m + 1);
  }

  var HEADER_REQUIRED = [
    ["partNumber", "Part number"], ["partName", "Part name"], ["drawingNumber", "Drawing number"],
    ["drawingRev", "Drawing revision"], ["reportNumber", "FAI report number"], ["orgName", "Organization name"]
  ];

  // Everything that gets a FAIR bounced: numbering faults, missing requirements,
  // unexplained nonconformances, and blank accountability fields.
  function check(report) {
    var issues = [], seen = {}, nums = [];
    var h = report.header || {}, chars = report.chars || [];
    function add(level, num, msg) { issues.push({ level: level, num: num, msg: msg }); }
    HEADER_REQUIRED.forEach(function (f) { if (isBlank(h[f[0]])) add("warn", null, f[1] + " is blank (Form 1)"); });
    if (h.faiType === "partial" && isBlank(h.partialReason)) add("warn", null, "Partial FAI needs a reason / baseline reference (Form 1)");
    if (!chars.length) add("error", null, "No characteristics — balloon the drawing first");
    chars.forEach(function (c) {
      var num = str(c.num).trim();
      if (!/^[1-9]\d*$/.test(num)) { add("error", num || "?", "Characteristic number must be a whole number from 1"); return; }
      if (seen[num]) add("error", num, "Characteristic number " + num + " is used more than once");
      seen[num] = true; nums.push(Number(num));
    });
    nums.sort(function (a, b) { return a - b; });
    var missing = [];
    for (var i = 1, j = 0; nums.length && i <= nums[nums.length - 1]; i++) {
      while (j < nums.length && nums[j] < i) j++;
      if (nums[j] !== i) missing.push(i);
    }
    if (missing.length) add("error", null, "Numbering has gaps: " + missing.slice(0, 12).join(", ") + (missing.length > 12 ? "…" : "") + " — renumber or fill them");
    chars.forEach(function (c) {
      var num = str(c.num).trim() || "?";
      var e = evaluate(c);
      if (isBlank(c.desc)) add("warn", num, "No characteristic description");
      if (e.status === "error") add("error", num, e.message);
      else if (e.status === "pending") add("warn", num, "No result recorded");
      else if (e.status === "fail" && isBlank(c.ncr)) add("error", num, "Out of tolerance with no nonconformance number");
    });
    return issues;
  }

  function summary(report) {
    var s = { total: 0, pass: 0, fail: 0, pending: 0, ref: 0, error: 0 };
    (report.chars || []).forEach(function (c) { s.total++; s[evaluate(c).status]++; });
    var issues = check(report);
    s.errors = issues.filter(function (i) { return i.level === "error"; }).length;
    s.warnings = issues.length - s.errors;
    s.verdict = s.fail ? "nonconforming" : (s.pending || s.error || s.errors || !s.total) ? "incomplete" : "conforming";
    return s;
  }

  function csvCell(v) {
    var t = str(v);
    // a cell starting with = + @ or a control char is a formula to a spreadsheet; plain negatives stay numbers
    if (/^[=+@\t\r]/.test(t) || (/^-/.test(t) && !parseDec(t))) t = "'" + t;
    return /[",\n\r]/.test(t) ? "\"" + t.replace(/"/g, "\"\"") + "\"" : t;
  }

  function sortedChars(report) {
    return (report.chars || []).slice().sort(function (a, b) { return numOf(a) - numOf(b); });
  }

  // Form 3 (characteristic accountability) as CSV.
  function toCSV(report) {
    var rows = [["Char No", "Reference location", "Designator", "Characteristic", "Requirement",
      "Lower limit", "Upper limit", "Results", "Status", "Designed/qualified tooling",
      "Nonconformance No", "Comments"]];
    sortedChars(report).forEach(function (c) {
      var e = evaluate(c);
      rows.push([c.num, locationOf(c, report), c.designator, c.desc, requirementText(c),
        e.loText || "", e.hiText || "", c.results, STATUS_LABEL[e.status], c.tooling, c.ncr, c.comments]);
    });
    return rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  var HEADER_FIELDS = ["partNumber", "partName", "serialNumber", "reportNumber", "partRev", "drawingNumber",
    "drawingRev", "additionalChanges", "processRef", "orgName", "supplierCode", "poNumber", "detailAssembly",
    "faiType", "partialReason", "units", "preparedBy", "preparedDate", "approvedBy", "approvedDate", "customer"];
  var CHAR_FIELDS = ["id", "num", "zone", "designator", "desc", "type", "nominal", "tol", "upper", "lower",
    "min", "max", "results", "tooling", "ncr", "comments"];
  var PRODUCT_FIELDS = ["kind", "name", "spec", "code", "supplier", "approval", "cert"];
  var IMG_OK = /^(data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+|assets\/[\w.-]+\.(svg|png|jpg))$/;

  function pick(o, fields) {
    var r = {}; o = o && typeof o === "object" ? o : {};
    fields.forEach(function (f) { r[f] = typeof o[f] === "string" ? o[f] : (typeof o[f] === "number" ? String(o[f]) : ""); });
    return r;
  }
  function frac(v) { return typeof v === "number" && isFinite(v) && v >= 0 && v <= 1 ? v : null; }

  function emptyReport() {
    var h = pick({}, HEADER_FIELDS);
    h.faiType = "full"; h.detailAssembly = "detail"; h.units = "mm";
    return { v: 1, header: h, grid: gridOf({}), sheets: [{ name: "Sheet 1", img: "" }], chars: [], products: [] };
  }

  // Validate and coerce an imported / stored report. Throws on anything not report-shaped.
  function normalizeReport(o) {
    if (!o || typeof o !== "object" || !Array.isArray(o.chars)) throw new Error("Not an FAI report file");
    var r = emptyReport();
    r.header = pick(o.header, HEADER_FIELDS);
    if (r.header.faiType !== "partial") r.header.faiType = "full";
    if (r.header.detailAssembly !== "assembly") r.header.detailAssembly = "detail";
    if (r.header.units !== "in") r.header.units = "mm";
    r.grid = gridOf(o.grid);
    if (Array.isArray(o.sheets) && o.sheets.length) {
      r.sheets = o.sheets.slice(0, 50).map(function (s, i) {
        s = s && typeof s === "object" ? s : {};
        return { name: typeof s.name === "string" && s.name.trim() ? s.name.slice(0, 60) : "Sheet " + (i + 1),
          img: typeof s.img === "string" && IMG_OK.test(s.img) ? s.img : "" };
      });
    }
    r.chars = o.chars.slice(0, 5000).map(function (c, i) {
      var n = pick(c, CHAR_FIELDS);
      if (!TYPES[n.type]) n.type = "sym";
      if (!n.id) n.id = "c" + (i + 1);
      var sh = c && Number.isInteger(c.sheet) && c.sheet >= 0 && c.sheet < r.sheets.length ? c.sheet : 0;
      var x = frac(c && c.x), y = frac(c && c.y);
      n.sheet = sh; n.x = x !== null && y !== null ? x : null; n.y = x !== null && y !== null ? y : null;
      return n;
    });
    r.products = Array.isArray(o.products) ? o.products.slice(0, 500).map(function (p) {
      var n = pick(p, PRODUCT_FIELDS);
      if (["material", "process", "test"].indexOf(n.kind) < 0) n.kind = "material";
      return n;
    }) : [];
    return r;
  }

  var api = {
    S: S, DP: DP, TYPES: TYPES, TYPE_FIELDS: TYPE_FIELDS, FIELD_LABEL: FIELD_LABEL, STATUS_LABEL: STATUS_LABEL,
    HEADER_FIELDS: HEADER_FIELDS, ZONE_LETTERS: ZONE_LETTERS,
    parseDec: parseDec, fmt: fmt, limitsOf: limitsOf, parseResults: parseResults, evaluate: evaluate,
    requirementText: requirementText, gridOf: gridOf, zoneFor: zoneFor, zoneOf: zoneOf, locationOf: locationOf,
    renumber: renumber, nextNumber: nextNumber, check: check, summary: summary, sortedChars: sortedChars,
    toCSV: toCSV, csvCell: csvCell, emptyReport: emptyReport, normalizeReport: normalizeReport
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FAI = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
