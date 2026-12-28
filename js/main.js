// =========================================================
// 主程式入口與互動事件控制器 (js/main.js)
// =========================================================
import {
  CATEGORIES,
  DEFAULT_BOOK_NAME,
  THEME_STORAGE_KEY,
  FONT_STORAGE_KEY,
  CHART_TYPE_STORAGE_KEY,
  CHART_COLLAPSED_STORAGE_KEY
} from "./config.js?v=20261228-5";
import {
  onAuthChange,
  loginWithGoogle,
  logoutFirebase,
  fetchBooksListFromCloud,
  fetchBookRecordsFromCloud,
  createBookInCloud,
  deleteBookInCloud,
  addRecordToCloud,
  updateRecordInCloud,
  deleteRecordFromCloud,
  batchAddRecordsToCloud,
  describeFirebaseError
} from "./firebase.js?v=20261228-5";
import {
  state,
  $,
  $$,
  showToast,
  formatMoney,
  toDateInputValue,
  generateLocalId,
  getRecordId,
  normalizeRecord,
  saveLocal,
  loadLocal,
  getFilteredRecords,
  filterRecordsByPeriodOrRange,
  isCategoryFilterActive,
  resetAllFiltersState,
  setLoadingUI,
  updateAuthUI,
  renderBookBar,
  renderApp,
  openModal,
  closeModal,
  closeAllModals,
  openAddModal,
  openEditModal,
  openDetailModal,
  findRecordInCurrentBook
} from "./ui.js?v=20261228-5";
import {
  renderChart,
  openMapPicker,
  initMapPickerEvents,
  exportRecords,
  parseImportedFile
} from "./widgets.js?v=20261228-5";

// 自訂月份選擇器暫存狀態
let pickerYear = new Date().getFullYear();
let pickerMonth = new Date().getMonth() + 1; // 1 ~ 12

// 匯出彈窗暫存時段模式 ("all" | "month" | "range" | "filtered")
let exportRangeMode = "all";

// =========================================================
// 畫面刷新封裝
// =========================================================
function refreshBookBar() {
  renderBookBar({
    onSwitchBook: handleSwitchBook,
    onDeleteBook: handleDeleteBook
  });
}

function handleRemoveSingleFilter(filterKey) {
  if (filterKey === "category") {
    state.selectedCategories = [];
  } else if (filterKey === "content") {
    state.currentSearch = "";
  } else if (filterKey === "time") {
    state.currentView = "all";
    state.selectedMonth = "";
    state.currentPeriod = "all";
    state.dateFrom = "";
    state.dateTo = "";
  } else if (filterKey === "amount") {
    state.minAmount = "";
    state.maxAmount = "";
  }
  state.currentPageIndex = 0;
  refreshUI();
}

function refreshUI() {
  renderApp({
    renderChartFn: renderChart,
    onOpenDetail: openDetailModal,
    onOpenEdit: openEditModal,
    onDeleteRecord: handleDeleteRecord,
    onRemoveSingleFilter: handleRemoveSingleFilter,
    onPageChange: nextPage => {
      state.currentPageIndex = nextPage;
      refreshUI();
    }
  });
}

// =========================================================
// 雲端同步流程（具競態保護與 finally 保證解除載入動畫）
// =========================================================
async function syncCloudBooksAndCurrentRecords({ knownLocalBooks = [], showSuccessToast = false } = {}) {
  const user = state.currentUser;
  if (!user) return;
  const uid = user.uid;
  const reqId = ++state.loadRequestId;

  setLoadingUI(true, "⏳ 正在從雲端同步帳本與記錄...");

  try {
    const { bookNames, createdDefault } = await fetchBooksListFromCloud(uid, knownLocalBooks);
    if (reqId !== state.loadRequestId || state.currentUser?.uid !== uid) return;

    const nextBooks = {};
    bookNames.forEach(name => {
      nextBooks[name] = Array.isArray(state.books[name]) ? state.books[name] : [];
    });

    state.books = nextBooks;
    if (!state.books[state.currentBook]) {
      state.currentBook = bookNames[0] || DEFAULT_BOOK_NAME;
    }

    refreshBookBar();

    const cloudRecords = await fetchBookRecordsFromCloud(uid, state.currentBook);
    if (reqId !== state.loadRequestId || state.currentUser?.uid !== uid) return;

    state.books[state.currentBook] = cloudRecords.map(normalizeRecord);
    state.loadedCloudBooks.add(state.currentBook);
    state.currentPageIndex = 0;
    saveLocal(uid);

    if (createdDefault) {
      showToast("📒 已建立預設帳本");
    } else if (showSuccessToast) {
      showToast(`📚 已同步 ${bookNames.length} 個帳本（當前帳本 ${cloudRecords.length} 筆）`);
    }
  } catch (err) {
    console.error("同步雲端資料失敗:", err);
    if (reqId === state.loadRequestId) {
      showToast(`⚠️ ${describeFirebaseError(err)}，先顯示本機快取資料`);
      if (!Object.keys(state.books).length) {
        state.books = { [DEFAULT_BOOK_NAME]: [] };
        state.currentBook = DEFAULT_BOOK_NAME;
      }
    }
  } finally {
    if (reqId === state.loadRequestId) {
      setLoadingUI(false);
      refreshBookBar();
      refreshUI();
    }
  }
}

