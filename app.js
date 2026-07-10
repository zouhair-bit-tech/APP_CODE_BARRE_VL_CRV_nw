"use strict";

/* ============================== CONFIG ============================== */
const STORAGE_KEY = "parc_autochar_vehicles_v1";

const FIELDS = [
  { key: "code_barre", label: "Code-barre" },
  { key: "designation", label: "Désignation" },
  { key: "type", label: "Type" },
  { key: "immatriculation", label: "Immatriculation" },
  { key: "unite_detentrice", label: "Unité détentrice" },
  { key: "date_entree", label: "Date d'entrée" },
  { key: "num_c7", label: "N° C7" },
];

const RESULT_FIELDS = FIELDS.filter((f) => f.key !== "code_barre" && f.key !== "designation");

// Champs proposés au mapping CSV : code_barre est exclu car calculé automatiquement
const MAPPABLE_FIELDS = FIELDS.filter((f) => f.key !== "code_barre");

/* ---- Génération du code-barre EAN-13 à partir de l'immatriculation ---- */
function ean13CheckDigit(digits12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = parseInt(digits12[i], 10);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return ((10 - (sum % 10)) % 10).toString();
}

// Retourne un code EAN-13 (13 chiffres) à partir d'une immatriculation, ou "" si aucun chiffre.
function immatriculationToEAN13(immatriculation) {
  let digits = (immatriculation || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length > 12) digits = digits.slice(-12); // on garde les 12 derniers chiffres
  else digits = digits.padStart(12, "0");
  return digits + ean13CheckDigit(digits);
}

const GUESS_MAP = {
  code_barre: ["code_barre", "code barre", "codebarre", "barcode", "code-barre"],
  designation: ["designation", "désignation", "libelle", "libellé"],
  type: ["type", "marque"],
  immatriculation: ["immatriculation", "matricule", "immat"],
  unite_detentrice: ["unite_detentrice", "unité détentrice", "unite", "unité", "propriétaire", "proprietaire"],
  date_entree: ["date_entree", "date d'entrée", "date entree", "date"],
  num_c7: ["num_c7", "n° c7", "numero c7", "n c7", "c7"],
};

/* ============================== STATE ============================== */
let vehicles = loadVehicles();
let currentEditId = null;
let scannedVehicleCode = null;
let html5QrCode = null;
let csvParsedRows = null;
let csvParsedFields = null;
let pendingLabelVehicles = [];

/* ============================== STORAGE ============================== */
function loadVehicles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error("Erreur de lecture du stockage", e);
    return [];
  }
}

function saveVehicles() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(vehicles));
}

function genId() {
  return "v_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

/* ============================== CRUD ============================== */
function getByCode(code) {
  const c = (code || "").trim().toLowerCase();
  return vehicles.find((v) => v.code_barre.trim().toLowerCase() === c) || null;
}

function getById(id) {
  return vehicles.find((v) => v.id === id) || null;
}

function codeExists(code, excludeId) {
  const c = (code || "").trim().toLowerCase();
  return vehicles.some((v) => v.code_barre.trim().toLowerCase() === c && v.id !== excludeId);
}

function addVehicle(data) {
  const v = { id: genId(), ...emptyVehicle(), ...data };
  vehicles.push(v);
  saveVehicles();
  return v;
}

function updateVehicle(id, data) {
  const idx = vehicles.findIndex((v) => v.id === id);
  if (idx === -1) return null;
  vehicles[idx] = { ...vehicles[idx], ...data };
  saveVehicles();
  return vehicles[idx];
}

function deleteVehicles(ids) {
  vehicles = vehicles.filter((v) => !ids.includes(v.id));
  saveVehicles();
}

function emptyVehicle() {
  const obj = {};
  FIELDS.forEach((f) => (obj[f.key] = ""));
  return obj;
}

function filteredVehicles(search) {
  if (!search) return [...vehicles].sort(sortByDesignation);
  const s = search.trim().toLowerCase();
  return vehicles
    .filter((v) => FIELDS.some((f) => (v[f.key] || "").toLowerCase().includes(s)))
    .sort(sortByDesignation);
}

function sortByDesignation(a, b) {
  return (a.designation || "").localeCompare(b.designation || "");
}

function distinctUnites() {
  return new Set(vehicles.map((v) => v.unite_detentrice).filter(Boolean)).size;
}

/* ============================== INIT ============================== */
document.addEventListener("DOMContentLoaded", () => {
  initTabs();
  initScanTab();
  initListTab();
  initVehicleModal();
  initImportModal();
  initLabelModal();
  initRecalcButton();
  refreshAll();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW register failed", e));
  }
});

