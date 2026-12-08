"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../assets/fai.js");

const ch = (o) => Object.assign({ id: "x", num: "1", type: "sym", desc: "Diameter", nominal: "", tol: "",
  upper: "", lower: "", min: "", max: "", results: "", ncr: "", zone: "", sheet: 0, x: null, y: null }, o);

test("parseDec is exact, signed, and refuses more than 6 decimals", () => {
  assert.deepEqual(F.parseDec("10.05"), { v: 10050000n, dp: 2 });
  assert.deepEqual(F.parseDec("-0.050"), { v: -50000n, dp: 3 });
  assert.deepEqual(F.parseDec("+.5"), { v: 500000n, dp: 1 });
  assert.deepEqual(F.parseDec("−0.1"), { v: -100000n, dp: 1 }); // typographic minus
  assert.equal(F.parseDec("1.0000001"), null);
  assert.equal(F.parseDec(""), null);
  assert.equal(F.parseDec("."), null);
  assert.equal(F.parseDec("1e3"), null);
  assert.equal(F.parseDec("abc"), null);
});

test("fmt renders exactly at the requested precision", () => {
  assert.equal(F.fmt(9950000n, 2), "9.95");
  assert.equal(F.fmt(-50000n, 3), "-0.050");
  assert.equal(F.fmt(25000000n, 0), "25");
});

test("symmetric tolerance: the limits themselves pass, one micron outside fails", () => {
  const c = ch({ nominal: "10.00", tol: "0.05" });
  assert.equal(F.evaluate(Object.assign({}, c, { results: "10.05" })).status, "pass");
  assert.equal(F.evaluate(Object.assign({}, c, { results: "9.95" })).status, "pass");
  const e = F.evaluate(Object.assign({}, c, { results: "10.051" }));
  assert.equal(e.status, "fail");
  assert.equal(e.outByText, "0.001");
  assert.equal(e.loText, "9.95");
  assert.equal(e.hiText, "10.05");
});

test("binary-float trap: 0.1 + 0.2 style boundaries are exact", () => {
  // In floats 0.1 + 0.2 = 0.30000000000000004 would fail a 0.3 reading against nominal 0.1 +0.2
  const c = ch({ type: "asym", nominal: "0.1", upper: "0.2", lower: "0", results: "0.3" });
  assert.equal(F.evaluate(c).status, "pass");
});

test("asymmetric deviations (shaft h7 style: +0 / -0.025)", () => {
  const c = ch({ type: "asym", nominal: "25", upper: "0", lower: "-0.021", results: "24.990, 24.979" });
  const e = F.evaluate(c);
  assert.equal(e.status, "pass");
  assert.equal(e.loText, "24.979");
  assert.equal(e.hiText, "25.000");
  assert.equal(F.requirementText(c), "25 0/-0.021");
  assert.equal(F.requirementText(ch({ type: "asym", nominal: "20", upper: "0.021", lower: "0" })), "20 +0.021/0");
  const bad = F.evaluate(ch({ type: "asym", nominal: "25", upper: "-0.1", lower: "0.1", results: "25" }));
  assert.equal(bad.status, "error");
  assert.match(bad.message, /Lower deviation is above/);
});

test("min/max limits, one-sided limits", () => {
  assert.equal(F.evaluate(ch({ type: "limits", min: "4.9", max: "5.1", results: "5.10" })).status, "pass");
  assert.equal(F.evaluate(ch({ type: "limits", min: "5.1", max: "4.9", results: "5" })).status, "error");
  assert.equal(F.evaluate(ch({ type: "max", max: "0.1", results: "0.08" })).status, "pass");
  assert.equal(F.evaluate(ch({ type: "max", max: "0.1", results: "0.12" })).status, "fail");
  assert.equal(F.evaluate(ch({ type: "min", min: "2", results: "1.99" })).status, "fail");
  assert.equal(F.requirementText(ch({ type: "max", max: "1.6" })), "1.6 MAX");
  assert.equal(F.requirementText(ch({ type: "limits", min: "4.9", max: "5.1" })), "4.9 – 5.1");
});