async function loadSingleBookFromCloud(bookName) {
  const user = state.currentUser;
  if (!user) return;
  const uid = user.uid;
  const reqId = ++state.loadRequestId;

  setLoadingUI(true, `⏳ 正在讀取「${bookName}」帳本資料...`);

  try {
    const cloudRecords = await fetchBookRecordsFromCloud(uid, bookName);
    if (reqId !== state.loadRequestId || state.currentUser?.uid !== uid) return;

    state.books[bookName] = cloudRecords.map(normalizeRecord);
    state.loadedCloudBooks.add(bookName);
    saveLocal(uid);
  } catch (err) {
    console.error(`讀取帳本「${bookName}」失敗:`, err);
    if (reqId === state.loadRequestId) {
      showToast(`⚠️ ${describeFirebaseError(err)}，顯示本機快取`);
    }
  } finally {
    if (reqId === state.loadRequestId) {
      setLoadingUI(false);
      refreshUI();
    }
  }
}

// =========================================================
// 帳本操作 (切換 / 新增 / 刪除)
// =========================================================
async function handleSwitchBook(bookName) {
  if (!bookName || !state.books[bookName]) return;
  if (bookName === state.currentBook && (!state.currentUser || state.loadedCloudBooks.has(bookName))) {
    return;
  }

  state.currentBook = bookName;
  state.currentPageIndex = 0;
  saveLocal();
  refreshBookBar();

  if (state.currentUser && !state.loadedCloudBooks.has(bookName)) {
    await loadSingleBookFromCloud(bookName);
  } else {
    setLoadingUI(false);
    refreshUI();
  }
}

async function handleAddBook() {
  const rawName = prompt("請輸入新帳本名稱：");
  if (rawName === null) return;
  const name = rawName.trim();
  if (!name) {
    showToast("請輸入有效的帳本名稱");
    return;
  }
  if (name.includes("/")) {
    showToast("帳本名稱不可包含斜線「/」");
    return;
  }
  if (state.books[name]) {
    showToast("帳本名稱已存在");
    return;
  }

  if (state.currentUser) {
    try {
      await createBookInCloud(state.currentUser.uid, name);
    } catch (err) {
      console.error("建立雲端帳本失敗:", err);
      showToast(`⚠️ ${describeFirebaseError(err)}`);
      return;
    }
  }

  state.books[name] = [];
  state.currentBook = name;
  if (state.currentUser) state.loadedCloudBooks.add(name);
  state.currentPageIndex = 0;
  saveLocal();
  refreshBookBar();
  refreshUI();
  showToast(`✅ 已建立「${name}」帳本`);
}

async function handleDeleteBook(name) {
  if (Object.keys(state.books).length <= 1) {
    showToast("至少需保留一個帳本");
    return;
  }
  if (!confirm(`確定要刪除「${name}」帳本及其所有記錄嗎？此操作無法復原。`)) return;

  if (state.currentUser) {
    setLoadingUI(true, `⏳ 正在刪除雲端帳本「${name}」...`);
    try {
      await deleteBookInCloud(state.currentUser.uid, name);
    } catch (err) {
      console.error("刪除雲端帳本失敗:", err);
      setLoadingUI(false);
      refreshUI();
      showToast(`⚠️ ${describeFirebaseError(err)}`);
      return;
    }
    setLoadingUI(false);
  }

  delete state.books[name];
  state.loadedCloudBooks.delete(name);
  if (state.currentBook === name) {
    state.currentBook = Object.keys(state.books)[0] || DEFAULT_BOOK_NAME;
  }
  state.currentPageIndex = 0;
  saveLocal();
  refreshBookBar();

  if (state.currentUser && !state.loadedCloudBooks.has(state.currentBook)) {
    await loadSingleBookFromCloud(state.currentBook);
  } else {
    refreshUI();
  }
  showToast(`🗑️ 已刪除「${name}」帳本`);
}