function refreshAll() {
  renderKPIs();
  renderTable(document.getElementById("search-input").value);
}

/* ============================== RECALCUL EAN-13 ============================== */
function initRecalcButton() {
  document.getElementById("btn-recalc").addEventListener("click", recalcAllBarcodes);
}

function recalcAllBarcodes() {
  if (!vehicles.length) {
    showToast("Aucun véhicule enregistré.");
    return;
  }
  if (!confirm(`Recalculer le code-barre EAN-13 de ${vehicles.length} véhicule(s) à partir de leur immatriculation ?`)) {
    return;
  }

  const newCodes = new Map(); // code -> [immatriculations]
  let noImmat = 0;

  vehicles.forEach((v) => {
    const code = immatriculationToEAN13(v.immatriculation);
    if (!code) {
      noImmat++;
      return;
    }
    if (!newCodes.has(code)) newCodes.set(code, []);
    newCodes.get(code).push(v.immatriculation);
  });

  const conflicts = [...newCodes.entries()].filter(([, immats]) => immats.length > 1);
  if (conflicts.length) {
    const detail = conflicts
      .slice(0, 5)
      .map(([code, immats]) => `${code} ← ${immats.join(", ")}`)
      .join("\n");
    alert(
      `Conflit : plusieurs immatriculations génèrent le même code EAN-13 :\n\n${detail}` +
        (conflicts.length > 5 ? `\n… et ${conflicts.length - 5} autre(s).` : "") +
        `\n\nCorrigez ces immatriculations avant de recalculer.`
    );
    return;
  }

  vehicles.forEach((v) => {
    const code = immatriculationToEAN13(v.immatriculation);
    if (code) v.code_barre = code;
  });
  saveVehicles();
  refreshAll();

  let msg = `Codes-barres recalculés pour ${vehicles.length - noImmat} véhicule(s).`;
  if (noImmat) msg += ` ${noImmat} véhicule(s) sans immatriculation numérique n'ont pas pu être recalculés.`;
  showToast(msg);
}

function renderKPIs() {
  document.getElementById("kpi-total").textContent = vehicles.length;
  document.getElementById("kpi-unites").textContent = distinctUnites();
}

/* ============================== TABS ============================== */
function initTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
      if (btn.dataset.tab === "scan") {
        document.getElementById("scan-input").focus();
      }
    });
  });
}

/* ============================== TOAST ============================== */
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
}

/* ============================== SCAN TAB ============================== */
function initScanTab() {
  const input = document.getElementById("scan-input");
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      handleScan(input.value);
      input.value = "";
    }
  });
  input.focus();

  document.getElementById("btn-camera-toggle").addEventListener("click", startCamera);
  document.getElementById("btn-camera-close").addEventListener("click", stopCamera);

  document.getElementById("btn-scan-edit").addEventListener("click", () => {
    const v = getByCode(scannedVehicleCode);
    if (v) openVehicleModal(v);
  });

  document.getElementById("btn-scan-label").addEventListener("click", () => {
    const v = getByCode(scannedVehicleCode);
    if (v) openLabelModal([v]);
  });
}

function handleScan(rawCode) {
  const code = (rawCode || "").trim();
  if (!code) return;
  const v = getByCode(code);
  const notFound = document.getElementById("scan-not-found");
  const resultBox = document.getElementById("scan-result");
  if (v) {
    scannedVehicleCode = v.code_barre;
    showScanResult(v);
    notFound.classList.add("hidden");
  } else {
    scannedVehicleCode = null;
    resultBox.classList.add("hidden");
    notFound.textContent = `Aucun véhicule trouvé pour le code « ${code} »`;
    notFound.classList.remove("hidden");
  }
}

