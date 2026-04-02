const state = {
  position: null,
  orientation: { azimuth: null, pitch: null, roll: null },
  fields: [
    { id: crypto.randomUUID(), name: "项目名称", type: "text", options: [] },
    { id: crypto.randomUUID(), name: "地类", type: "text", options: [] },
    { id: crypto.randomUUID(), name: "树种", type: "text", options: [] },
  ],
  fieldValues: {},
  db: null,
  map: null,
  pointLayer: null,
};

const els = {
  video: document.getElementById("video"),
  canvas: document.getElementById("captureCanvas"),
  startCamera: document.getElementById("startCamera"),
  captureBtn: document.getElementById("captureBtn"),
  azimuthVal: document.getElementById("azimuthVal"),
  pitchVal: document.getElementById("pitchVal"),
  rollVal: document.getElementById("rollVal"),
  coordVal: document.getElementById("coordVal"),
  altVal: document.getElementById("altVal"),
  accVal: document.getElementById("accVal"),
  compassNeedle: document.getElementById("compassNeedle"),
  dynamicFields: document.getElementById("dynamicFields"),
  records: document.getElementById("records"),
  captureMode: document.getElementById("captureMode"),
  seriesId: document.getElementById("seriesId"),
  openSettings: document.getElementById("openSettings"),
  closeSettings: document.getElementById("closeSettings"),
  settingsDialog: document.getElementById("settingsDialog"),
  fieldName: document.getElementById("fieldName"),
  fieldType: document.getElementById("fieldType"),
  fieldOptions: document.getElementById("fieldOptions"),
  addField: document.getElementById("addField"),
  fieldList: document.getElementById("fieldList"),
  exportGeojson: document.getElementById("exportGeojson"),
  exportCsv: document.getElementById("exportCsv"),
  basemapSelect: document.getElementById("basemapSelect"),
};

init();

async function init() {
  initMap();
  state.db = await openDB();
  watchLocation();
  watchOrientation();
  renderFields();
  await renderRecords();
  bindEvents();
}

function bindEvents() {
  els.startCamera.addEventListener("click", startCamera);
  els.captureBtn.addEventListener("click", capturePhoto);
  els.openSettings.addEventListener("click", () => {
    renderFieldList();
    els.settingsDialog.showModal();
  });
  els.closeSettings.addEventListener("click", () => els.settingsDialog.close());
  els.addField.addEventListener("click", addDynamicField);
  els.exportGeojson.addEventListener("click", exportGeoJSON);
  els.exportCsv.addEventListener("click", exportCSV);
  els.basemapSelect.addEventListener("change", switchBaseLayer);
}

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" } },
    audio: false,
  });
  els.video.srcObject = stream;
}

function watchLocation() {
  navigator.geolocation.watchPosition((pos) => {
    state.position = pos;
    const { latitude, longitude, altitude, accuracy, heading } = pos.coords;
    if (heading != null && !Number.isNaN(heading)) state.orientation.azimuth = heading;
    els.coordVal.textContent = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
    els.altVal.textContent = altitude ? altitude.toFixed(1) : "--";
    els.accVal.textContent = accuracy ? accuracy.toFixed(1) : "--";
    syncHUD();
    centerMap(longitude, latitude);
  }, console.error, { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 });
}

function watchOrientation() {
  if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
    document.body.addEventListener("click", async () => {
      try { await DeviceOrientationEvent.requestPermission(); } catch (_e) {}
    }, { once: true });
  }
  window.addEventListener("deviceorientation", (e) => {
    const azimuth = e.webkitCompassHeading ?? e.alpha;
    state.orientation.azimuth = normalizeAngle(azimuth);
    state.orientation.pitch = e.beta;
    state.orientation.roll = e.gamma;
    syncHUD();
  });
}

function syncHUD() {
  const { azimuth, pitch, roll } = state.orientation;
  els.azimuthVal.textContent = formatNum(azimuth);
  els.pitchVal.textContent = formatNum(pitch);
  els.rollVal.textContent = formatNum(roll);
  if (azimuth != null) {
    els.compassNeedle.style.transform = `translateX(-50%) rotate(${azimuth}deg)`;
  }
}

function renderFields() {
  els.dynamicFields.innerHTML = "";
  state.fields.forEach((field) => {
    const row = document.createElement("div");
    row.className = "field-row";
    const label = document.createElement("label");
    label.textContent = field.name;
    let input;
    if (field.type === "select") {
      input = document.createElement("select");
      field.options.forEach((opt) => {
        const option = document.createElement("option");
        option.value = opt;
        option.textContent = opt;
        input.append(option);
      });
    } else {
      input = document.createElement("input");
      input.type = field.type;
    }
    input.value = state.fieldValues[field.id] ?? "";
    input.addEventListener("input", () => {
      state.fieldValues[field.id] = input.value;
    });
    row.append(label, input);
    els.dynamicFields.append(row);
  });
}

