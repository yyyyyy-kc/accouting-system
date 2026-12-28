// =========================================================
// 圖表 (圓餅圖 / 每日折線圖)、地圖選點 (Leaflet) 與匯出入模組 (js/widgets.js)
// =========================================================
import { CATEGORY_COLORS } from "./config.js";
import { $, showToast, formatMoney, formatDate, toDateInputValue } from "./ui.js";

let expenseChart = null;
let mapInstance = null;
let marker = null;
let selectedAddress = "";

// =========================================================
// 1. 消費圖表 (支援類別圓餅圖 & 每日消費總計折線圖)
// =========================================================
function buildDailySeries(records = []) {
  const dailyMap = new Map();
  let minDay = null;
  let maxDay = null;

  records.forEach(r => {
    if (r.excludeFromTotal) return;
    const d = new Date(r.time);
    if (isNaN(d.getTime())) return;
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const key = toDateInputValue(dayStart);
    const amt = Number(r.amount) || 0;
    dailyMap.set(key, (dailyMap.get(key) || 0) + amt);
    if (!minDay || dayStart < minDay) minDay = dayStart;
    if (!maxDay || dayStart > maxDay) maxDay = dayStart;
  });

  if (!dailyMap.size || !minDay || !maxDay) {
    return { labels: [], values: [] };
  }

  const diffDays = Math.round((maxDay - minDay) / 86400000);
  const labels = [];
  const values = [];

  // 若時間跨度在 60 天以內，自動補齊中間無消費日期為 0，呈現真實每日趨勢線
  if (diffDays <= 60) {
    const cursor = new Date(minDay);
    while (cursor <= maxDay) {
      const key = toDateInputValue(cursor);
      labels.push(key.slice(5).replace("-", "/")); // MM/DD
      values.push(Number((dailyMap.get(key) || 0).toFixed(2)));
      cursor.setDate(cursor.getDate() + 1);
    }
  } else {
    const sortedKeys = [...dailyMap.keys()].sort();
    sortedKeys.forEach(key => {
      labels.push(key.replaceAll("-", "/"));
      values.push(Number((dailyMap.get(key) || 0).toFixed(2)));
    });
  }

  return { labels, values };
}

export function renderChart({ chartTotals = {}, filteredRecords = [], chartType = "pie" } = {}) {
  const canvas = $("#expenseChart");
  const empty = $("#noChart");
  if (!canvas || !empty) return;

  if (expenseChart) {
    expenseChart.destroy();
    expenseChart = null;
  }

  if (typeof Chart === "undefined") {
    canvas.style.display = "none";
    empty.style.display = "grid";
    empty.textContent = "圖表元件未載入（請檢查網路）";
    return;
  }

  const bodyStyles = getComputedStyle(document.body);
  const textColor = bodyStyles.getPropertyValue("--text").trim() || "#40372b";
  const mutedColor = bodyStyles.getPropertyValue("--muted").trim() || "#8b7d68";
  const borderColor = bodyStyles.getPropertyValue("--border").trim() || "#eadfbd";
  const surfaceColor = bodyStyles.getPropertyValue("--surface").trim() || "#fffdf7";
  const accentColor = bodyStyles.getPropertyValue("--accent").trim() || "#b96b32";

  if (chartType === "line") {
    const { labels, values } = buildDailySeries(filteredRecords);
    if (!labels.length) {
      canvas.style.display = "none";
      empty.style.display = "grid";
      empty.textContent = "無資料可視化";
      return;
    }

    canvas.style.display = "block";
    empty.style.display = "none";

    expenseChart = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [{
          label: "每日消費總計 (NTD)",
          data: values,
          borderColor: accentColor,
          backgroundColor: "rgba(231, 185, 77, 0.22)",
          fill: true,
          tension: 0.28,
          borderWidth: 2.5,
          pointRadius: labels.length > 35 ? 2 : 3.5,
          pointHoverRadius: 5,
          pointBackgroundColor: accentColor
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: "index",
          intersect: false
        },
        plugins: {
          legend: {
            display: false
          },
          tooltip: {
            callbacks: {
              label(ctx) {
                return ` 消費總計：NT$ ${formatMoney(ctx.raw)}`;
              }
            }
          }
        },
        scales: {
          x: {
            ticks: {
              color: mutedColor,
              maxRotation: 45,
              autoSkip: true,
              maxTicksLimit: 10
            },
            grid: {
              display: false
            }
          },
          y: {
            beginAtZero: true,
            ticks: {
              color: mutedColor,
              callback(val) {
                return "NT$ " + formatMoney(val);
              }
            },
            grid: {
              color: borderColor
            }
          }
        }
      }
    });
    return;
  }

  // 預設：消費類別圓餅圖
  const labels = Object.keys(chartTotals);
  const values = Object.values(chartTotals);

  if (!labels.length) {
    canvas.style.display = "none";
    empty.style.display = "grid";
    empty.textContent = "無資料可視化";
    return;
  }

  canvas.style.display = "block";
  empty.style.display = "none";

  const backgroundColors = labels.map(label => CATEGORY_COLORS[label] || "#cccccc");

  expenseChart = new Chart(canvas, {
    type: "pie",
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: backgroundColors,
        borderWidth: 2,
        borderColor: surfaceColor
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "right",
          labels: {
            color: textColor,
            boxWidth: 13,
            padding: 12
          }
        },
        tooltip: {
          callbacks: {
            label(ctx) {
              const total = values.reduce((a, b) => a + b, 0);
              const percent = total ? ((ctx.raw / total) * 100).toFixed(1) : 0;
              return ` ${ctx.label}：${formatMoney(ctx.raw)} NTD (${percent}%)`;
            }
          }
        }
      }
    }
  });
}