function showScanResult(v) {
  document.getElementById("result-title").textContent =
    (v.designation || "(sans désignation)") + "  ·  " + v.code_barre;
  const grid = document.getElementById("result-grid");
  grid.innerHTML = "";
  RESULT_FIELDS.forEach((f) => {
    const wrap = document.createElement("div");
    const lbl = document.createElement("div");
    lbl.className = "result-field-label";
    lbl.textContent = f.label.toUpperCase();
    const val = document.createElement("div");
    val.className = "result-field-value";
    val.textContent = v[f.key] || "—";
    wrap.appendChild(lbl);
    wrap.appendChild(val);
    grid.appendChild(wrap);
  });
  document.getElementById("scan-result").classList.remove("hidden");
}

function startCamera() {
  const wrap = document.getElementById("camera-wrap");
  wrap.classList.remove("hidden");
  if (html5QrCode) return;
  html5QrCode = new Html5Qrcode("qr-reader");
  html5QrCode
    .start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 260, height: 160 } },
      (decodedText) => {
        handleScan(decodedText);
        stopCamera();
      },
      () => {} // ignore per-frame scan failures
    )
    .catch((err) => {
      showToast("Caméra indisponible : " + err);
      wrap.classList.add("hidden");
    });
}

function stopCamera() {
  const wrap = document.getElementById("camera-wrap");
  if (html5QrCode) {
    html5QrCode
      .stop()
      .then(() => html5QrCode.clear())
      .catch(() => {})
      .finally(() => {
        html5QrCode = null;
      });
  }
  wrap.classList.add("hidden");
}

/* ============================== LIST TAB ============================== */
function initListTab() {
  document.getElementById("search-input").addEventListener("input", (e) => {
    renderTable(e.target.value);
  });

  document.getElementById("check-all").addEventListener("change", (e) => {
    document.querySelectorAll(".row-check").forEach((cb) => (cb.checked = e.target.checked));
  });

  document.getElementById("btn-delete-selected").addEventListener("click", () => {
    const ids = getSelectedIds();
    if (!ids.length) {
      showToast("Sélectionnez au moins un véhicule.");
      return;
    }
    if (confirm(`Supprimer ${ids.length} véhicule(s) ? Cette action est irréversible.`)) {
      deleteVehicles(ids);
      refreshAll();
      showToast(`${ids.length} véhicule(s) supprimé(s).`);
    }
  });

  document.getElementById("btn-labels-selected").addEventListener("click", () => {
    const ids = getSelectedIds();
    const selected = ids.length ? vehicles.filter((v) => ids.includes(v.id)) : vehicles;
    openLabelModal(selected);
  });
}

function getSelectedIds() {
  return Array.from(document.querySelectorAll(".row-check:checked")).map((cb) => cb.dataset.id);
}

function renderTable(search) {
  const rows = filteredVehicles(search);
  const tbody = document.getElementById("table-body");
  tbody.innerHTML = "";
  rows.forEach((v) => {
    const tr = document.createElement("tr");

    const tdCheck = document.createElement("td");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "row-check";
    cb.dataset.id = v.id;
    tdCheck.appendChild(cb);
    tr.appendChild(tdCheck);

    FIELDS.forEach((f) => {
      const td = document.createElement("td");
      td.textContent = v[f.key] || "";
      tr.appendChild(td);
    });

    tr.addEventListener("dblclick", () => openVehicleModal(v));
    tbody.appendChild(tr);
  });
  document.getElementById("check-all").checked = false;
}

/* ============================== VEHICLE MODAL ============================== */
function initVehicleModal() {
  document.getElementById("btn-add").addEventListener("click", () => openVehicleModal(null));
  document.getElementById("btn-vehicle-cancel").addEventListener("click", closeVehicleModal);
  document.getElementById("btn-vehicle-save").addEventListener("click", saveVehicleForm);
  document.getElementById("f-immatriculation").addEventListener("input", updateCodeBarrePreview);
}

function updateCodeBarrePreview() {
  const immat = document.getElementById("f-immatriculation").value;
  const code = immatriculationToEAN13(immat);
  document.getElementById("f-code_barre").value = code || "— saisissez l'immatriculation —";
}