async function capturePhoto() {
  if (!state.position) return alert("定位尚未就绪");
  const w = els.video.videoWidth;
  const h = els.video.videoHeight;
  if (!w || !h) return alert("相机尚未启动");
  els.canvas.width = w;
  els.canvas.height = h;
  const ctx = els.canvas.getContext("2d");
  ctx.drawImage(els.video, 0, 0, w, h);

  const record = buildRecord();
  drawWatermark(ctx, record, w, h);
  record.imageDataUrl = els.canvas.toDataURL("image/jpeg", 0.92);
  await putRecord(state.db, record);
  addMapPoint(record);
  await renderRecords();
}

function buildRecord() {
  const { latitude, longitude, altitude, accuracy } = state.position.coords;
  const attrs = {};
  state.fields.forEach((f) => {
    attrs[f.name] = state.fieldValues[f.id] ?? "";
  });
  const mode = els.captureMode.value;
  return {
    id: crypto.randomUUID(),
    mode,
    seriesId: mode === "series" ? (els.seriesId.value || crypto.randomUUID()) : null,
    timestamp: new Date().toISOString(),
    latitude,
    longitude,
    altitude,
    accuracy,
    azimuth: state.orientation.azimuth,
    pitch: state.orientation.pitch,
    roll: state.orientation.roll,
    attributes: attrs,
  };
}