// =========================================================
// 消費記錄 CRUD (支援雲端與未登入本機雙模式)
// =========================================================
async function handleFormSubmit(e) {
  e.preventDefault();
  const amount = Number($("#amountInput").value);
  const content = $("#contentInput").value.trim();
  const timeVal = $("#timeInput").value;
  const location = $("#locationInput").value.trim();
  const category = $("#categoryInput").value;
  const excludeFromTotal = $("#excludeFromTotal").checked;

  if (!Number.isFinite(amount) || amount < 0) {
    showToast("請輸入正確的金額");
    return;
  }
  if (!content) {
    showToast("請輸入消費內容");
    return;
  }
  if (!timeVal) {
    showToast("請選擇消費時間");
    return;
  }

  const submitBtn = $("#recordForm button[type='submit']");
  if (submitBtn) submitBtn.disabled = true;

  try {
    const list = state.books[state.currentBook] || (state.books[state.currentBook] = []);

    if (state.editingId === null) {
      const payload = {
        amount: Number(amount.toFixed(2)),
        content,
        time: new Date(timeVal).toISOString(),
        location,
        category,
        excludeFromTotal,
        createdAt: new Date().toISOString()
      };

      if (state.currentUser) {
        const firebaseId = await addRecordToCloud(state.currentUser.uid, state.currentBook, payload);
        list.push(normalizeRecord({ ...payload, firebaseId, id: firebaseId }));
      } else {
        const localId = generateLocalId();
        list.push(normalizeRecord({ ...payload, id: localId }));
      }

      saveLocal();
      closeModal("formModal");
      state.currentPageIndex = 0;
      refreshUI();
      showToast("✅ 新增成功");
    } else {
      const idx = list.findIndex(r => getRecordId(r) === String(state.editingId));
      if (idx === -1) {
        showToast("找不到欲編輯的記錄");
        return;
      }

      const oldRecord = list[idx];
      const updated = normalizeRecord({
        ...oldRecord,
        amount: Number(amount.toFixed(2)),
        content,
        time: new Date(timeVal).toISOString(),
        location,
        category,
        excludeFromTotal,
        updatedAt: new Date().toISOString()
      });

      if (state.currentUser && updated.firebaseId) {
        await updateRecordInCloud(state.currentUser.uid, state.currentBook, updated.firebaseId, updated);
      }

      list[idx] = updated;
      saveLocal();
      closeModal("formModal");
      refreshUI();
      showToast("✅ 修改成功");
    }
  } catch (err) {
    console.error("儲存記錄失敗:", err);
    showToast(`⚠️ ${describeFirebaseError(err)}`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function handleDeleteRecord(record) {
  if (!confirm(`確認刪除？\n\n「${record.content}」\nNT$ ${formatMoney(record.amount)}`)) return;

  try {
    if (state.currentUser && record.firebaseId) {
      await deleteRecordFromCloud(state.currentUser.uid, state.currentBook, record.firebaseId);
    }

    const targetId = getRecordId(record);
    state.books[state.currentBook] = (state.books[state.currentBook] || [])
      .filter(r => getRecordId(r) !== targetId);

    saveLocal();
    closeModal("detailModal");
    refreshUI();
    showToast("🗑️ 已刪除記錄");
  } catch (err) {
    console.error("刪除記錄失敗:", err);
    showToast(`⚠️ ${describeFirebaseError(err)}`);
  }
}

async function handleDuplicateRecord() {
  const record = findRecordInCurrentBook(state.selectedRecordId);
  if (!record) return;

  const copyPayload = {
    amount: Number(record.amount),
    content: record.content,
    time: new Date().toISOString(),
    location: record.location || "",
    category: record.category || "其他",
    excludeFromTotal: Boolean(record.excludeFromTotal),
    createdAt: new Date().toISOString()
  };

  try {
    const list = state.books[state.currentBook] || (state.books[state.currentBook] = []);
    if (state.currentUser) {
      const firebaseId = await addRecordToCloud(state.currentUser.uid, state.currentBook, copyPayload);
      list.push(normalizeRecord({ ...copyPayload, firebaseId, id: firebaseId }));
    } else {
      list.push(normalizeRecord({ ...copyPayload, id: generateLocalId() }));
    }

    saveLocal();
    closeModal("detailModal");
    state.currentPageIndex = 0;
    refreshUI();
    showToast("📑 已複製記錄");
  } catch (err) {
    console.error("複製記錄失敗:", err);
    showToast(`⚠️ ${describeFirebaseError(err)}`);
  }
}

// =========================================================
// 自訂月份選擇器 (免先切換年/月，直接按確認即可篩選當月)
// =========================================================
function renderMonthPickerGrid() {
  const yearDisplay = $("#pickerYearDisplay");
  if (yearDisplay) yearDisplay.textContent = `${pickerYear} 年`;

  const grid = $("#monthGrid");
  if (!grid) return;

  grid.innerHTML = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    const isActive = m === pickerMonth;
    return `<button type="button" class="month-cell ${isActive ? "active" : ""}" data-month="${m}">${m} 月</button>`;
  }).join("");

  grid.querySelectorAll(".month-cell").forEach(btn => {
    btn.addEventListener("click", () => {
      pickerMonth = Number(btn.dataset.month);
      renderMonthPickerGrid();
    });
    btn.addEventListener("dblclick", () => {
      pickerMonth = Number(btn.dataset.month);
      applySelectedMonthFromPicker();
    });
  });
}

function openMonthPickerModal() {
  closeAllColumnPopovers();
  if (state.currentView === "month" && state.selectedMonth) {
    const [y, m] = state.selectedMonth.split("-").map(Number);
    if (y && m) {
      pickerYear = y;
      pickerMonth = m;
    }
  } else {
    const now = new Date();
    pickerYear = now.getFullYear();
    pickerMonth = now.getMonth() + 1;
  }
  renderMonthPickerGrid();
  openModal("monthPickerModal");
}

function applySelectedMonthFromPicker() {
  const ym = `${pickerYear}-${String(pickerMonth).padStart(2, "0")}`;
  state.selectedMonth = ym;
  state.currentView = "month";
  state.currentPeriod = "all";
  state.dateFrom = "";
  state.dateTo = "";
  state.currentPageIndex = 0;
  closeModal("monthPickerModal");
  refreshUI();
}

// =========================================================
// 表格標題欄 Popover 下拉定位與開關
// =========================================================
function closeAllColumnPopovers() {
  $$(".col-popover").forEach(p => p.classList.remove("show"));
  $$(".th-icon-btn").forEach(b => b.classList.remove("open"));
}

function toggleColumnPopover(triggerBtn) {
  const targetId = triggerBtn.dataset.popover;
  const popover = $("#" + targetId);
  if (!popover) return;

  const wasOpen = popover.classList.contains("show");
  closeAllColumnPopovers();

  if (wasOpen) return;

  popover.classList.add("show");
  triggerBtn.classList.add("open");

  if (window.innerWidth > 700) {
    const wrap = $("#tableHeaderWrap");
    if (wrap) {
      const wrapRect = wrap.getBoundingClientRect();
      const btnRect = triggerBtn.getBoundingClientRect();
      const popWidth = popover.offsetWidth || 260;
      let leftPos = btnRect.left - wrapRect.left - 12;
      const maxLeft = Math.max(8, wrapRect.width - popWidth - 10);
      leftPos = Math.max(8, Math.min(leftPos, maxLeft));
      popover.style.left = `${leftPos}px`;
    }
  }

  if (targetId === "colContentPopover") {
    setTimeout(() => $("#colContentInput")?.focus(), 40);
  } else if (targetId === "colAmountPopover") {
    setTimeout(() => $("#minAmountInput")?.focus(), 40);
  }
}

// =========================================================
// 選擇時段匯出彈窗邏輯
// =========================================================
async function collectBaseRecordsForExport(scope) {
  if (scope !== "all") {
    return (state.books[state.currentBook] || []).map(r => ({
      ...r,
      _bookName: state.currentBook
    }));
  }

  if (state.currentUser) {
    const missingBooks = Object.keys(state.books).filter(b => !state.loadedCloudBooks.has(b));
    for (const bName of missingBooks) {
      try {
        const cloudRecs = await fetchBookRecordsFromCloud(state.currentUser.uid, bName);
        state.books[bName] = cloudRecs.map(normalizeRecord);
        state.loadedCloudBooks.add(bName);
      } catch (err) {
        console.warn(`匯出前同步帳本「${bName}」失敗，改用本機快取:`, err);
      }
    }
    saveLocal(state.currentUser.uid);
  }

  const combined = [];
  Object.entries(state.books).forEach(([bookName, arr]) => {
    (arr || []).forEach(r => combined.push({ ...r, _bookName: bookName }));
  });
  return combined;
}

async function computeExportCandidate() {
  const scope = $("#exportBookScope")?.value || "current";
  const includeBookColumn = scope === "all";

  if (exportRangeMode === "filtered" && scope === "current") {
    const recs = getFilteredRecords().map(r => ({ ...r, _bookName: state.currentBook }));
    return {
      records: recs,
      includeBookColumn: false,
      label: `${state.currentBook}_篩選結果`
    };
  }

  const baseRecords = await collectBaseRecordsForExport(scope);
  const scopeLabel = includeBookColumn ? "全部帳本" : state.currentBook;

  let matched = baseRecords;
  let periodLabel = "全部時間";

  if (exportRangeMode === "month") {
    const y = $("#exportYearSelect")?.value || new Date().getFullYear();
    const m = $("#exportMonthSelect")?.value || String(new Date().getMonth() + 1).padStart(2, "0");
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    matched = filterRecordsByPeriodOrRange(baseRecords, { mode: "month", month: ym });
    periodLabel = ym;
  } else if (exportRangeMode === "range") {
    let from = $("#exportDateFrom")?.value || "";
    let to = $("#exportDateTo")?.value || "";
    if (from && to && from > to) {
      [from, to] = [to, from];
    }
    matched = filterRecordsByPeriodOrRange(baseRecords, { mode: "range", dateFrom: from, dateTo: to });
    periodLabel = `${from || "起點"}_至_${to || "終點"}`;
  } else if (exportRangeMode === "filtered" && includeBookColumn) {
    const catActive = isCategoryFilterActive();
    const catSet = catActive ? new Set(state.selectedCategories) : null;
    matched = baseRecords.filter(r => {
      if (catSet && !catSet.has(r.category || "其他")) return false;
      if (state.minAmount !== "" && Number(r.amount) < Number(state.minAmount)) return false;
      if (state.maxAmount !== "" && Number(r.amount) > Number(state.maxAmount)) return false;
      if (state.currentSearch.trim()) {
        const kw = state.currentSearch.trim().toLowerCase();
        if (
          !(r.content || "").toLowerCase().includes(kw) &&
          !(r.location || "").toLowerCase().includes(kw) &&
          !(r.category || "").toLowerCase().includes(kw)
        ) return false;
      }
      return true;
    });
    if (state.currentView === "month" && state.selectedMonth) {
      matched = filterRecordsByPeriodOrRange(matched, { mode: "month", month: state.selectedMonth });
    } else if (state.currentView === "range") {
      matched = filterRecordsByPeriodOrRange(matched, { mode: "range", dateFrom: state.dateFrom, dateTo: state.dateTo });
    }
    periodLabel = "篩選結果";
  }

  matched.sort((a, b) => (new Date(b.time).getTime() || 0) - (new Date(a.time).getTime() || 0));

  return {
    records: matched,
    includeBookColumn,
    label: `${scopeLabel}_${periodLabel}`
  };
}

async function updateExportPreview() {
  const previewEl = $("#exportPreviewBox");
  const confirmBtn = $("#confirmExportBtn");
  if (!previewEl) return;

  $("#exportMonthBox")?.classList.toggle("hidden", exportRangeMode !== "month");
  $("#exportRangeBox")?.classList.toggle("hidden", exportRangeMode !== "range");
  $$("#exportModeTabs [data-export-mode]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.exportMode === exportRangeMode);
  });

  const { records } = await computeExportCandidate();
  const totalAmt = records
    .filter(r => !r.excludeFromTotal)
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  previewEl.textContent = `預計匯出：${records.length.toLocaleString("zh-TW")} 筆記錄（總計金額 NT$ ${formatMoney(totalAmt)}）`;
  if (confirmBtn) confirmBtn.disabled = records.length === 0;
}