test("multiple readings: one bad reading fails the characteristic", () => {
  const e = F.evaluate(ch({ nominal: "10", tol: "0.1", results: "10.0; 9.95 10.2,10.05" }));
  assert.equal(e.status, "fail");
  assert.equal(e.count, 4);
  assert.equal(e.minText, "9.95");
  assert.equal(e.maxText, "10.20");
  assert.equal(e.outByText, "0.10");
  assert.match(e.message, /1 of 4/);
});

test("pending, bad input, ref and attribute verdicts", () => {
  assert.equal(F.evaluate(ch({ nominal: "10", tol: "0.1" })).status, "pending");
  assert.equal(F.evaluate(ch({ nominal: "10", tol: "0.1", results: "10,abc" })).status, "error");
  assert.equal(F.evaluate(ch({ nominal: "10" })).status, "error"); // tolerance missing
  assert.equal(F.evaluate(ch({ nominal: "10", tol: "-0.1", results: "10" })).status, "error");
  assert.equal(F.evaluate(ch({ type: "ref", nominal: "50" })).status, "ref");
  assert.equal(F.requirementText(ch({ type: "ref", nominal: "50" })), "50 (REF)");
  assert.equal(F.evaluate(ch({ type: "attr", results: "Accept" })).status, "pass");
  assert.equal(F.evaluate(ch({ type: "attr", results: "ng" })).status, "fail");
  assert.equal(F.evaluate(ch({ type: "attr", results: "maybe" })).status, "error");
  assert.equal(F.evaluate(ch({ type: "attr" })).status, "pending");
});

test("zoneFor: letters skip I and O, both corner conventions", () => {
  const iso = { cols: 8, rows: 6, numFrom: "left", letterFrom: "top" };
  assert.equal(F.zoneFor(0, 0, iso), "A1");
  assert.equal(F.zoneFor(0.99, 0.99, iso), "F8");
  assert.equal(F.zoneFor(1, 1, iso), "F8"); // the far edge stays on the sheet
  const asme = { cols: 8, rows: 6, numFrom: "right", letterFrom: "bottom" };
  assert.equal(F.zoneFor(0.99, 0.99, asme), "A1");
  assert.equal(F.zoneFor(0, 0, asme), "F8");
  assert.equal(F.zoneFor(0, 0.99, { cols: 2, rows: 10, letterFrom: "top" }), "K1"); // A..H, J, K
});

test("locationOf uses a manual zone override and adds the sheet on multi-sheet drawings", () => {
  const r = F.emptyReport();
  const c = ch({ x: 0.1, y: 0.1 });
  assert.equal(F.locationOf(c, r), "A1");
  assert.equal(F.locationOf(Object.assign({}, c, { zone: "D7" }), r), "D7");
  r.sheets.push({ name: "Sheet 2", img: "" });
  assert.equal(F.locationOf(Object.assign({}, c, { sheet: 1 }), r), "Sh 2 / A1");
  assert.equal(F.locationOf(ch({}), r), "");
});

test("renumber puts balloons in reading order per sheet, unplaced last", () => {
  const grid = { cols: 4, rows: 4 };
  const chars = [
    ch({ id: "a", num: "1", sheet: 1, x: 0.1, y: 0.1 }),
    ch({ id: "b", num: "2", sheet: 0, x: 0.8, y: 0.1 }),
    ch({ id: "c", num: "3", sheet: 0, x: 0.2, y: 0.15 }), // same band as b, further left
    ch({ id: "d", num: "4" }),                              // no balloon
    ch({ id: "e", num: "9", sheet: 0, x: 0.5, y: 0.9 })
  ];
  const out = F.renumber(chars, grid);
  assert.deepEqual(out.map((c) => c.id), ["c", "b", "e", "a", "d"]);
  assert.deepEqual(out.map((c) => c.num), ["1", "2", "3", "4", "5"]);
  assert.equal(chars[0].num, "1"); // input untouched
  assert.equal(F.nextNumber(out), "6");
  assert.equal(F.nextNumber([]), "1");
});

