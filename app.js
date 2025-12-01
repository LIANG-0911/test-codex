const state = {
  map: null,
  layers: {},
  videoStream: null,
  orientation: { heading: null, pitch: null, roll: null },
  position: { lat: null, lng: null, accuracy: null, altitude: null },
  burstActive: false,
  burstId: null,
  records: [],
  db: null,
};

const mapDefaults = {
  xyz: {
    name: "OpenStreetMap",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    options: { attribution: "© OpenStreetMap" },
  },
};

window.addEventListener("DOMContentLoaded", async () => {
  initMap();
  bindUI();
  initOrientation();
  watchPosition();
  await initDB();
  await loadRecords();
  restoreFields();
});

function initMap() {
  state.map = L.map("map").setView([35, 103], 5);
  const base = L.tileLayer(mapDefaults.xyz.url, mapDefaults.xyz.options).addTo(state.map);
  state.layers[mapDefaults.xyz.name] = base;
  const picker = document.getElementById("baseLayerPicker");
  picker.append(new Option(mapDefaults.xyz.name, mapDefaults.xyz.name));
  picker.value = mapDefaults.xyz.name;

  picker.addEventListener("change", () => {
    Object.values(state.layers).forEach((layer) => state.map.removeLayer(layer));
    const selected = state.layers[picker.value];
    if (selected) selected.addTo(state.map);
  });
}

function addXYZ() {
  const url = prompt("请输入 XYZ 模板，例如 https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png");
  if (!url) return;
  const name = prompt("图层名称", "XYZ 自定义") || "自定义 XYZ";
  const layer = L.tileLayer(url, { maxZoom: 19 });
  state.layers[name] = layer;
  document.getElementById("baseLayerPicker").append(new Option(name, name));
}

class WMTSTileLayer extends L.TileLayer {
  getTileUrl(coords) {
    const data = { ...this.options, s: this._getSubdomain(coords) };
    const tileMatrix = this.options.tileMatrixPrefix
      ? `${this.options.tileMatrixPrefix}${coords.z}`
      : coords.z;
    const replacements = {
      TileMatrix: tileMatrix,
      TileRow: coords.y,
      TileCol: coords.x,
      z: coords.z,
      x: coords.x,
      y: coords.y,
    };
    const template = L.Util.template(this._url, data);
    return template.replace(/{(TileMatrix|TileRow|TileCol)}/g, (_, key) => replacements[key]);
  }
}

function addWMTS() {
  const url = prompt("WMTS 模板，如 https://example.com/wmts?layer=vec&tilematrix={TileMatrix}&tilerow={TileRow}&tilecol={TileCol}&format=image/png");
  if (!url) return;
  const name = prompt("图层名称", "WMTS") || "WMTS";
  const layer = new WMTSTileLayer(url, { maxZoom: 20, tileMatrixPrefix: "" });
  state.layers[name] = layer;
  document.getElementById("baseLayerPicker").append(new Option(name, name));
}

function addTDT() {
  const key = prompt("天地图密钥（ak）", "");
  const baseUrl = "https://t{s}.tianditu.gov.cn/vec_w/wmts?tk=" + key;
  const url =
    baseUrl +
    "&SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={TileMatrix}&TILEROW={TileRow}&TILECOL={TileCol}";
  const name = key ? "天地图矢量" : "天地图示例";
  const layer = new WMTSTileLayer(url, { maxZoom: 18, subdomains: "01234567" });
  state.layers[name] = layer;
  document.getElementById("baseLayerPicker").append(new Option(name, name));
}

