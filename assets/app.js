/* Page wiring for the FAI report builder. Logic lives in fai.js. No network: data stays in this browser. */
(function () {
  "use strict";
  var F = window.FAI;
  var KEY = "omsme-fai-v1";
  var MAX_IMG = 15 * 1024 * 1024;
  var IMG_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"];

  var EXAMPLE = {
    header: {
      partNumber: "FB-1001", partName: "Flanged bush", serialNumber: "FA-001", reportNumber: "FAI-2026-014",
      partRev: "B", drawingNumber: "FB-1001", drawingRev: "B", additionalChanges: "None",
      processRef: "Router RT-1001 rev 3", orgName: "Example Precision Works", supplierCode: "SUP-0457",
      poNumber: "PO-88213", customer: "Example OEM", detailAssembly: "detail", faiType: "full", units: "mm",
      preparedBy: "QC inspector", preparedDate: "2026-12-08", approvedBy: "", approvedDate: ""
    },
    grid: { cols: 8, rows: 6, numFrom: "left", letterFrom: "top" },
    sheets: [{ name: "Sheet 1", img: "assets/example-drawing.svg" }],
    chars: [
      { num: "1", desc: "Flange thickness", type: "sym", nominal: "10", tol: "0.05", results: "10.02", x: 0.255, y: 0.205 },
      { num: "2", desc: "Flange diameter", type: "sym", nominal: "50", tol: "0.1", results: "49.96", x: 0.055, y: 0.43 },
      { num: "3", desc: "Edge chamfer", type: "attr", results: "Accept", tooling: "Visual", x: 0.035, y: 0.2 },
      { num: "4", desc: "Surface finish, body OD", type: "max", max: "1.6", results: "1.1", tooling: "Surface roughness tester", x: 0.425, y: 0.305 },
      { num: "5", desc: "Bore diameter, through", type: "asym", nominal: "20", upper: "0.021", lower: "0", results: "20.008, 20.011", tooling: "Bore gauge", x: 0.705, y: 0.27 },
      { num: "6", desc: "Body diameter", type: "asym", nominal: "40", upper: "0", lower: "-0.025", results: "39.991, 39.988", tooling: "Micrometer", x: 0.665, y: 0.465 },
      { num: "7", desc: "Overall length", type: "sym", nominal: "60", tol: "0.1", results: "60.04", x: 0.255, y: 0.725 },
      { num: "8", desc: "Circular runout of body OD to datum A", type: "max", max: "0.02", results: "0.026", tooling: "Dial indicator on V-block", ncr: "NCR-0412", comments: "Customer deviation requested", x: 0.295, y: 0.835 },
      { num: "9", desc: "Note 2: break all sharp edges", type: "attr", results: "Accept", x: 0.035, y: 0.94 }
    ],
    products: [
      { kind: "material", name: "Steel bar, as per PO", spec: "As per PO", code: "", supplier: "Example Steels", approval: "N/A", cert: "MTC 5521" },
      { kind: "test", name: "Dimensional and visual inspection", spec: "This report", code: "", supplier: "In-house", approval: "N/A", cert: "FAI-2026-014" }
    ]
  };

  var $ = function (id) { return document.getElementById(id); };
  var state, cur = 0, selected = null, mode = "place", seq = 0;

  function newId() { seq++; return "c" + Date.now().toString(36) + seq; }
  function find(id) { for (var i = 0; i < state.chars.length; i++) if (state.chars[i].id === id) return state.chars[i]; return null; }

  // ---------- storage ----------
  function load() {
    try { var s = localStorage.getItem(KEY); if (s) return F.normalizeReport(JSON.parse(s)); }
    catch (e) { /* corrupt or blocked storage: start from the example */ }
    return F.normalizeReport(EXAMPLE);
  }
  function save() {
    var note = $("storage-note");
    try { localStorage.setItem(KEY, JSON.stringify(state)); note.textContent = ""; return; }
    catch (e) { /* quota: retry without the images below */ }
    try {
      var lite = Object.assign({}, state, { sheets: state.sheets.map(function (s) { return { name: s.name, img: /^assets\//.test(s.img) ? s.img : "" }; }) });
      localStorage.setItem(KEY, JSON.stringify(lite));
      note.textContent = "The drawing images are too large for browser storage. Balloons and data are saved; use “Save report file” to keep the images too.";
    } catch (e2) {
      note.textContent = "Browser storage is unavailable — use “Save report file” to keep your work.";
    }
  }

  // ---------- small DOM helper ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "cls") n.className = attrs[k];
      else if (k in n && k !== "list") n[k] = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function input(c, f, label, extra) {
    return el("input", Object.assign({ type: "text", value: c[f] || "", "data-f": f, "aria-label": label + " for characteristic " + c.num }, extra || {}));
  }
  function download(name, mime, text) {
    var a = el("a", { href: URL.createObjectURL(new Blob([text], { type: mime })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function fileBase() {
    var h = state.header;
    return ("FAI-" + (h.partNumber || "part") + (h.partRev ? "-rev" + h.partRev : "")).replace(/[^\w.-]+/g, "_");
  }

  // ---------- Form 1 ----------
  function renderHeader() {
    document.querySelectorAll("[data-h]").forEach(function (n) { n.value = state.header[n.getAttribute("data-h")] || ""; });
    $("partial-wrap").hidden = state.header.faiType !== "partial";
    $("units-note").textContent = "Values in " + (state.header.units === "in" ? "inches" : "mm");
    var g = state.grid;
    $("g-cols").value = g.cols; $("g-rows").value = g.rows; $("g-numFrom").value = g.numFrom; $("g-letterFrom").value = g.letterFrom;
  }

  // ---------- drawing ----------
  function renderSheets() {
    if (cur >= state.sheets.length) cur = state.sheets.length - 1;
    var sel = $("s-select"); sel.textContent = "";
    state.sheets.forEach(function (s, i) { sel.appendChild(el("option", { value: String(i), text: (i + 1) + ". " + s.name })); });
    sel.value = String(cur);
    $("s-name").value = state.sheets[cur].name;
    $("s-remove").disabled = state.sheets.length < 2;
    var img = $("stage-img"), src = state.sheets[cur].img;
    if (src) { img.src = src; img.hidden = false; } else { img.removeAttribute("src"); img.hidden = true; }
    $("stage-empty").hidden = !!src;
    $("stage").classList.toggle("placing", mode === "place");
    renderOverlay();
  }

  function renderOverlay() {
    var ov = $("overlay"); ov.textContent = "";
    var g = state.grid;
    if ($("g-show").checked) {
      for (var i = 1; i < g.cols; i++) { var v = el("div", { cls: "gl v" }); v.style.left = (i * 100 / g.cols) + "%"; ov.appendChild(v); }
      for (var j = 1; j < g.rows; j++) { var h = el("div", { cls: "gl h" }); h.style.top = (j * 100 / g.rows) + "%"; ov.appendChild(h); }
      for (i = 0; i < g.cols; i++) {
        var cl = el("span", { cls: "zl zc", text: F.zoneFor((i + 0.5) / g.cols, 0, g).slice(1) });
        cl.style.left = ((i + 0.5) * 100 / g.cols) + "%"; ov.appendChild(cl);
      }
      for (j = 0; j < g.rows; j++) {
        var rl = el("span", { cls: "zl zr", text: F.zoneFor(0, (j + 0.5) / g.rows, g).charAt(0) });
        rl.style.top = ((j + 0.5) * 100 / g.rows) + "%"; ov.appendChild(rl);
      }
    }
    state.chars.forEach(function (c) {
      if (c.sheet !== cur || c.x === null) return;
      var st = F.evaluate(c).status;
      var b = el("button", { type: "button", cls: "balloon s-" + st + (c.id === selected ? " sel" : ""), text: c.num || "?",
        "data-id": c.id, "aria-label": "Balloon " + c.num + ": " + (c.desc || "characteristic") + ", " + F.STATUS_LABEL[st] });
      b.style.left = (c.x * 100) + "%"; b.style.top = (c.y * 100) + "%";
      ov.appendChild(b);
    });
  }

  function pointFrac(e) {
    var r = $("overlay").getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  }

  function addChar(pos) {
    var last = state.chars[state.chars.length - 1];
    var c = { id: newId(), num: F.nextNumber(state.chars), zone: "", designator: "", desc: "", type: last && last.type !== "attr" && last.type !== "ref" ? last.type : "sym",
      nominal: "", tol: "", upper: "", lower: "", min: "", max: "", results: "", tooling: "", ncr: "", comments: "",
      sheet: cur, x: pos ? pos.x : null, y: pos ? pos.y : null };
    state.chars.push(c);
    selected = c.id;
    save(); renderTable(); renderOverlay(); refresh();
    if (!pos) { var row = rowOf(c.id); if (row) row.querySelector("[data-f=desc]").focus(); }
  }

  var drag = null;
  function onPointerDown(e) {
    var b = e.target.closest(".balloon");
    if (b) {
      drag = { id: b.getAttribute("data-id"), x0: e.clientX, y0: e.clientY, moved: false, el: b };
      b.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (mode === "place" && e.button === 0) addChar(pointFrac(e));
  }
  function onPointerMove(e) {
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) < 4) return;
    drag.moved = true;
    var p = pointFrac(e), c = find(drag.id);
    c.x = p.x; c.y = p.y;
    drag.el.style.left = (p.x * 100) + "%"; drag.el.style.top = (p.y * 100) + "%";
  }
  function onPointerUp() {
    if (!drag) return;
    var d = drag; drag = null;
    if (d.moved) { save(); updateRow(d.id); refresh(); }
    select(d.id, true);
    d.el.focus({ preventScroll: true });
  }
  function select(id, scroll) {
    selected = id;
    document.querySelectorAll("#chars tr.sel").forEach(function (r) { r.classList.remove("sel"); });
    document.querySelectorAll(".balloon.sel").forEach(function (b) { b.classList.remove("sel"); });
    var row = rowOf(id); if (row) { row.classList.add("sel"); if (scroll) row.scrollIntoView({ block: "nearest" }); }
    var b = document.querySelector('.balloon[data-id="' + id + '"]');
    if (b) b.classList.add("sel");
  }
  function onBalloonKey(e) {
    var b = e.target.closest(".balloon"); if (!b) return;
    var step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    var c = find(b.getAttribute("data-id")), k = e.shiftKey ? 0.02 : 0.004;
    c.x = Math.min(1, Math.max(0, c.x + step[0] * k)); c.y = Math.min(1, Math.max(0, c.y + step[1] * k));
    b.style.left = (c.x * 100) + "%"; b.style.top = (c.y * 100) + "%";
    selected = c.id; save(); updateRow(c.id);
  }

  // ---------- Form 3 table ----------
  function rowOf(id) { return document.querySelector('#chars tr[data-id="' + id + '"]'); }

  function reqCell(c) {
    var sel = el("select", { "data-f": "type", "aria-label": "Requirement type for characteristic " + c.num });
    Object.keys(F.TYPES).forEach(function (t) { sel.appendChild(el("option", { value: t, text: F.TYPES[t] })); });
    sel.value = c.type;
    var box = el("div", { cls: "req" }, [sel]);
    var fields = F.TYPE_FIELDS[c.type].slice();
    if (c.type === "max" || c.type === "min") fields.unshift("nominal");
    var wrap = el("div", { cls: "reqf" });
    fields.forEach(function (f) {
      var lab = F.FIELD_LABEL[f] + (f === "nominal" && (c.type === "max" || c.type === "min") ? " (opt.)" : "");
      wrap.appendChild(input(c, f, F.FIELD_LABEL[f], { placeholder: lab, inputMode: "decimal", cls: "num" }));
    });
    if (fields.length) box.appendChild(wrap);
    return box;
  }
  function resultsCell(c) {
    if (c.type === "ref") return el("span", { cls: "muted", text: "not inspected" });
    if (c.type === "attr") {
      var s = el("select", { "data-f": "results", "aria-label": "Result for characteristic " + c.num });
      [["", "—"], ["Accept", "Accept"], ["Reject", "Reject"]].forEach(function (o) { s.appendChild(el("option", { value: o[0], text: o[1] })); });
      s.value = /^accept/i.test(c.results) ? "Accept" : /^reject/i.test(c.results) ? "Reject" : "";
      if (c.results && !s.value) { s.appendChild(el("option", { value: c.results, text: c.results })); s.value = c.results; }
      return s;
    }
    return input(c, "results", "Measured values", { placeholder: "e.g. 10.02, 10.03", inputMode: "decimal", cls: "num" });
  }
  function rowFor(c) {
    var tr = el("tr", { "data-id": c.id, cls: c.id === selected ? "sel" : "" }, [
      el("td", null, [input(c, "num", "Number", { cls: "w-num", inputMode: "numeric" })]),
      el("td", null, [input(c, "zone", "Zone", { cls: "w-zone", placeholder: F.zoneOf(Object.assign({}, c, { zone: "" }), state.grid) || "—" })]),
      el("td", null, [input(c, "designator", "Designator", { cls: "w-zone", placeholder: "—" })]),
      el("td", null, [input(c, "desc", "Characteristic", { cls: "w-desc", placeholder: "e.g. Bore diameter" })]),
      el("td", null, [reqCell(c)]),
      el("td", { cls: "res" }, [resultsCell(c)]),
      el("td", { cls: "stat" }),
      el("td", null, [input(c, "tooling", "Tooling", { cls: "w-mid" })]),
      el("td", null, [input(c, "ncr", "Nonconformance number", { cls: "w-mid" })]),
      el("td", null, [input(c, "comments", "Comments", { cls: "w-desc" })]),
      el("td", null, [el("button", { type: "button", cls: "btn ghost rm", "data-act": "rm", text: "✕", "aria-label": "Remove characteristic " + c.num })])
    ]);
    paintStatus(tr, c);
    return tr;
  }
  function paintStatus(tr, c) {
    var e = F.evaluate(c), td = tr.querySelector("td.stat");
    td.textContent = "";
    td.appendChild(el("span", { cls: "chip s-" + e.status, text: F.STATUS_LABEL[e.status], title: e.message || "" }));
    var lim = e.loText || e.hiText ? (e.loText || "—") + " … " + (e.hiText || "—") : "";
    var msg = e.status === "fail" ? "out by " + e.outByText : e.status === "error" ? e.message : lim;
    if (msg) td.appendChild(el("div", { cls: "lim", text: msg }));
  }
  function renderTable() {
    var tb = $("chars"); tb.textContent = "";
    F.sortedChars(state).forEach(function (c) { tb.appendChild(rowFor(c)); });
    if (!state.chars.length) tb.appendChild(el("tr", null, [el("td", { colSpan: 11, cls: "muted", text: "No characteristics yet — click on the drawing to add the first balloon." })]));
  }
  function updateRow(id) {
    var c = find(id), tr = rowOf(id); if (!c || !tr) return;
    paintStatus(tr, c);
    var z = tr.querySelector("[data-f=zone]");
    if (z) z.placeholder = F.zoneOf(Object.assign({}, c, { zone: "" }), state.grid) || "—";
    var b = document.querySelector('.balloon[data-id="' + id + '"]');
    if (b) { var st = F.evaluate(c).status; b.textContent = c.num || "?"; b.className = "balloon s-" + st + (id === selected ? " sel" : ""); }
  }

  // ---------- Form 2 ----------
  function renderProducts() {
    var tb = $("prods"); tb.textContent = "";
    state.products.forEach(function (p, i) {
      var kind = el("select", { "data-p": "kind", "aria-label": "Row " + (i + 1) + " type" });
      [["material", "Material"], ["process", "Special process"], ["test", "Functional test"]].forEach(function (o) { kind.appendChild(el("option", { value: o[0], text: o[1] })); });
      kind.value = p.kind;
      var cells = [el("td", null, [kind])];
      ["name", "spec", "code", "supplier", "approval", "cert"].forEach(function (f) {
        cells.push(el("td", null, [el("input", { type: "text", value: p[f], "data-p": f, "aria-label": "Row " + (i + 1) + " " + f, cls: f === "name" ? "w-desc" : "w-mid" })]));
      });
      cells.push(el("td", null, [el("button", { type: "button", cls: "btn ghost rm", "data-act": "rmp", text: "✕", "aria-label": "Remove row " + (i + 1) })]));
      tb.appendChild(el("tr", { "data-i": String(i) }, cells));
    });
    $("prods-empty").hidden = state.products.length > 0;
  }

  // ---------- summary ----------
  var VERDICT = { conforming: "Conforming", nonconforming: "Nonconforming", incomplete: "Incomplete" };
  function refresh() {
    var s = F.summary(state);
    var v = $("verdict"); v.textContent = VERDICT[s.verdict]; v.className = "v vd-" + s.verdict;
    $("verdict-sub").textContent = s.total + " characteristics · " + s.pass + " pass · " + s.fail + " fail · " + (s.pending + s.error) + " open · " + s.ref + " ref";
    var ul = $("issues"); ul.textContent = "";
    var issues = F.check(state).sort(function (a, b) { return (a.level === b.level ? 0 : a.level === "error" ? -1 : 1); });
    issues.forEach(function (i) {
      ul.appendChild(el("li", { cls: i.level }, [
        el("span", { cls: "lvl", text: i.level === "error" ? "Fix" : "Check" }),
        document.createTextNode((i.num ? "No. " + i.num + " — " : "") + i.msg)
      ]));
    });
    if (!issues.length) ul.appendChild(el("li", { cls: "ok", text: "No problems found." }));
  }

  // ---------- print ----------
  function kv(rows) {
    return el("table", { cls: "pf kv" }, [el("tbody", null, rows.map(function (r) {
      return el("tr", null, [el("th", { text: r[0] }), el("td", { text: r[1] || "" }), el("th", { text: r[2] || "" }), el("td", { text: r[3] || "" })]);
    }))]);
  }
  function grid(head, rows) {
    return el("table", { cls: "pf" }, [
      el("thead", null, [el("tr", null, head.map(function (h) { return el("th", { text: h }); }))]),
      el("tbody", null, rows.map(function (r) { return el("tr", null, r.map(function (v, i) { return el("td", { text: v == null ? "" : String(v), cls: i === 0 ? "c" : "" }); })); }))
    ]);
  }
  function buildPrint() {
    var h = state.header, s = F.summary(state), out = $("printout");
    out.textContent = "";
    var title = (h.partNumber || "—") + " rev " + (h.partRev || "—") + " · FAI report " + (h.reportNumber || "—");
    out.appendChild(el("h1", { text: "First Article Inspection Report" }));
    out.appendChild(el("p", { cls: "pmeta", text: title + " · Result: " + VERDICT[s.verdict] + " (" + s.pass + " pass, " + s.fail + " fail, " + (s.pending + s.error) + " open, " + s.ref + " ref)" }));
    out.appendChild(el("h2", { text: "Form 1 — Part number accountability" }));
    out.appendChild(kv([
      ["Part number", h.partNumber, "Part name", h.partName],
      ["Serial number", h.serialNumber, "FAI report number", h.reportNumber],
      ["Part revision", h.partRev, "Drawing number", h.drawingNumber],
      ["Drawing revision", h.drawingRev, "Additional changes", h.additionalChanges],
      ["Manufacturing process reference", h.processRef, "Organization name", h.orgName],
      ["Supplier code", h.supplierCode, "Purchase order number", h.poNumber],
      ["Detail / assembly", h.detailAssembly === "assembly" ? "Assembly" : "Detail", "Full / partial FAI", h.faiType === "partial" ? "Partial FAI" : "Full FAI"],
      ["Reason for partial FAI", h.faiType === "partial" ? h.partialReason : "N/A", "Customer", h.customer],
      ["Prepared by / date", [h.preparedBy, h.preparedDate].filter(Boolean).join(" · "), "Approved by / date", [h.approvedBy, h.approvedDate].filter(Boolean).join(" · ")]
    ]));
    out.appendChild(el("h2", { text: "Form 2 — Product accountability: raw material, special processes, functional testing" }));
    var K = { material: "Material", process: "Special process", test: "Functional test" };
    out.appendChild(state.products.length ? grid(["Type", "Material / process / test", "Specification no.", "Code / grade", "Supplier", "Customer approval verified", "Certificate / report no."],
      state.products.map(function (p) { return [K[p.kind], p.name, p.spec, p.code, p.supplier, p.approval, p.cert]; }))
      : el("p", { text: "No material, special process or functional test entries." }));
    out.appendChild(el("h2", { cls: "pb", text: "Form 3 — Characteristic accountability, verification and compatibility evaluation" }));
    out.appendChild(el("p", { cls: "pmeta", text: "Values in " + (h.units === "in" ? "inches" : "mm") + " · " + title }));
    out.appendChild(grid(["No.", "Reference location", "Desig.", "Characteristic / requirement", "Limits", "Results", "Status", "Designed / qualified tooling", "Nonconformance no.", "Comments"],
      F.sortedChars(state).map(function (c) {
        var e = F.evaluate(c), lim = e.loText || e.hiText ? (e.loText || "—") + " … " + (e.hiText || "—") : "";
        return [c.num, F.locationOf(c, state), c.designator, [c.desc, F.requirementText(c)].filter(Boolean).join(": "), lim,
          c.type === "ref" ? "—" : c.results, F.STATUS_LABEL[e.status], c.tooling, c.ncr, c.comments];
      })));
    state.sheets.forEach(function (sh, i) {
      out.appendChild(el("h2", { cls: "pb", text: "Ballooned drawing — " + sh.name + " (" + (i + 1) + " of " + state.sheets.length + ")" }));
      var st = el("div", { cls: "pstage" });
      if (sh.img) st.appendChild(el("img", { src: sh.img, alt: sh.name }));
      else st.appendChild(el("div", { cls: "pblank", text: "No drawing image on this sheet" }));
      state.chars.forEach(function (c) {
        if (c.sheet !== i || c.x === null) return;
        var b = el("span", { cls: "balloon s-" + F.evaluate(c).status, text: c.num });
        b.style.left = (c.x * 100) + "%"; b.style.top = (c.y * 100) + "%"; st.appendChild(b);
      });
      out.appendChild(st);
    });
    out.appendChild(el("p", { cls: "pfoot", text: "AS9102-style layout generated with the Open MSME FAI report builder. Use your customer's form where one is required." }));
  }

  // ---------- render all ----------
  function renderAll() { renderHeader(); renderSheets(); renderTable(); renderProducts(); refresh(); }

  // ---------- events ----------
  document.querySelectorAll("[data-h]").forEach(function (n) {
    n.addEventListener(n.tagName === "SELECT" ? "change" : "input", function () {
      state.header[n.getAttribute("data-h")] = n.value;
      if (n.id === "h-faiType" || n.id === "h-units") renderHeader();
      save(); refresh();
    });
  });

  ["g-cols", "g-rows", "g-numFrom", "g-letterFrom"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      state.grid = F.gridOf({ cols: $("g-cols").value, rows: $("g-rows").value, numFrom: $("g-numFrom").value, letterFrom: $("g-letterFrom").value });
      save(); renderHeader(); renderOverlay(); renderTable();
    });
  });
  $("g-show").addEventListener("change", renderOverlay);

  function setMode(m) {
    mode = m;
    $("m-place").setAttribute("aria-pressed", String(m === "place"));
    $("m-move").setAttribute("aria-pressed", String(m === "move"));
    $("stage").classList.toggle("placing", m === "place");
  }
  $("m-place").addEventListener("click", function () { setMode("place"); });
  $("m-move").addEventListener("click", function () { setMode("move"); });

  var ov = $("overlay");
  ov.addEventListener("pointerdown", onPointerDown);
  ov.addEventListener("pointermove", onPointerMove);
  ov.addEventListener("pointerup", onPointerUp);
  ov.addEventListener("pointercancel", function () { drag = null; });
  ov.addEventListener("keydown", onBalloonKey);

  $("s-select").addEventListener("change", function () { cur = Number(this.value) || 0; renderSheets(); });
  $("s-name").addEventListener("input", function () {
    state.sheets[cur].name = this.value.slice(0, 60) || "Sheet " + (cur + 1);
    $("s-select").options[cur].textContent = (cur + 1) + ". " + state.sheets[cur].name; save();
  });
  $("s-add").addEventListener("click", function () {
    state.sheets.push({ name: "Sheet " + (state.sheets.length + 1), img: "" });
    cur = state.sheets.length - 1; save(); renderSheets(); renderTable();
  });
  $("s-remove").addEventListener("click", function () {
    if (state.sheets.length < 2) return;
    var on = state.chars.filter(function (c) { return c.sheet === cur && c.x !== null; }).length;
    if (!confirm("Remove “" + state.sheets[cur].name + "”" + (on ? " and its " + on + " balloon(s)" : "") + "?")) return;
    state.chars = state.chars.filter(function (c) { return !(c.sheet === cur && c.x !== null); });
    state.chars.forEach(function (c) { if (c.sheet > cur) c.sheet--; else if (c.sheet === cur) c.sheet = 0; });
    state.sheets.splice(cur, 1); cur = Math.max(0, cur - 1);
    save(); renderAll();
  });
  $("s-load").addEventListener("click", function () { $("f-img").click(); });
  $("f-img").addEventListener("change", function () {
    var f = this.files && this.files[0]; this.value = "";
    if (!f) return;
    if (IMG_TYPES.indexOf(f.type) < 0) { alert("Use a PNG, JPG, WebP, GIF or SVG image. Export PDF drawings to an image first."); return; }
    if (f.size > MAX_IMG) { alert("That image is over 15 MB — export the drawing at a lower resolution."); return; }
    var rd = new FileReader();
    rd.onload = function () { state.sheets[cur].img = String(rd.result); save(); renderSheets(); };
    rd.onerror = function () { alert("Could not read that file."); };
    rd.readAsDataURL(f);
  });

  $("b-renumber").addEventListener("click", function () {
    state.chars = F.renumber(state.chars, state.grid); save(); renderTable(); renderOverlay(); refresh();
  });
  $("b-addrow").addEventListener("click", function () { addChar(null); });

  var tb = $("chars");
  function onCharEdit(e) {
    var t = e.target, f = t.getAttribute("data-f"); if (!f) return;
    var tr = t.closest("tr"), c = find(tr.getAttribute("data-id")); if (!c) return;
    c[f] = t.value;
    if (f === "type") {
      if (c.type === "attr" || c.type === "ref") c.results = c.type === "ref" ? "" : (/^(accept|reject)/i.test(c.results) ? c.results : "");
      var nr = rowFor(c); tr.replaceWith(nr);
      var s = nr.querySelector("[data-f=type]"); if (s) s.focus();
      renderOverlay();
    } else updateRow(c.id);
    save(); refresh();
  }
  tb.addEventListener("input", onCharEdit);
  tb.addEventListener("change", function (e) { if (e.target.tagName === "SELECT") onCharEdit(e); });
  tb.addEventListener("focusin", function (e) {
    var tr = e.target.closest("tr[data-id]");
    if (tr && selected !== tr.getAttribute("data-id")) select(tr.getAttribute("data-id"), false);
  });
  tb.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act=rm]"); if (!b) return;
    var id = b.closest("tr").getAttribute("data-id"), c = find(id);
    if ((c.results || c.desc) && !confirm("Remove characteristic " + c.num + "? Numbering will show a gap until you renumber.")) return;
    state.chars = state.chars.filter(function (x) { return x.id !== id; });
    save(); renderTable(); renderOverlay(); refresh();
  });

  var pb = $("prods");
  function onProdEdit(e) {
    var f = e.target.getAttribute("data-p"); if (!f) return;
    state.products[Number(e.target.closest("tr").getAttribute("data-i"))][f] = e.target.value; save();
  }
  pb.addEventListener("input", onProdEdit);
  pb.addEventListener("change", onProdEdit);
  pb.addEventListener("click", function (e) {
    if (!e.target.closest("[data-act=rmp]")) return;
    state.products.splice(Number(e.target.closest("tr").getAttribute("data-i")), 1); save(); renderProducts();
  });
  $("b-addprod").addEventListener("click", function () {
    state.products.push({ kind: "material", name: "", spec: "", code: "", supplier: "", approval: "", cert: "" });
    save(); renderProducts();
    var rows = pb.querySelectorAll("tr"); rows[rows.length - 1].querySelector("[data-p=name]").focus();
  });

  $("b-example").addEventListener("click", function () {
    if (state.chars.length && !confirm("Replace the current report with the example?")) return;
    state = F.normalizeReport(EXAMPLE); cur = 0; selected = null; save(); renderAll();
  });
  $("b-new").addEventListener("click", function () {
    if (state.chars.length && !confirm("Start a new, empty report? Save the current one first if you need it.")) return;
    state = F.emptyReport(); cur = 0; selected = null; save(); renderAll();
  });
  $("b-json").addEventListener("click", function () { download(fileBase() + ".json", "application/json", JSON.stringify(state, null, 1)); });
  $("b-csv").addEventListener("click", function () { download(fileBase() + "-form3.csv", "text/csv;charset=utf-8", "﻿" + F.toCSV(state)); });
  $("b-import").addEventListener("click", function () { $("f-import").click(); });
  $("f-import").addEventListener("change", function () {
    var f = this.files && this.files[0]; this.value = "";
    if (!f) return;
    f.text().then(function (t) {
      state = F.normalizeReport(JSON.parse(t)); cur = 0; selected = null; save(); renderAll();
    }).catch(function (err) { alert("Could not open that file: " + err.message); });
  });
  $("b-print").addEventListener("click", function () { buildPrint(); window.print(); });
  window.addEventListener("beforeprint", buildPrint);

  // ---------- start ----------
  state = load();
  state.chars.forEach(function (c) { if (!c.id || find(c.id) !== c) c.id = newId(); }); // unique ids
  renderAll();
})();
