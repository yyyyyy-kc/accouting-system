// =========================================================
// 全域設定與常數 (js/config.js)
// =========================================================

// Firebase Web 專案設定（公開識別設定，安全性由 Firestore Security Rules 與網域白名單保護）
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAYG2UObkOr-jnSI7ZfO4jsQb2ZSScOSoI",
  authDomain: "accounting-system-b42ba.firebaseapp.com",
  projectId: "accounting-system-b42ba",
  storageBucket: "accounting-system-b42ba.firebasestorage.app",
  messagingSenderId: "112901288885",
  appId: "1:112901288885:web:350f90297018165d941ffc",
  measurementId: "G-XSP0NTY9ED"
};

export const DEFAULT_BOOK_NAME = "預設";
export const PAGE_SIZE = 100;
export const CLOUD_TIMEOUT_MS = 12000;

export const STORAGE_KEY_PREFIX = "accountingRecords";
export const THEME_STORAGE_KEY = "accountingTheme";
export const FONT_STORAGE_KEY = "accountingFontSize";
export const CHART_TYPE_STORAGE_KEY = "accountingChartType";
export const CHART_COLLAPSED_STORAGE_KEY = "accountingChartCollapsed";

export const CATEGORIES = [
  "餐飲",
  "交通",
  "購物",
  "娛樂",
  "房租",
  "醫療",
  "生活費",
  "學費",
  "其他"
];

export const CATEGORY_COLORS = {
  "餐飲": "#ffe1c7",
  "交通": "#dceaff",
  "購物": "#f6d9ec",
  "娛樂": "#e5ddff",
  "房租": "#d9efe0",
  "醫療": "#d8eeee",
  "生活費": "#f7e0b0",
  "學費": "#d4c4f0",
  "其他": "#e7e4df"
};