function openExportModal() {
  const now = new Date();
  const scopeSelect = $("#exportBookScope");
  if (scopeSelect) {
    scopeSelect.options[0].textContent = `目前帳本（${state.currentBook}）`;
    scopeSelect.value = "current";
  }

  const defaultYm = (state.currentView === "month" && state.selectedMonth)
    ? state.selectedMonth
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const [defY, defM] = defaultYm.split("-");
  if ($("#exportYearSelect")) $("#exportYearSelect").value = defY;
  if ($("#exportMonthSelect")) $("#exportMonthSelect").value = defM;

  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  if ($("#exportDateFrom") && !$("#exportDateFrom").value) {
    $("#exportDateFrom").value = toDateInputValue(firstOfMonth);
  }
  if ($("#exportDateTo") && !$("#exportDateTo").value) {
    $("#exportDateTo").value = toDateInputValue(now);
  }

  if (state.currentView === "month" && state.selectedMonth) {
    exportRangeMode = "month";
  } else if (state.currentView === "range") {
    exportRangeMode = "range";
    if ($("#exportDateFrom")) $("#exportDateFrom").value = state.dateFrom;
    if ($("#exportDateTo")) $("#exportDateTo").value = state.dateTo;
  }

  openModal("exportModal");
  updateExportPreview();
}