function bindUI() {
  document.getElementById("startCamera").addEventListener("click", startCamera);
  document.getElementById("capture").addEventListener("click", capturePhoto);
  document.getElementById("addField").addEventListener("click", addFieldRow);
  document.getElementById("exportGeoJSON").addEventListener("click", exportGeoJSON);
  document.getElementById("exportCSV").addEventListener("click", exportCSV);
  document.getElementById("addXYZ").addEventListener("click", addXYZ);
  document.getElementById("addWMTS").addEventListener("click", addWMTS);
  document.getElementById("addTDT").addEventListener("click", addTDT);
  document.getElementById("beginBurst").addEventListener("click", beginBurst);
  document.getElementById("endBurst").addEventListener("click", endBurst);
}

async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const video = document.getElementById("camera");
    video.srcObject = stream;
    state.videoStream = stream;
    document.getElementById("capture").disabled = false;
    resizeOverlay();
    window.addEventListener("resize", resizeOverlay);
  } catch (err) {
    alert("无法启动相机：" + err.message);
  }
}

function resizeOverlay() {
  const video = document.getElementById("camera");
  const overlay = document.getElementById("overlay");
  overlay.width = video.clientWidth;
  overlay.height = video.clientHeight;
}

function initOrientation() {
  if (window.DeviceOrientationEvent) {
    window.addEventListener("deviceorientation", (e) => {
      const heading = e.alpha != null ? e.alpha.toFixed(1) : null;
      const pitch = e.beta != null ? e.beta.toFixed(1) : null;
      const roll = e.gamma != null ? e.gamma.toFixed(1) : null;
      state.orientation = { heading, pitch, roll };
      updateHUD();
      drawOverlay();
    });
  }
}

function watchPosition() {
  if (!navigator.geolocation) return;
  navigator.geolocation.watchPosition(
    (pos) => {
      const { latitude, longitude, accuracy, altitude } = pos.coords;
      state.position = {
        lat: latitude,
        lng: longitude,
        accuracy: accuracy ? accuracy.toFixed(1) + "m" : "--",
        altitude: altitude != null ? altitude.toFixed(1) + "m" : "--",
      };
      updateHUD();
      if (state.map) {
        const center = [latitude, longitude];
        state.map.setView(center, Math.max(state.map.getZoom(), 16));
      }
    },
    (err) => console.warn("定位失败", err),
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 8000 }
  );
}

function updateHUD() {
  const { lat, lng, accuracy, altitude } = state.position;
  const { heading, pitch, roll } = state.orientation;
  document.getElementById("position").textContent = lat ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : "--";
  document.getElementById("accuracy").textContent = accuracy || "--";
  document.getElementById("altitude").textContent = altitude || "--";
  document.getElementById("heading").textContent = heading ?? "--";
  document.getElementById("pitch").textContent = pitch ?? "--";
  document.getElementById("roll").textContent = roll ?? "--";
}

function drawOverlay() {
  const canvas = document.getElementById("overlay");
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const { heading, pitch, roll } = state.orientation;
  ctx.strokeStyle = "rgba(56,189,248,0.8)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(canvas.width / 2, canvas.height / 2, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = "14px Inter";
  ctx.fillStyle = "#e5e7eb";
  ctx.fillText(`Heading ${heading ?? "--"}`, 10, 20);
  ctx.fillText(`Pitch ${pitch ?? "--"}`, 10, 40);
  ctx.fillText(`Roll ${roll ?? "--"}`, 10, 60);
}

function getCustomFieldData() {
  const fields = [];
  document.querySelectorAll(".custom-field-item").forEach((row) => {
    const name = row.querySelector(".field-name").value.trim();
    if (!name) return;
    const type = row.querySelector(".field-type").value;
    const options = row.querySelector(".field-options").value;
    const value = row.querySelector(".field-value").value;
    fields.push({ name, type, options, value });
  });
  localStorage.setItem("geosurvey_fields", JSON.stringify(fields));
  return fields;
}

function restoreFields() {
  const saved = localStorage.getItem("geosurvey_fields");
  if (!saved) return addFieldRow();
  const list = JSON.parse(saved);
  list.forEach((f) => addFieldRow(f));
}