function drawWatermark(ctx, record, w, h) {
  const projectName = record.attributes["项目名称"] || "未命名项目";
  const pad = 12;
  ctx.fillStyle = "rgba(0,0,0,0.38)";
  ctx.fillRect(0, h - 135, w, 135);

  ctx.fillStyle = "#1f5fd0";
  ctx.fillRect(pad, h - 125, 130, 30);
  ctx.fillStyle = "#fff";
  ctx.font = "bold 16px sans-serif";
  ctx.fillText(projectName.slice(0, 10), pad + 8, h - 104);

  ctx.font = "14px monospace";
  const lines = [
    `时间 ${record.timestamp}`,
    `经纬度 ${record.latitude.toFixed(6)}, ${record.longitude.toFixed(6)}`,
    `高程 ${formatNum(record.altitude)}m 精度 ${formatNum(record.accuracy)}m`,
    `方位 ${formatNum(record.azimuth)}° 俯仰 ${formatNum(record.pitch)}° 横滚 ${formatNum(record.roll)}°`,
  ];
  let y = h - 82;
  lines.forEach((line) => {
    ctx.fillStyle = "#fff";
    ctx.fillText(line, pad, y);
    y += 20;
  });
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("geo-field-camera", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("records", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function putRecord(db, record) {
  return txStore(db, "readwrite", (store) => store.put(record));
}

function getAllRecords(db) {
  return txStore(db, "readonly", (store) => store.getAll());
}

function txStore(db, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("records", mode);
    const store = tx.objectStore("records");
    const req = action(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function renderRecords() {
  const records = await getAllRecords(state.db);
  els.records.innerHTML = "";
  clearMapPoints();
  records.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  records.forEach((record) => {
    const card = document.createElement("div");
    card.className = "record-card";
    card.innerHTML = `
      <img src="${record.imageDataUrl}" alt="现场照片" />
      <div>${record.timestamp.replace("T", " ").slice(0, 19)}</div>
      <div>${record.latitude.toFixed(5)}, ${record.longitude.toFixed(5)}</div>
      <div>${record.mode === "single" ? "单拍" : `连拍/${record.seriesId.slice(0, 6)}`}</div>
    `;
    els.records.append(card);
    addMapPoint(record);
  });
}

async function exportGeoJSON() {
  const records = await getAllRecords(state.db);
  const fc = {
    type: "FeatureCollection",
    features: records.map((r) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [r.longitude, r.latitude] },
      properties: {
        id: r.id,
        mode: r.mode,
        seriesId: r.seriesId,
        timestamp: r.timestamp,
        altitude: r.altitude,
        accuracy: r.accuracy,
        azimuth: r.azimuth,
        pitch: r.pitch,
        roll: r.roll,
        ...r.attributes,
      },
    })),
  };
  downloadFile(JSON.stringify(fc, null, 2), "records.geojson", "application/geo+json");
}

async function exportCSV() {
  const records = await getAllRecords(state.db);
  const customCols = [...new Set(records.flatMap((r) => Object.keys(r.attributes || {})))];
  const header = ["id", "mode", "seriesId", "timestamp", "longitude", "latitude", "altitude", "accuracy", "azimuth", "pitch", "roll", ...customCols];
  const rows = records.map((r) => {
    const vals = [r.id, r.mode, r.seriesId || "", r.timestamp, r.longitude, r.latitude, r.altitude, r.accuracy, r.azimuth, r.pitch, r.roll, ...customCols.map((c) => r.attributes?.[c] ?? "")];
    return vals.map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`).join(",");
  });
  const csv = [header.join(","), ...rows].join("\n");
  downloadFile(csv, "records.csv", "text/csv;charset=utf-8");
}

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function addDynamicField() {
  const name = els.fieldName.value.trim();
  if (!name) return;
  const type = els.fieldType.value;
  const options = type === "select" ? els.fieldOptions.value.split(",").map((x) => x.trim()).filter(Boolean) : [];
  state.fields.push({ id: crypto.randomUUID(), name, type, options });
  els.fieldName.value = "";
  els.fieldOptions.value = "";
  renderFields();
  renderFieldList();
}

function renderFieldList() {
  els.fieldList.innerHTML = "";
  state.fields.forEach((f, idx) => {
    const li = document.createElement("li");
    li.textContent = `${f.name} (${f.type}${f.options.length ? `: ${f.options.join("/")}` : ""})`;
    const del = document.createElement("button");
    del.textContent = "删除";
    del.addEventListener("click", () => {
      state.fields.splice(idx, 1);
      renderFields();
      renderFieldList();
    });
    li.append(" ", del);
    els.fieldList.append(li);
  });
}

function normalizeAngle(v) {
  if (v == null || Number.isNaN(v)) return null;
  return ((v % 360) + 360) % 360;
}

function formatNum(v) {
  return v == null || Number.isNaN(v) ? "--" : Number(v).toFixed(1);
}

function initMap() {
  const vectorSrc = new ol.source.Vector();
  state.pointLayer = new ol.layer.Vector({
    source: vectorSrc,
    style: new ol.style.Style({
      image: new ol.style.Circle({
        radius: 5,
        fill: new ol.style.Fill({ color: "#ff3b30" }),
        stroke: new ol.style.Stroke({ color: "#fff", width: 1 }),
      }),
    }),
  });

  state.map = new ol.Map({
    target: "map",
    layers: [getBaseLayer("tiandituVec"), state.pointLayer],
    view: new ol.View({ center: ol.proj.fromLonLat([116.3913, 39.9075]), zoom: 13 }),
  });
}

function getBaseLayer(type) {
  if (type === "xyz") {
    return new ol.layer.Tile({ source: new ol.source.XYZ({ url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png" }) });
  }
  if (type === "wmts") {
    const projection = ol.proj.get("EPSG:3857");
    const extent = projection.getExtent();
    const size = ol.extent.getWidth(extent) / 256;
    const resolutions = Array.from({ length: 19 }, (_, z) => size / 2 ** z);
    const matrixIds = Array.from({ length: 19 }, (_, z) => z.toString());
    return new ol.layer.Tile({
      source: new ol.source.WMTS({
        url: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/wmts.cgi",
        layer: "BlueMarble_ShadedRelief",
        matrixSet: "GoogleMapsCompatible_Level9",
        format: "image/jpeg",
        tileGrid: new ol.tilegrid.WMTS({ origin: ol.extent.getTopLeft(extent), resolutions, matrixIds }),
        style: "default",
        wrapX: true,
      }),
    });
  }
  const tiandituUrl = type === "tiandituImg"
    ? "https://t{0-7}.tianditu.gov.cn/img_w/wmts?service=wmts&request=GetTile&version=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=your_token"
    : "https://t{0-7}.tianditu.gov.cn/vec_w/wmts?service=wmts&request=GetTile&version=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=your_token";
  return new ol.layer.Tile({ source: new ol.source.XYZ({ url: tiandituUrl }) });
}

function switchBaseLayer() {
  const current = state.map.getLayers();
  current.setAt(0, getBaseLayer(els.basemapSelect.value));
}

function addMapPoint(record) {
  const feature = new ol.Feature({
    geometry: new ol.geom.Point(ol.proj.fromLonLat([record.longitude, record.latitude])),
    properties: record,
  });
  state.pointLayer.getSource().addFeature(feature);
}

function clearMapPoints() {
  state.pointLayer.getSource().clear();
}

function centerMap(lon, lat) {
  const view = state.map.getView();
  view.animate({ center: ol.proj.fromLonLat([lon, lat]), duration: 400 });
}
