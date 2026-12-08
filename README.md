# First Article Inspection (FAI) report builder

A free, single-page tool that turns a drawing into a ballooned, checked **first article
inspection report (FAIR)** — numbered balloons on the drawing, each characteristic's requirement
and measured values, an exact pass/fail per characteristic, and a printable AS9102-style
Form 1 / Form 2 / Form 3 report you can save as PDF. Part of **Open MSME**, free open-source
tools for micro and small businesses in **India and the Philippines**.

**Live tool:** https://sreenivas-sadhu-prabhakara.github.io/first-article-inspection-fai-report/

## What it does

- **Balloon the drawing.** Load an image of each drawing sheet (PNG, JPG, WebP, GIF or SVG) and
  click every dimension, note and specification. Each click drops the next numbered balloon and
  adds a characteristic row. Drag balloons (or nudge them with the arrow keys) to tidy them up.
- **Reference location from the zone grid.** Set the drawing's border grid (columns, rows, which
  corner holds 1 and A); each balloon's zone (e.g. `C4`, or `Sh 2 / C4` on multi-sheet drawings) is
  worked out automatically, or typed in to override.
- **Requirement types:** nominal ± tolerance; nominal with upper/lower deviations (e.g. `40 0/-0.025`);
  min/max limits; maximum only (surface finish, geometric tolerances); minimum only; attribute
  (accept/reject); reference/basic (not inspected).
- **Exact pass/fail.** Values are parsed as decimals and held as whole millionths (BigInt), so
  `10.05` on `10.00 ±0.05` passes and `10.051` fails, with no floating-point surprises. Several
  readings per characteristic are allowed; one bad reading fails it, and the tool shows how far
  out the worst reading is.
- **Report check** catches what gets a FAIR bounced: duplicate balloon numbers, gaps in the
  sequence, numbers that are not whole numbers from 1, unparseable readings or missing tolerances,
  inverted limits, out-of-tolerance results with no nonconformance (NCR) number, results not yet
  entered, and blank Form 1 fields. **Renumber in reading order** fixes numbering in one click
  (sheet, then zone row top to bottom, then left to right).
- **Outputs:** Print / Save PDF (Forms 1, 2 and 3 plus every ballooned sheet, A4 landscape); Form 3
  as CSV (spreadsheet-formula safe); the whole report as a JSON file you can reopen later.
- Everything stays in your browser (local storage). No uploads, no network calls, no account.

## Who it's for

Precision job shops and machine shops whose aerospace, automotive or OEM customers require a
first article inspection report or dimensional results with every new part number or revision —
and who currently build it by hand in a spreadsheet.

## The named rules it implements

| Rule / document | What the tool does with it | Notes |
|---|---|---|
| SAE AS9102 — Aerospace First Article Inspection Requirement | Lays the report out as its three forms: Form 1 part number accountability, Form 2 product accountability (raw material, special processes, functional testing), Form 3 characteristic accountability, verification and compatibility evaluation | "AS9102-style": not the SAE form itself. Field numbering, the current revision of the standard and any customer template are for you to check against your customer's current requirements. |
| IATF 16949 / AIAG PPAP — dimensional results | The same ballooned drawing and characteristic table serve as dimensional results for a PPAP submission | The customer's PPAP requirements decide format, sample size and submission level. |
| Drawing zone convention (border grid, letters skip I and O) | Automatic reference location for each balloon | The grid size and starting corners are settings — match them to your drawing border. |
| Inclusive tolerance limits | A reading equal to a limit passes | Readings with more than 6 decimals are refused rather than rounded, because rounding can flip a verdict. |

## Install and run

It is a static page — no build step, no runtime dependencies. Serve the folder and open it:

```sh
python3 -m http.server 8137
# then visit http://localhost:8137/
```

Run the tests (Node 18+; uses only the built-in test runner):

```sh
node --test
```

The core logic is in `assets/fai.js` (pure functions, no DOM, works in the browser and in Node);
page wiring is in `assets/app.js`; tests are in `test/fai.test.cjs`.

## Scope and accuracy (what it does NOT do)

- It builds and checks the report; the inspection itself, the measurement method, gauge
  calibration and the sign-off remain your quality function's responsibility.
- It is not the SAE AS9102 form and is not affiliated with SAE, IATF or AIAG. Where your customer
  supplies a template (or requires a portal such as a supplier quality system), transfer the data
  there — the CSV export is meant to make that quick.
- Drawings must be images: export a PDF drawing to PNG/JPG first (most PDF viewers can). The tool
  does not read CAD models or PDF annotations, and it does not auto-detect dimensions (no OCR).
- No GD&T calculation: positional and other geometric tolerances are entered as a one-sided
  maximum against the measured result (e.g. position Ø0.1 MAX); bonus tolerance and datum shift
  are not computed.
- No unit conversion: every value on a report is in the drawing's units (mm or inch).
- No statistics (Cpk, gauge R&R) and no multi-part sampling plans; several readings per
  characteristic are simply all checked against the limits.
- Data lives in this browser's local storage. Large drawing images may not fit there — the tool
  tells you, and the **Save report file** JSON keeps everything. Clearing browser data deletes
  unsaved work.
- Calls made in this build: new characteristics default to the previous row's numeric requirement
  type; "Renumber" uses reading order (not clockwise) because it is predictable on dense drawings;
  zone defaults are 8 columns × 6 rows with 1 at the left and A at the top — change them to match
  your border.

MIT licensed · part of [Open MSME](https://sreenivas-sadhu-prabhakara.github.io/openmsme/).