function addFieldRow(defaults = {}) {
  const template = document.getElementById("fieldTemplate");
  const clone = template.content.cloneNode(true);
  const row = clone.querySelector(".custom-field-item");
  row.querySelector(".field-name").value = defaults.name || "";
  row.querySelector(".field-type").value = defaults.type || "text";
  row.querySelector(".field-options").value = defaults.options || "";
  row.querySelector(".field-value").value = defaults.value || "";
  row.querySelector(".remove-field").addEventListener("click", () => row.remove());
  document.getElementById("customFields").append(row);
}

async function capturePhoto() {
  const video = document.getElementById("camera");
  if (!video.srcObject) return alert("请先启动相机");

  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  const fields = getCustomFieldData();
  const stamp = new Date();
  const watermark = buildWatermark(ctx, canvas.width, canvas.height, fields, stamp);

  const photoData = canvas.toDataURL("image/jpeg", 0.9);
  await saveRecord(photoData, fields, stamp, watermark);
  renderRecords();
}

function buildWatermark(ctx, width, height, fields, stamp) {
  const padding = 16;
  const lineHeight = 24;
  const project = document.getElementById("projectName").value || "未命名项目";
  const { lat, lng, accuracy, altitude } = state.position;
  const { heading, pitch, roll } = state.orientation;

  const lines = [
    `时间：${stamp.toLocaleString()}`,
    `坐标：${lat?.toFixed(6) ?? "--"}, ${lng?.toFixed(6) ?? "--"} | 精度 ${accuracy ?? "--"} | 海拔 ${altitude ?? "--"}`,
    `方位：${heading ?? "--"}°  俯仰：${pitch ?? "--"}°  横滚：${roll ?? "--"}°`,
  ];
  fields.forEach((f) => lines.push(`${f.name}：${f.value || "--"}`));

  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(0, height - (lines.length + 1) * lineHeight - padding * 2, width, (lines.length + 1) * lineHeight + padding * 2);

  ctx.fillStyle = "white";
  ctx.font = "18px Inter";
  ctx.fillText(project, padding + 10, height - (lines.length + 1) * lineHeight - padding + lineHeight);

  ctx.font = "15px Inter";
  lines.forEach((text, idx) => ctx.fillText(text, padding, height - (lines.length - idx) * lineHeight));

  ctx.fillStyle = "#2563eb";
  ctx.fillRect(padding - 6, height - (lines.length + 1) * lineHeight - padding * 2 + 4, ctx.measureText(project).width + 24, lineHeight + 12);
  ctx.fillStyle = "white";
  ctx.font = "bold 16px Inter";
  ctx.fillText(project, padding, height - (lines.length + 1) * lineHeight - padding + 6);

  return { project, lines };
}

async function initDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("geosurvey-camera", 1);
    req.onerror = () => reject(req.error);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("records", { keyPath: "id" });
    };
    req.onsuccess = () => {
      state.db = req.result;
      resolve();
    };
  });
}