test("check catches duplicate numbers, gaps, and nonconformances without an NCR", () => {
  const r = F.emptyReport();
  r.chars = [
    ch({ num: "1", nominal: "10", tol: "0.1", results: "10" }),
    ch({ num: "1", nominal: "10", tol: "0.1", results: "10" }),
    ch({ num: "4", nominal: "10", tol: "0.1", results: "11" }),
    ch({ num: "0", nominal: "10", tol: "0.1", results: "10" })
  ];
  const msgs = F.check(r).map((i) => i.level + ": " + i.msg);
  assert.ok(msgs.includes("error: Characteristic number 1 is used more than once"));
  assert.ok(msgs.some((m) => /gaps: 2, 3 /.test(m)));
  assert.ok(msgs.includes("error: Out of tolerance with no nonconformance number"));
  assert.ok(msgs.some((m) => /whole number from 1/.test(m)));
  assert.ok(msgs.some((m) => /Part number is blank/.test(m)));
  r.chars[2].ncr = "NCR-17";
  assert.ok(!F.check(r).some((i) => /no nonconformance/.test(i.msg)));
});

test("summary verdict: conforming only when every characteristic is closed and clean", () => {
  const r = F.emptyReport();
  assert.equal(F.summary(r).verdict, "incomplete");
  r.chars = [ch({ num: "1", nominal: "10", tol: "0.1", results: "10" }), ch({ num: "2", type: "ref", nominal: "5" })];
  let s = F.summary(r);
  assert.equal(s.verdict, "conforming");
  assert.equal(s.pass, 1);
  assert.equal(s.ref, 1);
  r.chars.push(ch({ num: "3", type: "attr" }));
  assert.equal(F.summary(r).verdict, "incomplete");
  r.chars[2].results = "reject";
  s = F.summary(r);
  assert.equal(s.verdict, "nonconforming");
  assert.equal(s.fail, 1);
});

test("CSV export: sorted by number, quoted, formula-safe, negatives kept as numbers", () => {
  const r = F.emptyReport();
  r.chars = [
    ch({ num: "2", desc: "=HYPERLINK(\"x\")", nominal: "-1.5", tol: "0.1", results: "-1.45" }),
    ch({ num: "1", desc: "Bore, through", nominal: "8", tol: "0.02", results: "8.01", comments: "-see note" })
  ];
  const lines = F.toCSV(r).trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Char No,Reference location,/);
  assert.equal(lines[1], "1,,,\"Bore, through\",8 ±0.02,7.98,8.02,8.01,PASS,,,'-see note");
  assert.ok(lines[2].startsWith("2,,,\"'=HYPERLINK(\"\"x\"\")\",'-1.5 ±0.1,-1.6,-1.4,-1.45,PASS"));
});

test("normalizeReport validates imports and rejects foreign files", () => {
  assert.throws(() => F.normalizeReport(null), /Not an FAI report/);
  assert.throws(() => F.normalizeReport({ foo: 1 }), /Not an FAI report/);
  const r = F.normalizeReport({
    header: { partNumber: "PN-1", faiType: "weird", evil: "x" },
    grid: { cols: "500", rows: -1 },
    sheets: [{ name: "S1", img: "javascript:alert(1)" }, { img: "data:image/png;base64,AAAA" }],
    chars: [{ num: 3, type: "bogus", sheet: 7, x: 2, y: 0.5 }, { num: "1", sheet: 1, x: 0.2, y: 0.3 }],
    products: [{ kind: "x", name: "Al 6061-T6" }]
  });
  assert.equal(r.header.partNumber, "PN-1");
  assert.equal(r.header.faiType, "full");
  assert.equal(r.header.evil, undefined);
  assert.equal(r.grid.cols, 99);
  assert.equal(r.grid.rows, 6);
  assert.equal(r.sheets[0].img, "");
  assert.equal(r.sheets[1].img, "data:image/png;base64,AAAA");
  assert.equal(r.sheets[1].name, "Sheet 2");
  assert.equal(r.chars[0].num, "3");
  assert.equal(r.chars[0].type, "sym");
  assert.equal(r.chars[0].sheet, 0);
  assert.equal(r.chars[0].x, null);
  assert.equal(r.chars[1].sheet, 1);
  assert.equal(r.chars[1].x, 0.2);
  assert.equal(r.products[0].kind, "material");
  // round-trips through JSON
  assert.deepEqual(F.normalizeReport(JSON.parse(JSON.stringify(r))), r);
});