// =========================================================
// 2. 地圖選點與定位 (Leaflet + OpenStreetMap Nominatim)
// =========================================================
async function reverseGeocode(lat, lng) {
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`
    );
    const data = await response.json();
    return data?.display_name || `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  } catch {
    return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  }
}

function clearMapSelection() {
  selectedAddress = "";
  if (marker && mapInstance) {
    mapInstance.removeLayer(marker);
    marker = null;
  }
}

export function openMapPicker() {
  if (typeof L === "undefined") {
    showToast("⚠️ 地圖元件尚未載入，請檢查網路或直接輸入地點");
    return;
  }

  $("#mapPickerModal")?.classList.add("show");

  setTimeout(() => {
    if (!mapInstance) {
      mapInstance = L.map("mapContainer").setView([25.0330, 121.5654], 13);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(mapInstance);

      mapInstance.on("click", async e => {
        const { lat, lng } = e.latlng;
        if (marker) mapInstance.removeLayer(marker);
        marker = L.marker([lat, lng]).addTo(mapInstance);
        selectedAddress = await reverseGeocode(lat, lng);
      });
    } else {
      mapInstance.invalidateSize();
    }
  }, 200);
}

export function initMapPickerEvents() {
  $("#locateMeBtn")?.addEventListener("click", () => {
    if (!mapInstance) {
      showToast("地圖尚未載入，請稍後");
      return;
    }
    if (!navigator.geolocation) {
      showToast("您的瀏覽器不支援定位功能");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        mapInstance.setView([lat, lng], 15);
        if (marker) mapInstance.removeLayer(marker);
        marker = L.marker([lat, lng]).addTo(mapInstance);
        selectedAddress = await reverseGeocode(lat, lng);
        showToast("📍 已定位到您的位置");
      },
      err => {
        console.warn("定位失敗:", err);
        showToast("無法獲取位置，請手動點擊地圖選取");
      },
      { enableHighAccuracy: true }
    );
  });

  $("#mapPickerConfirmBtn")?.addEventListener("click", () => {
    if (!selectedAddress) {
      showToast("請先點擊地圖選取位置");
      return;
    }
    const locInput = $("#locationInput");
    if (locInput) locInput.value = selectedAddress;
    $("#mapPickerModal")?.classList.remove("show");
    clearMapSelection();
  });

  document.querySelector('#mapPickerModal [data-close="mapPickerModal"]')
    ?.addEventListener("click", clearMapSelection);
}