function saveToDB(record) {
  return new Promise((resolve, reject) => {
    const tx = state.db.transaction("records", "readwrite");
    tx.objectStore("records").put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function loadRecords() {
  return new Promise((resolve) => {
    const tx = state.db.transaction("records", "readonly");
    const req = tx.objectStore("records").getAll();
    req.onsuccess = () => {
      state.records = req.result || [];
      renderRecords();
      resolve();
    };
  });
}

async function saveRecord(photoData, fields, stamp, watermark) {
  const id = crypto.randomUUID();
  const { lat, lng, accuracy, altitude } = state.position;
  const { heading, pitch, roll } = state.orientation;
  const mode = document.getElementById("modeSelect").value;
  const burstId = state.burstActive ? state.burstId : id;

  const record = {
    id,
    burstId,
    mode,
    timestamp: stamp.toISOString(),
    position: { lat, lng, accuracy, altitude },
    orientation: { heading, pitch, roll },
    project: document.getElementById("projectName").value || "未命名项目",
    fields,
    watermark,
    photos: [photoData],
  };
  state.records.push(record);
  await saveToDB(record);
}

function renderRecords() {
  const container = document.getElementById("records");
  container.innerHTML = "";
  state.records
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .forEach((rec) => {
      const card = document.createElement("div");
      card.className = "record-card";
      const header = document.createElement("div");
      header.className = "record-header";
      const title = document.createElement("div");
      title.innerHTML = `<span class="badge">${rec.project}</span>`;
      const meta = document.createElement("div");
      meta.className = "record-meta";
      meta.textContent = `${new Date(rec.timestamp).toLocaleString()} | ${rec.position.lat?.toFixed(6) ?? "--"}, ${rec.position.lng?.toFixed(6) ?? "--"}`;
      header.append(title, meta);

      const tags = document.createElement("div");
      tags.className = "record-meta";
      tags.innerHTML = `模式：<span class="tag">${rec.mode}</span>  方位 ${rec.orientation.heading ?? "--"}°  俯仰 ${rec.orientation.pitch ?? "--"}°  横滚 ${rec.orientation.roll ?? "--"}°`;

      const fields = document.createElement("div");
      fields.className = "record-meta";
      fields.textContent = rec.fields.map((f) => `${f.name}:${f.value || "--"}`).join(" · ");

      const photos = document.createElement("div");
      photos.className = "record-photos";
      rec.photos.forEach((p) => {
        const img = document.createElement("img");
        img.src = p;
        photos.appendChild(img);
      });

      card.append(header, tags, fields, photos);
      container.appendChild(card);
    });
}

function beginBurst() {
  state.burstActive = true;
  state.burstId = crypto.randomUUID();
  document.getElementById("endBurst").disabled = false;
  document.getElementById("beginBurst").disabled = true;
}

function endBurst() {
  state.burstActive = false;
  state.burstId = null;
  document.getElementById("endBurst").disabled = true;
  document.getElementById("beginBurst").disabled = false;
}

function geojsonFeature(rec) {
  return {
    type: "Feature",
    geometry: {
      type: "Point",
      coordinates: [rec.position.lng, rec.position.lat],
    },
    properties: {
      id: rec.id,
      project: rec.project,
      mode: rec.mode,
      timestamp: rec.timestamp,
      accuracy: rec.position.accuracy,
      altitude: rec.position.altitude,
      heading: rec.orientation.heading,
      pitch: rec.orientation.pitch,
      roll: rec.orientation.roll,
      fields: Object.fromEntries(rec.fields.map((f) => [f.name, f.value])),
    },
  };
}

function exportGeoJSON() {
  const features = state.records.map(geojsonFeature);
  const blob = new Blob([JSON.stringify({ type: "FeatureCollection", features }, null, 2)], {
    type: "application/geo+json",
  });
  download(blob, `geosurvey-${Date.now()}.geojson`);
}

function exportCSV() {
  const header = [
    "id",
    "project",
    "mode",
    "timestamp",
    "lat",
    "lng",
    "accuracy",
    "altitude",
    "heading",
    "pitch",
    "roll",
    "fields",
  ];
  const rows = state.records.map((r) => [
    r.id,
    r.project,
    r.mode,
    r.timestamp,
    r.position.lat,
    r.position.lng,
    r.position.accuracy,
    r.position.altitude,
    r.orientation.heading,
    r.orientation.pitch,
    r.orientation.roll,
    JSON.stringify(Object.fromEntries(r.fields.map((f) => [f.name, f.value]))),
  ]);
  const csv = [header, ...rows]
    .map((row) => row.map((cell) => `"${(cell ?? "").toString().replace(/"/g, '""')}"`).join(","))
    .join("\n");
  download(new Blob([csv], { type: "text/csv" }), `geosurvey-${Date.now()}.csv`);
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