function openVehicleModal(v) {
  currentEditId = v ? v.id : null;
  document.getElementById("modal-vehicle-title").textContent = v ? "Modifier le véhicule" : "Ajouter un véhicule";
  FIELDS.forEach((f) => {
    if (f.key === "code_barre") return; // calculé, pas restauré depuis les données brutes
    document.getElementById("f-" + f.key).value = v ? v[f.key] || "" : "";
  });
  updateCodeBarrePreview();
  document.getElementById("modal-vehicle").classList.remove("hidden");
  document.getElementById("f-immatriculation").focus();
}

function closeVehicleModal() {
  document.getElementById("modal-vehicle").classList.add("hidden");
}

function saveVehicleForm() {
  const data = {};
  FIELDS.forEach((f) => {
    data[f.key] = document.getElementById("f-" + f.key).value.trim();
  });

  if (!data.immatriculation) {
    showToast("L'immatriculation est obligatoire (elle sert à générer le code-barre).");
    return;
  }

  const code = immatriculationToEAN13(data.immatriculation);
  if (!code) {
    showToast("Cette immatriculation ne contient aucun chiffre, impossible de générer un code EAN-13.");
    return;
  }
  data.code_barre = code;

  if (codeExists(data.code_barre, currentEditId)) {
    showToast(`Une autre immatriculation génère déjà le même code EAN-13 (${data.code_barre}). Vérifiez les doublons.`);
    return;
  }

  if (currentEditId) {
    updateVehicle(currentEditId, data);
    showToast("Véhicule modifié.");
    if (scannedVehicleCode && getById(currentEditId)) {
      const updated = getById(currentEditId);
      if (updated.code_barre.toLowerCase() === scannedVehicleCode?.toLowerCase() || true) {
        scannedVehicleCode = updated.code_barre;
        showScanResult(updated);
      }
    }
  } else {
    addVehicle(data);
    showToast("Véhicule ajouté.");
  }

  closeVehicleModal();
  refreshAll();
}

/* ============================== IMPORT CSV MODAL ============================== */
function initImportModal() {
  document.getElementById("btn-import").addEventListener("click", () => {
    resetImportModal();
    document.getElementById("modal-import").classList.remove("hidden");
  });
  document.getElementById("btn-import-cancel").addEventListener("click", () => {
    document.getElementById("modal-import").classList.add("hidden");
  });
  document.getElementById("csv-file-input").addEventListener("change", handleCsvFile);
  document.getElementById("btn-import-confirm").addEventListener("click", confirmImport);
}

function resetImportModal() {
  csvParsedRows = null;
  csvParsedFields = null;
  document.getElementById("csv-file-input").value = "";
  document.getElementById("import-mapping").classList.add("hidden");
  document.getElementById("import-status").textContent = "";
  document.getElementById("btn-import-confirm").disabled = true;
  document.getElementById("mapping-rows").innerHTML = "";
  document.getElementById("preview-table").innerHTML = "";
}

function handleCsvFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
    complete: (results) => {
      csvParsedRows = results.data;
      csvParsedFields = results.meta.fields || [];
      if (!csvParsedFields.length) {
        showToast("Impossible de lire les colonnes du fichier.");
        return;
      }
      buildMappingUI();
      buildPreviewTable();
      document.getElementById("import-mapping").classList.remove("hidden");
      document.getElementById("btn-import-confirm").disabled = false;
    },
    error: (err) => {
      showToast("Erreur de lecture CSV : " + err.message);
    },
  });
}

function buildMappingUI() {
  const container = document.getElementById("mapping-rows");
  container.innerHTML = "";
  MAPPABLE_FIELDS.forEach((f) => {
    const row = document.createElement("div");
    row.className = "mapping-row";

    const lbl = document.createElement("label");
    lbl.textContent = f.label + (f.key === "immatriculation" ? " *" : "");
    row.appendChild(lbl);

    const select = document.createElement("select");
    select.id = "map-" + f.key;
    const ignoreOpt = document.createElement("option");
    ignoreOpt.value = "";
    ignoreOpt.textContent = "— Ignorer —";
    select.appendChild(ignoreOpt);
    csvParsedFields.forEach((col) => {
      const opt = document.createElement("option");
      opt.value = col;
      opt.textContent = col;
      select.appendChild(opt);
    });

    // auto-guess
    const guesses = GUESS_MAP[f.key] || [];
    const match = csvParsedFields.find((col) => guesses.includes(col.trim().toLowerCase()));
    if (match) select.value = match;

    row.appendChild(select);
    container.appendChild(row);
  });
}