function applyExportDatePreset(preset) {
  const now = new Date();
  let start = new Date(now);
  const end = new Date(now);

  if (preset === "week") {
    const day = start.getDay();
    const diff = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - diff);
  } else if (preset === "month") {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
  } else if (preset === "last30") {
    start.setDate(start.getDate() - 29);
  } else if (preset === "year") {
    start = new Date(now.getFullYear(), 0, 1);
  }

  if ($("#exportDateFrom")) $("#exportDateFrom").value = toDateInputValue(start);
  if ($("#exportDateTo")) $("#exportDateTo").value = toDateInputValue(end);
  $$("[data-export-preset]").forEach(b => b.classList.toggle("active", b.dataset.exportPreset === preset));
  updateExportPreview();
}

async function handleConfirmExport() {
  const format = $("#exportFormatSelect")?.value || "csv";
  const { records, includeBookColumn, label } = await computeExportCandidate();
  const ok = exportRecords({
    records,
    format,
    filenameLabel: label,
    includeBookColumn
  });
  if (ok) closeModal("exportModal");
}

// =========================================================
// 匯入與帳號登入控制
// =========================================================
function triggerImportDialog() {
  $("#fileInput")?.click();
}

async function handleFileInputChange(e) {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    const normalizedList = await parseImportedFile(file);
    if (!confirm(`即將匯入 ${normalizedList.length} 筆資料至「${state.currentBook}」帳本。\n\n按「確定」後會加入現有資料。`)) {
      return;
    }

    setLoadingUI(true, `⏳ 正在批次匯入 ${normalizedList.length} 筆資料...`);
    const list = state.books[state.currentBook] || (state.books[state.currentBook] = []);

    if (state.currentUser) {
      const created = await batchAddRecordsToCloud(state.currentUser.uid, state.currentBook, normalizedList);
      created.forEach(r => list.push(normalizeRecord(r)));
    } else {
      normalizedList.forEach(r => list.push(normalizeRecord({ ...r, id: generateLocalId() })));
    }

    state.currentPageIndex = 0;
    saveLocal();
    setLoadingUI(false);
    refreshUI();
    showToast(`📥 成功匯入 ${normalizedList.length} 筆資料`);
  } catch (err) {
    console.error("匯入失敗:", err);
    setLoadingUI(false);
    refreshUI();
    showToast(`⚠️ 匯入失敗：${err.message || "請檢查 CSV / JSON 格式"}`);
  } finally {
    e.target.value = "";
  }
}

