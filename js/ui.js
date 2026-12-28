// =========================================================
// 應用程式狀態、本機快取、篩選引擎與畫面渲染模組 (js/ui.js)
// =========================================================
import { CATEGORIES, DEFAULT_BOOK_NAME, PAGE_SIZE, STORAGE_KEY_PREFIX } from "./config.js";

// 全域共享狀態
export const state = {
  currentUser: null,
  authReady: false,
  books: { [DEFAULT_BOOK_NAME]: [] },
  currentBook: DEFAULT_BOOK_NAME,
  loadedCloudBooks: new Set(),

  // 篩選、檢視與排序
  currentView: "all",       // "all" | "month" | "range"
  selectedMonth: "",        // 例如 "2026-12"
  currentPeriod: "all",     // "all" | "today" | "week" | "month"
  dateFrom: "",             // 例如 "2026-12-01"
  dateTo: "",               // 例如 "2026-12-31"
  selectedCategories: [],   // 多選類別陣列（空陣列或全選 9 項代表不限類別）
  currentSearch: "",
  minAmount: "",            // 最低金額字串 ("" 代表不限)
  maxAmount: "",            // 最高金額字串 ("" 代表不限)
  sortField: "time",        // "time" | "content" | "amount"
  sortDirection: -1,        // -1: 降序, 1: 升序

  // 圖表顯示狀態
  chartType: "pie",         // "pie" | "line"
  chartCollapsed: false,

  // 分頁與編輯選取
  currentPageIndex: 0,
  editingId: null,
  selectedRecordId: null,

  // 請求序號（解決切換帳本／篩選時的非同步競態條件）
  loadRequestId: 0,
  isLoading: false
};

// =========================================================
// DOM 與格式化工具
// =========================================================
export const $ = selector => document.querySelector(selector);
export const $$ = selector => [...document.querySelectorAll(selector)];