// =========================================================
// 3. CSV / JSON 支援時段與多帳本匯出 & 匯入
// =========================================================
export function exportRecords({
  records = [],
  format = "csv",
  filenameLabel = "記帳本",
  includeBookColumn = false
} = {}) {
  if (!records.length) {
    showToast("所選時段內沒有符合條件的資料可以匯出");
    return false;
  }

  const safeLabel = String(filenameLabel).replace(/[\\/:*?"<>|]/g, "_");

  if (format === "json") {
    const cleanJson = records.map(r => {
      const base = {
        content: r.content || "",
        amount: Number(r.amount || 0),
        time: r.time,
        location: r.location || "",
        category: r.category || "其他",
        excludeFromTotal: Boolean(r.excludeFromTotal)
      };
      return includeBookColumn ? { book: r._bookName || "", ...base } : base;
    });

    const blob = new Blob([JSON.stringify(cleanJson, null, 2)], {
      type: "application/json;charset=utf-8"
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `我的記帳本_${safeLabel}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`📤 已匯出 ${records.length} 筆 JSON 資料`);
    return true;
  }

  const headers = includeBookColumn
    ? ["帳本", "消費內容", "消費金額", "消費時間", "消費地點", "消費類別", "不計入總數"]
    : ["消費內容", "消費金額", "消費時間", "消費地點", "消費類別", "不計入總數"];

  const rows = records.map(r => {
    const cols = [
      r.content || "",
      r.amount ?? 0,
      formatDate(r.time),
      r.location || "",
      r.category || "其他",
      r.excludeFromTotal ? "是" : "否"
    ];
    return includeBookColumn ? [r._bookName || "", ...cols] : cols;
  });

  const csv = [headers, ...rows]
    .map(row => row.map(v => `"${String(v ?? "").replaceAll('"', '""')}"`).join(","))
    .join("\r\n");

  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `我的記帳本_${safeLabel}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`📤 已匯出 ${records.length} 筆 CSV 資料`);
  return true;
}

function splitCSVLine(line) {
  const result = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === "," && !quoted) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function parseCSV(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const headers = splitCSVLine(lines[0]).map(h => h.trim());
  return lines.slice(1).map(line => {
    const values = splitCSVLine(line);
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = values[i] ?? "";
    });
    return obj;
  });
}

function normalizeImportedTime(rawVal) {
  if (!rawVal) return new Date().toISOString();
  const str = String(rawVal).trim();

  const zhMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})\s*(上午|下午)\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (zhMatch) {
    const [, y, m, d, ampm, hhRaw, mm, ss = "0"] = zhMatch;
    let hh = Number(hhRaw);
    if (ampm === "下午" && hh < 12) hh += 12;
    if (ampm === "上午" && hh === 12) hh = 0;
    const parsedZh = new Date(Number(y), Number(m) - 1, Number(d), hh, Number(mm), Number(ss));
    if (!isNaN(parsedZh.getTime())) return parsedZh.toISOString();
  }

  const d = new Date(str);
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function parseExcludeFlag(val) {
  if (typeof val === "boolean") return val;
  const s = String(val ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "是" || s === "yes";
}

export async function parseImportedFile(file) {
  const text = await file.text();
  let imported = [];

  if (file.name.toLowerCase().endsWith(".json")) {
    imported = JSON.parse(text);
    if (!Array.isArray(imported)) throw new Error("JSON 必須是陣列格式");
  } else {
    imported = parseCSV(text);
  }

  if (!imported.length) throw new Error("檔案內沒有可匯入的資料");

  const nowIso = new Date().toISOString();
  return imported.map(item => ({
    amount: Number(Number(item.amount ?? item["消費金額"] ?? 0).toFixed(2)),
    content: String(item.content ?? item["消費內容"] ?? "").trim() || "未命名消費",
    time: normalizeImportedTime(item.time ?? item["消費時間"]),
    location: String(item.location ?? item["消費地點"] ?? "").trim(),
    category: String(item.category ?? item["消費類別"] ?? "其他").trim() || "其他",
    excludeFromTotal: parseExcludeFlag(item.excludeFromTotal ?? item["不計入總數"]),
    createdAt: nowIso
  }));
}