async function handleLoginOrLogout() {
  if (state.currentUser) {
    if (confirm("確定要登出雲端帳號嗎？")) {
      await logoutFirebase();
      showToast("👋 已登出帳號");
    }
  } else {
    openModal("loginModal");
  }
}

async function handleManualSync() {
  if (!state.currentUser) {
    showToast("💡 請先登入 Google 帳號以啟用雲端同步");
    openModal("loginModal");
    return;
  }
  state.loadedCloudBooks.clear();
  await syncCloudBooksAndCurrentRecords({
    knownLocalBooks: Object.keys(state.books),
    showSuccessToast: true
  });
}

// =========================================================
// 初始化主題、字體、圖表偏好與所有事件綁定
// =========================================================
function initPreferences() {
  if (localStorage.getItem(THEME_STORAGE_KEY) === "dark") {
    document.body.classList.add("dark");
  }

  const savedFont = localStorage.getItem(FONT_STORAGE_KEY);
  if (savedFont) {
    const slider = $("#fontSlider");
    if (slider) slider.value = savedFont;
    document.documentElement.style.setProperty("--font-size", savedFont + "px");
  }

  const savedChartType = localStorage.getItem(CHART_TYPE_STORAGE_KEY);
  if (savedChartType === "pie" || savedChartType === "line") {
    state.chartType = savedChartType;
  }

  if (localStorage.getItem(CHART_COLLAPSED_STORAGE_KEY) === "true") {
    state.chartCollapsed = true;
  }
}