function buildPreviewTable() {
  const table = document.getElementById("preview-table");
  const thead = table.querySelector("thead");
  const tbody = table.querySelector("tbody");
  thead.innerHTML = "";
  tbody.innerHTML = "";

  const trHead = document.createElement("tr");
  csvParsedFields.forEach((col) => {
    const th = document.createElement("th");
    th.textContent = col;
    trHead.appendChild(th);
  });
  thead.appendChild(trHead);

  csvParsedRows.slice(0, 5).forEach((row) => {
    const tr = document.createElement("tr");
    csvParsedFields.forEach((col) => {
      const td = document.createElement("td");
      td.textContent = row[col] || "";
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
}

function confirmImport() {
  const mapping = {};
  MAPPABLE_FIELDS.forEach((f) => {
    mapping[f.key] = document.getElementById("map-" + f.key).value;
  });

  if (!mapping.immatriculation) {
    showToast("Le champ Immatriculation doit être associé à une colonne (nécessaire pour générer le code-barre).");
    return;
  }

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  csvParsedRows.forEach((row) => {
    const immat = (row[mapping.immatriculation] || "").trim();
    const code = immatriculationToEAN13(immat);
    if (!code) {
      skipped++;
      return;
    }
    const data = { code_barre: code };
    MAPPABLE_FIELDS.forEach((f) => {
      const col = mapping[f.key];
      data[f.key] = col ? (row[col] || "").trim() : "";
    });

    const existing = getByCode(code);
    if (existing) {
      updateVehicle(existing.id, data);
      updated++;
    } else {
      addVehicle(data);
      inserted++;
    }
  });

  const msg = `${inserted} ajouté(s), ${updated} mis à jour${skipped ? `, ${skipped} ignoré(s)` : ""}.`;
  document.getElementById("import-status").textContent = msg;
  showToast(msg);
  refreshAll();
  setTimeout(() => {
    document.getElementById("modal-import").classList.add("hidden");
  }, 900);
}

/* ============================== LABEL PRINTING ============================== */
function initLabelModal() {
  document.getElementById("btn-labels-cancel").addEventListener("click", () => {
    document.getElementById("modal-labels").classList.add("hidden");
  });
  document.getElementById("btn-labels-print").addEventListener("click", () => {
    buildAndPrintLabels(pendingLabelVehicles);
    document.getElementById("modal-labels").classList.add("hidden");
  });
}

function openLabelModal(list) {
  pendingLabelVehicles = list;
  document.querySelector("#modal-labels .hint").textContent =
    `Ceci ouvre l'aperçu d'impression pour ${list.length} étiquette(s). ` +
    `Choisissez "Enregistrer en PDF" ou imprimez directement.`;
  document.getElementById("modal-labels").classList.remove("hidden");
}

function buildAndPrintLabels(list) {
  const printArea = document.getElementById("print-area");
  printArea.innerHTML = "";
  const sheet = document.createElement("div");
  sheet.className = "label-sheet";

  list.forEach((v, i) => {
    const label = document.createElement("div");
    label.className = "label";

    const desig = document.createElement("div");
    desig.className = "l-desig";
    desig.textContent = v.designation || "(sans désignation)";
    label.appendChild(desig);

    const l1 = document.createElement("div");
    l1.className = "l-line";
    l1.textContent = `Type: ${v.type || ""}`;
    label.appendChild(l1);

    const l2 = document.createElement("div");
    l2.className = "l-line";
    l2.textContent = `Immat: ${v.immatriculation || ""}`;
    label.appendChild(l2);

    const l3 = document.createElement("div");
    l3.className = "l-line";
    l3.textContent = `Unité: ${v.unite_detentrice || ""}`;
    label.appendChild(l3);

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.id = "barcode-" + i;
    label.appendChild(svg);

    sheet.appendChild(label);
  });

  printArea.appendChild(sheet);

  list.forEach((v, i) => {
    try {
      JsBarcode("#barcode-" + i, v.code_barre || "", {
        format: "EAN13",
        displayValue: true,
        fontSize: 10,
        height: 30,
        margin: 0,
      });
    } catch (e) {
      console.warn("Barcode generation failed for", v.code_barre, e);
    }
  });

  setTimeout(() => window.print(), 150);
}