export function showToast(msg) {
  const container = $("#toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 2500);
}

export function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function formatMoney(value) {
  return Number(value || 0).toLocaleString("zh-TW", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
}

export function formatDate(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleString("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

export function localDateTimeValue(d = new Date()) {
  const valid = isNaN(d.getTime()) ? new Date() : d;
  const pad = n => String(n).padStart(2, "0");
  return `${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())}T${pad(valid.getHours())}:${pad(valid.getMinutes())}`;
}

export function toDateInputValue(d = new Date()) {
  const valid = isNaN(d.getTime()) ? new Date() : d;
  const pad = n => String(n).padStart(2, "0");
  return `${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())}`;
}

export function generateLocalId() {
  return `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getRecordId(record) {
  return String(record?.firebaseId || record?.id || "");
}

export function normalizeRecord(raw) {
  const id = String(raw?.firebaseId || raw?.id || generateLocalId());
  const parsedTime = raw?.time ? new Date(raw.time) : new Date();
  const isoTime = isNaN(parsedTime.getTime()) ? new Date().toISOString() : parsedTime.toISOString();

  return {
    ...raw,
    id,
    firebaseId: raw?.firebaseId || (id.startsWith("local_") ? null : id),
    amount: Number(Number(raw?.amount || 0).toFixed(2)),
    content: String(raw?.content ?? ""),
    category: String(raw?.category || "其他"),
    time: isoTime,
    location: String(raw?.location ?? ""),
    excludeFromTotal: Boolean(raw?.excludeFromTotal)
  };
}

export function findRecordInCurrentBook(recordId) {
  if (!recordId) return null;
  const list = state.books[state.currentBook] || [];
  return list.find(r => getRecordId(r) === String(recordId)) || null;
}

// =========================================================
// localStorage 本機儲存（區分訪客資料與登入者離線快取）
// =========================================================
function getStorageKey(uid = state.currentUser?.uid) {
  return uid ? `${STORAGE_KEY_PREFIX}_${uid}` : STORAGE_KEY_PREFIX;
}

export function saveLocal(uid = state.currentUser?.uid) {
  try {
    const payload = {
      books: state.books,
      currentBook: state.currentBook
    };
    localStorage.setItem(getStorageKey(uid), JSON.stringify(payload));
  } catch (err) {
    console.warn("儲存至 localStorage 失敗:", err);
  }
}

export function loadLocal(uid = state.currentUser?.uid) {
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw && uid) {
      const legacyRaw = localStorage.getItem(STORAGE_KEY_PREFIX);
      if (legacyRaw) {
        const legacyData = JSON.parse(legacyRaw);
        if (legacyData?.books && typeof legacyData.books === "object") {
          const emptyShell = {};
          Object.keys(legacyData.books).forEach(k => { emptyShell[k] = []; });
          state.books = Object.keys(emptyShell).length ? emptyShell : { [DEFAULT_BOOK_NAME]: [] };
          state.currentBook = state.books[legacyData.currentBook]
            ? legacyData.currentBook
            : Object.keys(state.books)[0];
          return Object.keys(state.books);
        }
      }
    }

    if (raw) {
      const data = JSON.parse(raw);
      const loadedBooks = {};
      if (data && Array.isArray(data)) {
        loadedBooks[DEFAULT_BOOK_NAME] = data.map(normalizeRecord);
      } else if (data?.books && typeof data.books === "object") {
        Object.entries(data.books).forEach(([bookName, arr]) => {
          loadedBooks[bookName] = Array.isArray(arr) ? arr.map(normalizeRecord) : [];
        });
      }
      state.books = Object.keys(loadedBooks).length ? loadedBooks : { [DEFAULT_BOOK_NAME]: [] };
      state.currentBook = data?.currentBook && state.books[data.currentBook]
        ? data.currentBook
        : Object.keys(state.books)[0];
    } else {
      state.books = { [DEFAULT_BOOK_NAME]: [] };
      state.currentBook = DEFAULT_BOOK_NAME;
    }
  } catch (err) {
    console.warn("讀取 localStorage 失敗:", err);
    state.books = { [DEFAULT_BOOK_NAME]: [] };
    state.currentBook = DEFAULT_BOOK_NAME;
  }

  if (!state.books[state.currentBook]) {
    const keys = Object.keys(state.books);
    state.currentBook = keys.length ? keys[0] : DEFAULT_BOOK_NAME;
    if (!state.books[state.currentBook]) state.books[state.currentBook] = [];
  }

  return Object.keys(state.books);
}

// =========================================================
// 前端篩選、排序與統計引擎（支援多選類別、內容、時間區間、價格區間）
// =========================================================
function isToday(d, now) {
  return d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
}

function isThisWeek(d, now) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = start.getDay();
  const diff = day === 0 ? 6 : day - 1;
  start.setDate(start.getDate() - diff);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return d >= start && d < end;
}

function isThisMonth(d, now) {
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

function parseLocalDayStart(ymd) {
  if (!ymd) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function parseLocalDayEnd(ymd) {
  if (!ymd) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

export function isCategoryFilterActive() {
  return state.selectedCategories.length > 0 && state.selectedCategories.length < CATEGORIES.length;
}

export function filterRecordsByPeriodOrRange(records, { mode = "all", month = "", dateFrom = "", dateTo = "" } = {}) {
  if (mode === "all") return [...records];

  if (mode === "month" && month) {
    const [y, m] = month.split("-").map(Number);
    if (!y || !m) return [...records];
    const start = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const end = new Date(y, m, 1, 0, 0, 0, 0);
    return records.filter(r => {
      const d = new Date(r.time);
      return !isNaN(d.getTime()) && d >= start && d < end;
    });
  }

  if (mode === "range") {
    const start = parseLocalDayStart(dateFrom);
    const end = parseLocalDayEnd(dateTo);
    return records.filter(r => {
      const d = new Date(r.time);
      if (isNaN(d.getTime())) return false;
      if (start && d < start) return false;
      if (end && d > end) return false;
      return true;
    });
  }

  return [...records];
}

export function hasAnyActiveFilter() {
  return Boolean(
    state.currentView !== "all" ||
    state.currentPeriod !== "all" ||
    isCategoryFilterActive() ||
    state.currentSearch.trim() !== "" ||
    state.minAmount !== "" ||
    state.maxAmount !== ""
  );
}

export function resetAllFiltersState() {
  state.currentView = "all";
  state.selectedMonth = "";
  state.currentPeriod = "all";
  state.dateFrom = "";
  state.dateTo = "";
  state.selectedCategories = [];
  state.currentSearch = "";
  state.minAmount = "";
  state.maxAmount = "";
  state.currentPageIndex = 0;
}

export function getFilteredRecords() {
  const rawList = state.books[state.currentBook] || [];
  const now = new Date();

  let monthStart = null;
  let monthEnd = null;
  if (state.currentView === "month" && state.selectedMonth) {
    const [y, m] = state.selectedMonth.split("-").map(Number);
    if (y && m) {
      monthStart = new Date(y, m - 1, 1, 0, 0, 0, 0);
      monthEnd = new Date(y, m, 1, 0, 0, 0, 0);
    }
  }

  const rangeStart = state.currentView === "range" ? parseLocalDayStart(state.dateFrom) : null;
  const rangeEnd = state.currentView === "range" ? parseLocalDayEnd(state.dateTo) : null;

  const hasMin = state.minAmount !== "" && Number.isFinite(Number(state.minAmount));
  const hasMax = state.maxAmount !== "" && Number.isFinite(Number(state.maxAmount));
  const minVal = hasMin ? Number(state.minAmount) : null;
  const maxVal = hasMax ? Number(state.maxAmount) : null;

  const catActive = isCategoryFilterActive();
  const catSet = catActive ? new Set(state.selectedCategories) : null;
  const kw = state.currentSearch.trim().toLowerCase();

  const filtered = rawList.filter(r => {
    // 1. 時間篩選
    if (monthStart && monthEnd) {
      const d = new Date(r.time);
      if (isNaN(d.getTime()) || d < monthStart || d >= monthEnd) return false;
    } else if (state.currentView === "range" && (rangeStart || rangeEnd)) {
      const d = new Date(r.time);
      if (isNaN(d.getTime())) return false;
      if (rangeStart && d < rangeStart) return false;
      if (rangeEnd && d > rangeEnd) return false;
    } else if (state.currentPeriod !== "all") {
      const d = new Date(r.time);
      if (isNaN(d.getTime())) return false;
      if (state.currentPeriod === "today" && !isToday(d, now)) return false;
      if (state.currentPeriod === "week" && !isThisWeek(d, now)) return false;
      if (state.currentPeriod === "month" && !isThisMonth(d, now)) return false;
    }

    // 2. 多選類別篩選
    if (catSet && !catSet.has(r.category || "其他")) {
      return false;
    }

    // 3. 價格（金額）篩選
    const amt = Number(r.amount) || 0;
    if (minVal !== null && amt < minVal) return false;
    if (maxVal !== null && amt > maxVal) return false;

    // 4. 內容／地點關鍵字篩選
    if (kw) {
      const contentMatch = (r.content || "").toLowerCase().includes(kw);
      const locationMatch = (r.location || "").toLowerCase().includes(kw);
      const catMatch = (r.category || "").toLowerCase().includes(kw);
      if (!contentMatch && !locationMatch && !catMatch) return false;
    }

    return true;
  });

  // 5. 排序
  filtered.sort((a, b) => {
    if (state.sortField === "amount") {
      const diff = (Number(a.amount) || 0) - (Number(b.amount) || 0);
      if (diff !== 0) return diff * state.sortDirection;
    } else if (state.sortField === "content") {
      const cmp = String(a.content || "").localeCompare(String(b.content || ""), "zh-Hant");
      if (cmp !== 0) return cmp * state.sortDirection;
    }
    const ta = new Date(a.time).getTime() || 0;
    const tb = new Date(b.time).getTime() || 0;
    return (ta - tb) * state.sortDirection;
  });

  return filtered;
}

export function computeStats(filteredRecords) {
  let totalAmount = 0;
  const chartTotals = {};

  filteredRecords.forEach(r => {
    if (!r.excludeFromTotal) {
      const amt = Number(r.amount) || 0;
      totalAmount += amt;
      const cat = r.category || "其他";
      chartTotals[cat] = (chartTotals[cat] || 0) + amt;
    }
  });

  return {
    totalRecords: filteredRecords.length,
    totalAmount,
    chartTotals
  };
}

// =========================================================
// 同步表格標題篩選圖示、圖表控制列與已啟用標籤視覺狀態（無 Emoji）
// =========================================================
export function syncFilterIndicatorsUI(onRemoveSingleFilter) {
  const isMonthActive = state.currentView === "month" && Boolean(state.selectedMonth);
  const isAllTime = state.currentView === "all" && state.currentPeriod === "all";
  const catFiltered = isCategoryFilterActive();

  // 0. 圖表標題、切換按鈕與折疊狀態
  const chartTitle = $("#chartSectionTitle");
  if (chartTitle) {
    chartTitle.textContent = state.chartType === "line" ? "每日消費總計" : "消費類別分析";
  }
  $$("[data-chart-type]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.chartType === state.chartType);
  });
  $("#chartBody")?.classList.toggle("hidden", state.chartCollapsed);
  $("#chartTypeSwitch")?.classList.toggle("hidden", state.chartCollapsed);
  const toggleChartBtn = $("#toggleChartBtn");
  if (toggleChartBtn) {
    toggleChartBtn.textContent = state.chartCollapsed ? "展開 ▾" : "收合 ▴";
    toggleChartBtn.setAttribute("aria-expanded", String(!state.chartCollapsed));
  }

  // 1. 多選類別核取方塊狀態同步
  $$(".category-check-option").forEach(opt => {
    const checked = state.selectedCategories.includes(opt.dataset.category);
    opt.classList.toggle("checked", checked);
  });

  // 2. 搜尋輸入框雙向同步
  const searchEl = $("#searchInput");
  if (searchEl && searchEl.value !== state.currentSearch) {
    searchEl.value = state.currentSearch;
  }
  const colContentEl = $("#colContentInput");
  if (colContentEl && colContentEl.value !== state.currentSearch) {
    colContentEl.value = state.currentSearch;
  }

  // 3. 時間篩選面板狀態同步
  $$("#colTimePopover [data-period]").forEach(btn => {
    const active = state.currentView === "all" && state.currentPeriod === btn.dataset.period;
    btn.classList.toggle("active", active);
  });
  const colDateFrom = $("#colDateFrom");
  const colDateTo = $("#colDateTo");
  if (colDateFrom) colDateFrom.value = state.dateFrom;
  if (colDateTo) colDateTo.value = state.dateTo;
  const colMonthBtn = $("#colOpenMonthPickerBtn");
  if (colMonthBtn) {
    colMonthBtn.textContent = isMonthActive ? `已選月份：${state.selectedMonth}` : "選擇單一月份...";
    colMonthBtn.classList.toggle("active", isMonthActive);
  }

  // 4. 價格篩選面板狀態同步
  const minInput = $("#minAmountInput");
  const maxInput = $("#maxAmountInput");
  if (minInput && document.activeElement !== minInput) minInput.value = state.minAmount;
  if (maxInput && document.activeElement !== maxInput) maxInput.value = state.maxAmount;
  const currentPriceKey = `${state.minAmount}-${state.maxAmount}`;
  $$("[data-price-preset]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.pricePreset === currentPriceKey);
  });

  // 5. 表格標題列四個篩選按鈕高亮與計數（純文字與 ▾）
  const timeFiltered = !isAllTime;
  const priceFiltered = state.minAmount !== "" || state.maxAmount !== "";
  const contentFiltered = state.currentSearch.trim() !== "";

  const thCatBtn = $("#thCategoryBtn");
  if (thCatBtn) {
    thCatBtn.classList.toggle("has-filter", catFiltered);
    thCatBtn.textContent = catFiltered ? `${state.selectedCategories.length} ▾` : "▾";
  }
  $("#thContentBtn")?.classList.toggle("has-filter", contentFiltered);
  $("#thTimeBtn")?.classList.toggle("has-filter", timeFiltered);
  $("#thAmountBtn")?.classList.toggle("has-filter", priceFiltered);

  // 6. 表格標題列排序箭頭高亮
  $$(".th-sort-btn").forEach(btn => {
    const isCurrent = btn.dataset.sort === state.sortField;
    btn.classList.toggle("is-sorted", isCurrent);
    const ind = btn.querySelector(".sort-indicator");
    if (ind) {
      ind.textContent = isCurrent ? (state.sortDirection === 1 ? "↑" : "↓") : "↕";
    }
  });

  // 7. 已啟用篩選條件標籤列與「清除全部篩選」按鈕（無 Emoji）
  const anyFilter = hasAnyActiveFilter();
  $("#resetAllFiltersBtn")?.classList.toggle("hidden", !anyFilter);

  const tagsBar = $("#activeFiltersBar");
  if (!tagsBar) return;
  if (!anyFilter) {
    tagsBar.classList.add("hidden");
    tagsBar.innerHTML = "";
    return;
  }

  const tags = [];
  if (catFiltered) {
    const catNames = state.selectedCategories.join("、");
    tags.push({ key: "category", label: `類別：${catNames}` });
  }
  if (contentFiltered) {
    tags.push({ key: "content", label: `內容：${state.currentSearch.trim()}` });
  }
  if (timeFiltered) {
    let timeText = "";
    if (state.currentView === "month" && state.selectedMonth) {
      timeText = `月份：${state.selectedMonth}`;
    } else if (state.currentView === "range") {
      timeText = `區間：${state.dateFrom || "起點不限"} ~ ${state.dateTo || "終點不限"}`;
    } else {
      const periodNames = { today: "今日", week: "本週", month: "本月" };
      timeText = `時間：${periodNames[state.currentPeriod] || state.currentPeriod}`;
    }
    tags.push({ key: "time", label: timeText });
  }
  if (priceFiltered) {
    const minTxt = state.minAmount !== "" ? `NT$ ${formatMoney(state.minAmount)}` : "0";
    const maxTxt = state.maxAmount !== "" ? `NT$ ${formatMoney(state.maxAmount)}` : "不限";
    tags.push({ key: "amount", label: `價格：${minTxt} ~ ${maxTxt}` });
  }

  tagsBar.classList.remove("hidden");
  tagsBar.innerHTML = tags.map(t => `
    <span class="active-filter-tag">
      ${escapeHTML(t.label)}
      <button type="button" data-clear-tag="${t.key}" title="移除此篩選">✕</button>
    </span>
  `).join("");

  tagsBar.querySelectorAll("[data-clear-tag]").forEach(btn => {
    btn.addEventListener("click", () => onRemoveSingleFilter?.(btn.dataset.clearTag));
  });
}

// =========================================================
// 載入動畫與登入狀態 UI
// =========================================================
export function setLoadingUI(loading, message = "⏳ 數據加載中...") {
  state.isLoading = loading;
  const tc = $("#totalCount");
  const ta = $("#totalAmount");
  const pa = $("#pageAmount");
  const list = $("#recordList");
  const syncBtn = $("#syncBtn");

  if (loading) {
    if (tc) {
      tc.textContent = "讀取中";
      tc.classList.add("loading-pulse");
    }
    if (ta) {
      ta.textContent = "讀取中";
      ta.classList.add("loading-pulse");
    }
    if (pa) pa.textContent = "本頁金額：讀取中...";
    if (list) list.innerHTML = `<div class="empty">${escapeHTML(message)}</div>`;
    if (syncBtn) syncBtn.classList.add("spinning");
  } else {
    tc?.classList.remove("loading-pulse");
    ta?.classList.remove("loading-pulse");
    syncBtn?.classList.remove("spinning");
  }
}

export function updateAuthUI(user) {
  const statusEl = $("#userStatus");
  const loginBtn = $("#loginBtn");
  const mobileLoginBtn = $("#mobileLoginBtn");

  if (user) {
    if (statusEl) statusEl.textContent = "👤 " + (user.displayName || user.email || "已登入");
    if (loginBtn) loginBtn.textContent = "🚪 登出";
    if (mobileLoginBtn) mobileLoginBtn.textContent = "🚪 登出";
  } else {
    if (statusEl) statusEl.textContent = "🔒 未登入（本機模式）";
    if (loginBtn) loginBtn.textContent = "🔑 登入";
    if (mobileLoginBtn) mobileLoginBtn.textContent = "🔑 登入";
  }
}

// =========================================================
// 帳本列、記錄列表、分頁與彈窗渲染
// =========================================================
export function renderBookBar({ onSwitchBook, onDeleteBook }) {
  const list = $("#bookList");
  if (!list) return;

  let bookNames = Object.keys(state.books);
  if (bookNames.length === 0) {
    state.books[DEFAULT_BOOK_NAME] = [];
    state.currentBook = DEFAULT_BOOK_NAME;
    bookNames = [DEFAULT_BOOK_NAME];
  }
  if (!state.books[state.currentBook]) {
    state.currentBook = bookNames[0];
  }

  list.innerHTML = bookNames.map(name => {
    const isActive = name === state.currentBook;
    const escaped = escapeHTML(name);
    const deleteBtn = bookNames.length > 1
      ? `<span class="delete-book" role="button" tabindex="0" title="刪除帳本" data-delete-book="${escaped}">✕</span>`
      : "";
    return `<button class="book-item ${isActive ? "active" : ""}" type="button" data-book="${escaped}">${escaped} ${deleteBtn}</button>`;
  }).join("");

  list.querySelectorAll(".book-item").forEach(btn => {
    btn.addEventListener("click", e => {
      if (e.target.closest(".delete-book")) return;
      onSwitchBook?.(btn.dataset.book);
    });
  });

  list.querySelectorAll(".delete-book").forEach(delBtn => {
    delBtn.addEventListener("click", e => {
      e.stopPropagation();
      onDeleteBook?.(delBtn.dataset.deleteBook);
    });
  });
}

function renderRecordsList(pageData, { onOpenDetail, onOpenEdit, onDeleteRecord }) {
  const list = $("#recordList");
  if (!list) return;

  if (!pageData.length) {
    const hint = hasAnyActiveFilter()
      ? "可點擊右上方「清除全部篩選」或調整欄位標題旁的篩選條件"
      : (!state.currentUser ? "（若您先前已將帳目存在雲端，請點擊右上角「🔑 登入」同步資料）" : "");
    list.innerHTML = `
      <div class="empty">
        <div class="empty-icon">🧾</div>
        <div>目前沒有符合條件的消費記錄</div>
        ${hint ? `<div style="font-size:0.82rem; margin-top:8px;">${escapeHTML(hint)}</div>` : ""}
      </div>
    `;
    return;
  }

  list.innerHTML = pageData.map(record => {
    const cat = record.category || "其他";
    const rid = getRecordId(record);
    const excludeBadge = record.excludeFromTotal
      ? `<span class="exclude-badge">🚫 不計總和</span>`
      : "";
    const locSub = record.location
      ? `<span class="location-sub">📍 ${escapeHTML(record.location)}</span>`
      : "";
    return `
      <div class="record-row" data-rid="${escapeHTML(rid)}">
        <div class="record-cat-cell"><span class="category-badge cat-${escapeHTML(cat)}">${escapeHTML(cat)}</span></div>
        <div class="content">
          <span class="category-badge mobile-cat-badge cat-${escapeHTML(cat)}">${escapeHTML(cat)}</span>${escapeHTML(record.content)} ${excludeBadge}
          ${locSub}
        </div>
        <div class="date">${escapeHTML(formatDate(record.time))}</div>
        <div class="amount">NT$ ${formatMoney(record.amount)}</div>
        <div class="row-actions">
          <button class="row-action edit-row" data-rid="${escapeHTML(rid)}" title="編輯" type="button">✏️</button>
          <button class="row-action delete-row" data-rid="${escapeHTML(rid)}" title="刪除" type="button">🗑️</button>
        </div>
      </div>
    `;
  }).join("");

  list.querySelectorAll(".record-row").forEach(row => {
    row.addEventListener("click", e => {
      if (e.target.closest(".row-action")) return;
      const rec = pageData.find(r => getRecordId(r) === row.dataset.rid);
      if (rec) onOpenDetail?.(rec);
    });
  });

  list.querySelectorAll(".edit-row").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const rec = pageData.find(r => getRecordId(r) === btn.dataset.rid);
      if (rec) onOpenEdit?.(rec);
    });
  });

  list.querySelectorAll(".delete-row").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const rec = pageData.find(r => getRecordId(r) === btn.dataset.rid);
      if (rec) onDeleteRecord?.(rec);
    });
  });
}

export function renderApp({ renderChartFn, onOpenDetail, onOpenEdit, onDeleteRecord, onPageChange, onRemoveSingleFilter }) {
  syncFilterIndicatorsUI(onRemoveSingleFilter);
  if (state.isLoading) return;

  const filtered = getFilteredRecords();
  const { totalRecords, totalAmount, chartTotals } = computeStats(filtered);

  const totalPages = Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));
  if (state.currentPageIndex >= totalPages) {
    state.currentPageIndex = totalPages - 1;
  }
  if (state.currentPageIndex < 0) {
    state.currentPageIndex = 0;
  }

  const startIdx = state.currentPageIndex * PAGE_SIZE;
  const pageData = filtered.slice(startIdx, startIdx + PAGE_SIZE);
  const pageTotal = pageData
    .filter(r => !r.excludeFromTotal)
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const tc = $("#totalCount");
  const ta = $("#totalAmount");
  const pa = $("#pageAmount");
  const rc = $("#recordCount");

  tc?.classList.remove("loading-pulse");
  ta?.classList.remove("loading-pulse");

  if (tc) tc.textContent = totalRecords.toLocaleString("zh-TW");
  if (ta) ta.textContent = "NT$ " + formatMoney(totalAmount);
  if (pa) pa.textContent = `本頁金額：NT$ ${formatMoney(pageTotal)}`;
  if (rc) rc.textContent = pageData.length ? `顯示 ${pageData.length} / 共 ${totalRecords} 筆` : "";

  renderRecordsList(pageData, { onOpenDetail, onOpenEdit, onDeleteRecord });

  const paginationEl = $("#paginationContainer");
  if (paginationEl) {
    paginationEl.innerHTML = `
      <div class="pagination-bar">
        <button class="tool-btn" id="prevPageBtn" type="button" ${state.currentPageIndex <= 0 ? "disabled" : ""}>⬅ 上一頁</button>
        <span>第 ${state.currentPageIndex + 1} / ${totalPages} 頁（共 ${totalRecords} 筆）</span>
        <button class="tool-btn" id="nextPageBtn" type="button" ${state.currentPageIndex + 1 >= totalPages ? "disabled" : ""}>下一頁 ➔</button>
      </div>
    `;
    $("#prevPageBtn")?.addEventListener("click", () => onPageChange?.(state.currentPageIndex - 1));
    $("#nextPageBtn")?.addEventListener("click", () => onPageChange?.(state.currentPageIndex + 1));
  }

  // 若圖表目前未折疊才繪製，避免隱藏狀態下 Canvas 尺寸為 0
  if (!state.chartCollapsed) {
    renderChartFn?.({
      chartTotals,
      filteredRecords: filtered,
      chartType: state.chartType
    });
  }
}

// =========================================================
// 模態框 (Modals) 控制
// =========================================================
export function openModal(id) {
  $("#" + id)?.classList.add("show");
}

export function closeModal(id) {
  $("#" + id)?.classList.remove("show");
}

export function closeAllModals() {
  $$(".modal-backdrop").forEach(m => m.classList.remove("show"));
}

export function openAddModal() {
  state.editingId = null;
  $("#formTitle").textContent = "➕ 新增消費記錄";
  $("#recordForm").reset();
  $("#categoryInput").value = "餐飲";
  $("#timeInput").value = localDateTimeValue();
  $("#excludeFromTotal").checked = false;
  openModal("formModal");
  setTimeout(() => $("#amountInput")?.focus(), 100);
}

export function openEditModal(record) {
  state.editingId = getRecordId(record);
  $("#formTitle").textContent = "✏️ 編輯消費記錄";
  $("#amountInput").value = record.amount;
  $("#contentInput").value = record.content || "";
  $("#categoryInput").value = record.category || "其他";
  $("#timeInput").value = localDateTimeValue(new Date(record.time));
  $("#locationInput").value = record.location || "";
  $("#excludeFromTotal").checked = Boolean(record.excludeFromTotal);
  closeModal("detailModal");
  openModal("formModal");
}

export function openDetailModal(record) {
  state.selectedRecordId = getRecordId(record);
  const cat = record.category || "其他";
  $("#detailAmount").textContent = "NT$ " + formatMoney(record.amount);
  $("#detailContent").textContent = record.content || "-";
  $("#detailCategory").innerHTML =
    `<span class="category-badge cat-${escapeHTML(cat)}">${escapeHTML(cat)}</span>` +
    (record.excludeFromTotal ? ` <span class="exclude-badge">🚫 不計總和</span>` : "");
  $("#detailTime").textContent = formatDate(record.time);
  $("#detailLocation").textContent = record.location || "未填寫";
  openModal("detailModal");
}