function bindEvents() {
  // 新增帳本與新增記錄
  $("#addBookBtn")?.addEventListener("click", handleAddBook);
  $("#addBtn")?.addEventListener("click", openAddModal);
  $("#recordForm")?.addEventListener("submit", handleFormSubmit);

  // 圖表類型切換與折疊開關
  $$("[data-chart-type]").forEach(btn => {
    btn.addEventListener("click", () => {
      const nextType = btn.dataset.chartType;
      if (nextType === state.chartType && !state.chartCollapsed) return;
      state.chartType = nextType;
      state.chartCollapsed = false;
      localStorage.setItem(CHART_TYPE_STORAGE_KEY, state.chartType);
      localStorage.setItem(CHART_COLLAPSED_STORAGE_KEY, "false");
      refreshUI();
    });
  });

  $("#toggleChartBtn")?.addEventListener("click", () => {
    state.chartCollapsed = !state.chartCollapsed;
    localStorage.setItem(CHART_COLLAPSED_STORAGE_KEY, String(state.chartCollapsed));
    refreshUI();
  });

  // 快捷金額累加
  $$("[data-add-money]").forEach(btn => {
    btn.addEventListener("click", () => {
      const add = Number(btn.dataset.addMoney);
      const input = $("#amountInput");
      const current = Number(input.value) || 0;
      input.value = (current + add).toFixed(2).replace(/\.00$/, "");
      input.focus();
    });
  });

  // 地圖選點
  $("#mapBtn")?.addEventListener("click", openMapPicker);
  initMapPickerEvents();

  // 彈窗關閉
  $$("[data-close]").forEach(btn => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });
  $$(".modal-backdrop").forEach(backdrop => {
    backdrop.addEventListener("click", e => {
      if (e.target === backdrop) backdrop.classList.remove("show");
    });
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      closeAllColumnPopovers();
      closeAllModals();
    }
  });

  // 一鍵重設所有篩選
  $("#resetAllFiltersBtn")?.addEventListener("click", () => {
    resetAllFiltersState();
    closeAllColumnPopovers();
    refreshUI();
    showToast("已清除所有篩選條件");
  });

  // 自訂月份選擇器彈窗事件
  $("#prevYearBtn")?.addEventListener("click", () => {
    pickerYear--;
    renderMonthPickerGrid();
  });
  $("#nextYearBtn")?.addEventListener("click", () => {
    pickerYear++;
    renderMonthPickerGrid();
  });
  $("#jumpCurrentMonthBtn")?.addEventListener("click", () => {
    const now = new Date();
    pickerYear = now.getFullYear();
    pickerMonth = now.getMonth() + 1;
    renderMonthPickerGrid();
  });
  $("#confirmMonthPickerBtn")?.addEventListener("click", applySelectedMonthFromPicker);

  // -------------------------------------------------------
  // 表格標題欄：排序與四個欄位直覺篩選 Popover
  // -------------------------------------------------------
  $$(".th-sort-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const field = btn.dataset.sort;
      if (state.sortField === field) {
        state.sortDirection *= -1;
      } else {
        state.sortField = field;
        state.sortDirection = field === "time" ? -1 : 1;
      }
      state.currentPageIndex = 0;
      refreshUI();
    });
  });

  $$("[data-popover]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      toggleColumnPopover(btn);
    });
  });

  $$(".col-popover").forEach(pop => {
    pop.addEventListener("click", e => e.stopPropagation());
  });

  $$("[data-close-popover]").forEach(btn => {
    btn.addEventListener("click", closeAllColumnPopovers);
  });

  document.addEventListener("click", e => {
    if (!e.target.closest(".col-popover") && !e.target.closest("[data-popover]")) {
      closeAllColumnPopovers();
    }
  });

  // 0) 消費類別多選篩選
  $$(".category-check-option").forEach(opt => {
    opt.addEventListener("click", () => {
      const cat = opt.dataset.category;
      const idx = state.selectedCategories.indexOf(cat);
      if (idx >= 0) {
        state.selectedCategories.splice(idx, 1);
      } else {
        state.selectedCategories.push(cat);
      }
      state.currentPageIndex = 0;
      refreshUI();
    });
  });

  $("#selectAllCategoriesBtn")?.addEventListener("click", () => {
    state.selectedCategories = [...CATEGORIES];
    state.currentPageIndex = 0;
    refreshUI();
  });

  $("#clearCategoriesBtn")?.addEventListener("click", () => {
    state.selectedCategories = [];
    state.currentPageIndex = 0;
    refreshUI();
  });

  // 1) 消費內容篩選（與頂部搜尋框即時雙向同步）
  const handleKeywordChange = val => {
    state.currentSearch = val;
    state.currentPageIndex = 0;
    refreshUI();
  };
  $("#searchInput")?.addEventListener("input", e => handleKeywordChange(e.target.value));
  $("#colContentInput")?.addEventListener("input", e => handleKeywordChange(e.target.value));
  $("#clearContentFilterBtn")?.addEventListener("click", () => {
    state.currentSearch = "";
    state.currentPageIndex = 0;
    closeAllColumnPopovers();
    refreshUI();
  });

  // 2) 消費時間欄位篩選
  $$("#colTimePopover [data-period]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.currentPeriod = btn.dataset.period;
      state.currentView = "all";
      state.selectedMonth = "";
      state.dateFrom = "";
      state.dateTo = "";
      state.currentPageIndex = 0;
      closeAllColumnPopovers();
      refreshUI();
    });
  });

  $("#colOpenMonthPickerBtn")?.addEventListener("click", openMonthPickerModal);

  $("#applyTimeRangeBtn")?.addEventListener("click", () => {
    let from = $("#colDateFrom")?.value || "";
    let to = $("#colDateTo")?.value || "";
    if (!from && !to) {
      showToast("請至少選擇開始日期或結束日期");
      return;
    }
    if (from && to && from > to) {
      [from, to] = [to, from];
    }
    state.dateFrom = from;
    state.dateTo = to;
    state.currentView = "range";
    state.selectedMonth = "";
    state.currentPeriod = "all";
    state.currentPageIndex = 0;
    closeAllColumnPopovers();
    refreshUI();
  });

  $("#clearTimeFilterBtn")?.addEventListener("click", () => {
    state.currentView = "all";
    state.selectedMonth = "";
    state.currentPeriod = "all";
    state.dateFrom = "";
    state.dateTo = "";
    state.currentPageIndex = 0;
    closeAllColumnPopovers();
    refreshUI();
  });

  // 3) 消費金額（價格）欄位篩選
  const applyPriceRange = (minRaw, maxRaw) => {
    let minStr = String(minRaw ?? "").trim();
    let maxStr = String(maxRaw ?? "").trim();
    if (minStr !== "" && maxStr !== "" && Number(minStr) > Number(maxStr)) {
      [minStr, maxStr] = [maxStr, minStr];
    }
    state.minAmount = minStr;
    state.maxAmount = maxStr;
    state.currentPageIndex = 0;
    closeAllColumnPopovers();
    refreshUI();
  };

  $("#applyAmountFilterBtn")?.addEventListener("click", () => {
    applyPriceRange($("#minAmountInput")?.value, $("#maxAmountInput")?.value);
  });

  $$("[data-price-preset]").forEach(btn => {
    btn.addEventListener("click", () => {
      const [minPart, maxPart] = btn.dataset.pricePreset.split("-");
      applyPriceRange(minPart, maxPart);
    });
  });

  $("#clearAmountFilterBtn")?.addEventListener("click", () => {
    applyPriceRange("", "");
  });

  // -------------------------------------------------------
  // 詳細資訊彈窗按鈕
  // -------------------------------------------------------
  $("#duplicateBtn")?.addEventListener("click", handleDuplicateRecord);
  $("#editBtn")?.addEventListener("click", () => {
    const rec = findRecordInCurrentBook(state.selectedRecordId);
    if (rec) openEditModal(rec);
  });
  $("#deleteBtn")?.addEventListener("click", async () => {
    const rec = findRecordInCurrentBook(state.selectedRecordId);
    if (rec) await handleDeleteRecord(rec);
  });

  // -------------------------------------------------------
  // 選擇時段匯出彈窗事件
  // -------------------------------------------------------
  $("#exportBtn")?.addEventListener("click", openExportModal);
  $("#exportBookScope")?.addEventListener("change", updateExportPreview);
  $("#exportYearSelect")?.addEventListener("input", updateExportPreview);
  $("#exportMonthSelect")?.addEventListener("change", updateExportPreview);
  $("#exportDateFrom")?.addEventListener("change", () => {
    $$("[data-export-preset]").forEach(b => b.classList.remove("active"));
    updateExportPreview();
  });
  $("#exportDateTo")?.addEventListener("change", () => {
    $$("[data-export-preset]").forEach(b => b.classList.remove("active"));
    updateExportPreview();
  });
  $$("#exportModeTabs [data-export-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      exportRangeMode = btn.dataset.exportMode;
      updateExportPreview();
    });
  });
  $$("[data-export-preset]").forEach(btn => {
    btn.addEventListener("click", () => applyExportDatePreset(btn.dataset.exportPreset));
  });
  $("#confirmExportBtn")?.addEventListener("click", handleConfirmExport);

  // -------------------------------------------------------
  // 同步、匯入、登入與手機更多選單
  // -------------------------------------------------------
  $("#syncBtn")?.addEventListener("click", handleManualSync);
  $("#importBtn")?.addEventListener("click", triggerImportDialog);
  $("#loginBtn")?.addEventListener("click", handleLoginOrLogout);
  $("#fileInput")?.addEventListener("change", handleFileInputChange);

  const moreMenuBtn = $("#moreMenuBtn");
  const moreMenu = $("#moreMenu");
  if (moreMenuBtn && moreMenu) {
    moreMenuBtn.addEventListener("click", e => {
      e.stopPropagation();
      moreMenu.classList.toggle("show");
    });
    document.addEventListener("click", () => moreMenu.classList.remove("show"));

    $("#mobileSyncBtn")?.addEventListener("click", e => {
      e.stopPropagation();
      moreMenu.classList.remove("show");
      handleManualSync();
    });
    $("#mobileExportBtn")?.addEventListener("click", e => {
      e.stopPropagation();
      moreMenu.classList.remove("show");
      openExportModal();
    });
    $("#mobileImportBtn")?.addEventListener("click", e => {
      e.stopPropagation();
      moreMenu.classList.remove("show");
      triggerImportDialog();
    });
    $("#mobileLoginBtn")?.addEventListener("click", e => {
      e.stopPropagation();
      moreMenu.classList.remove("show");
      handleLoginOrLogout();
    });
  }

  // 主題與字體大小調整
  $("#themeBtn")?.addEventListener("click", () => {
    document.body.classList.toggle("dark");
    localStorage.setItem(THEME_STORAGE_KEY, document.body.classList.contains("dark") ? "dark" : "light");
    refreshUI();
  });

  $("#fontSlider")?.addEventListener("input", e => {
    const size = e.target.value;
    document.documentElement.style.setProperty("--font-size", size + "px");
    localStorage.setItem(FONT_STORAGE_KEY, size);
  });

  // Google 登入按鈕
  $("#googleLoginBtn")?.addEventListener("click", async () => {
    try {
      await loginWithGoogle();
      closeModal("loginModal");
      showToast("🔓 Google 登入成功");
    } catch (err) {
      console.error("Google 登入失敗:", err);
      if (err?.code !== "auth/popup-closed-by-user") {
        showToast("⚠️ " + describeFirebaseError(err));
      }
    }
  });
}

// =========================================================
// 啟動流程
// =========================================================
function bootstrap() {
  initPreferences();
  bindEvents();

  loadLocal(null);
  refreshBookBar();
  setLoadingUI(true, "⏳ 正在檢查登入狀態與載入資料...");

  onAuthChange(async user => {
    state.authReady = true;
    state.currentUser = user || null;
    state.loadedCloudBooks.clear();
    updateAuthUI(state.currentUser);

    if (state.currentUser) {
      const knownLocalBooks = loadLocal(state.currentUser.uid);
      refreshBookBar();
      await syncCloudBooksAndCurrentRecords({
        knownLocalBooks,
        showSuccessToast: true
      });
    } else {
      state.loadRequestId++;
      setLoadingUI(false);
      loadLocal(null);
      refreshBookBar();
      refreshUI();
    }
  });
}

bootstrap();
