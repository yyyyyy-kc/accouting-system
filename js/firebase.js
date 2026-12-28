// =========================================================
// Firebase 認證與 Cloud Firestore 資料存取模組 (js/firebase.js)
// =========================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  initializeFirestore,
  getFirestore,
  collection,
  doc,
  addDoc,
  setDoc,
  deleteDoc,
  getDocs,
  writeBatch,
  query,
  limit
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

import { FIREBASE_CONFIG, DEFAULT_BOOK_NAME, CLOUD_TIMEOUT_MS } from "./config.js?v=20261228-5";

const firebaseApp = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(firebaseApp);

// 啟用 experimentalAutoDetectLongPolling，解決校園網路 / 手機行動網路 / 防火牆阻擋 WebChannel 導致讀取卡死的問題
let db;
try {
  db = initializeFirestore(firebaseApp, {
    experimentalAutoDetectLongPolling: true
  });
} catch {
  db = getFirestore(firebaseApp);
}

const googleProvider = new GoogleAuthProvider();
const BATCH_CHUNK_SIZE = 450; // Firestore 單次 batch 上限為 500 筆

/**
 * 為雲端請求加上逾時保護，避免弱網環境下無限卡在「讀取中」
 */
function withTimeout(promise, ms = CLOUD_TIMEOUT_MS) {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error("CLOUD_TIMEOUT");
      err.code = "cloud-timeout";
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timerId));
}

/**
 * 將 Firebase 錯誤轉換為清楚的中文提示
 */
export function describeFirebaseError(err) {
  const code = err?.code || "";
  if (code === "cloud-timeout") return "雲端連線逾時，請檢查網路狀態";
  if (code === "permission-denied") return "雲端權限不足，請確認 Firestore 規則或重新登入";
  if (code === "unauthenticated") return "登入憑證已過期，請重新登入";
  if (code === "unavailable") return "目前無法連上 Firebase 伺服器（可能處於離線狀態）";
  if (code === "resource-exhausted") return "今日 Firebase 免費讀取額度已滿，請稍後再試";
  if (code === "auth/popup-blocked") return "登入彈窗被瀏覽器攔截，請允許彈出視窗或改用系統預設瀏覽器開啟";
  if (code === "auth/unauthorized-domain") return "此網域尚未加入 Firebase Authentication 授權網域";
  if (code === "auth/network-request-failed") return "網路連線失敗，請檢查網路後重試";
  return err?.message ? `雲端操作失敗（${err.message}）` : "雲端操作失敗";
}

// =========================================================
// 認證 (Auth)
// =========================================================
export function onAuthChange(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function loginWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function logoutFirebase() {
  return signOut(auth);
}

// =========================================================
// 帳本與記錄路徑輔助
// =========================================================
function booksCollectionRef(uid) {
  return collection(db, "users", uid, "books");
}

function bookDocRef(uid, bookName) {
  return doc(db, "users", uid, "books", bookName);
}

function recordsCollectionRef(uid, bookName) {
  return collection(db, "users", uid, "books", bookName, "records");
}

// =========================================================
// 帳本管理 (Books)
// =========================================================
/**
 * 同步使用者雲端所有帳本名稱，並自動修復「只有 records 子集合卻缺少父帳本文件」的幽靈帳本
 */
export async function fetchBooksListFromCloud(uid, knownLocalBooks = []) {
  const snapshot = await withTimeout(getDocs(booksCollectionRef(uid)));
  const foundSet = new Set();

  snapshot.forEach(docSnap => {
    if (docSnap.id) foundSet.add(docSnap.id);
  });

  // 檢查本機已知帳本與「預設」帳本是否在雲端有孤立的 records 子集合（幽靈父文件修復）
  const candidates = [...new Set([DEFAULT_BOOK_NAME, ...knownLocalBooks])]
    .filter(name => name && !foundSet.has(name))
    .slice(0, 10);

  for (const candidate of candidates) {
    try {
      const subSnap = await withTimeout(
        getDocs(query(recordsCollectionRef(uid, candidate), limit(1))),
        6000
      );
      if (!subSnap.empty) {
        foundSet.add(candidate);
        // 補建父文件，確保之後 getDocs(books) 都能直接查到
        setDoc(bookDocRef(uid, candidate), { name: candidate }, { merge: true }).catch(() => {});
      }
    } catch {
      // 忽略單一候選探測失敗
    }
  }

  let createdDefault = false;
  if (foundSet.size === 0) {
    await withTimeout(
      setDoc(bookDocRef(uid, DEFAULT_BOOK_NAME), {
        name: DEFAULT_BOOK_NAME,
        createdAt: new Date().toISOString()
      }, { merge: true })
    );
    foundSet.add(DEFAULT_BOOK_NAME);
    createdDefault = true;
  }

  return {
    bookNames: [...foundSet],
    createdDefault
  };
}

export async function createBookInCloud(uid, bookName) {
  await withTimeout(
    setDoc(bookDocRef(uid, bookName), {
      name: bookName,
      createdAt: new Date().toISOString()
    }, { merge: true })
  );
}

export async function deleteBookInCloud(uid, bookName) {
  const recCol = recordsCollectionRef(uid, bookName);
  const snapshot = await withTimeout(getDocs(recCol), 20000);
  const docs = snapshot.docs;

  // 分批刪除（避免超過 Firestore 單批 500 筆上限）
  for (let i = 0; i < docs.length; i += BATCH_CHUNK_SIZE) {
    const chunk = docs.slice(i, i + BATCH_CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach(d => batch.delete(d.ref));
    await withTimeout(batch.commit(), 20000);
  }

  await withTimeout(deleteDoc(bookDocRef(uid, bookName)));
}

// =========================================================
// 消費記錄 CRUD (Records)
// =========================================================
/**
 * 讀取指定帳本的所有記錄。
 * 不在 Firestore 端混用跨欄位 where + orderBy，徹底消除複合索引缺失錯誤與漏欄位被隱性排除的問題。
 */
export async function fetchBookRecordsFromCloud(uid, bookName) {
  const snap = await withTimeout(getDocs(recordsCollectionRef(uid, bookName)), 15000);

  // 若「預設」帳本目前為空，額外檢查早期單帳本時代的路徑 users/{uid}/records 是否留有舊資料
  if (snap.empty && bookName === DEFAULT_BOOK_NAME) {
    try {
      const legacyCol = collection(db, "users", uid, "records");
      const legacySnap = await withTimeout(getDocs(legacyCol), 6000);
      if (!legacySnap.empty) {
        // 自動將早期舊路徑記錄安全複製遷移至「預設」帳本
        const migrated = [];
        const legacyDocs = legacySnap.docs;
        await setDoc(bookDocRef(uid, DEFAULT_BOOK_NAME), { name: DEFAULT_BOOK_NAME }, { merge: true });
        for (let i = 0; i < legacyDocs.length; i += BATCH_CHUNK_SIZE) {
          const chunk = legacyDocs.slice(i, i + BATCH_CHUNK_SIZE);
          const batch = writeBatch(db);
          chunk.forEach(oldDoc => {
            const newRef = doc(recordsCollectionRef(uid, DEFAULT_BOOK_NAME), oldDoc.id);
            const data = oldDoc.data();
            const { id, firebaseId, ...cleanData } = data;
            batch.set(newRef, cleanData);
            migrated.push({ ...cleanData, firebaseId: oldDoc.id, id: oldDoc.id });
          });
          await withTimeout(batch.commit(), 20000);
        }
        return migrated;
      }
    } catch {
      // 若無權限或無舊集合則直接回傳空陣列
    }
  }

  return snap.docs.map(d => ({
    ...d.data(),
    firebaseId: d.id,
    id: d.id
  }));
}

export async function addRecordToCloud(uid, bookName, recordData) {
  const { id, firebaseId, ...payload } = recordData;
  // 確保父帳本文件存在，避免產生幽靈子集合
  setDoc(bookDocRef(uid, bookName), { name: bookName }, { merge: true }).catch(() => {});
  const docRef = await withTimeout(addDoc(recordsCollectionRef(uid, bookName), payload));
  return docRef.id;
}

export async function updateRecordInCloud(uid, bookName, firebaseId, recordData) {
  const { id, firebaseId: _fid, ...payload } = recordData;
  const ref = doc(db, "users", uid, "books", bookName, "records", firebaseId);
  await withTimeout(setDoc(ref, payload));
}

export async function deleteRecordFromCloud(uid, bookName, firebaseId) {
  const ref = doc(db, "users", uid, "books", bookName, "records", firebaseId);
  await withTimeout(deleteDoc(ref));
}

/**
 * 批次新增匯入記錄（比原本逐筆 addDoc 快數十倍，且不易中途斷線）
 */
export async function batchAddRecordsToCloud(uid, bookName, recordsList) {
  await withTimeout(
    setDoc(bookDocRef(uid, bookName), { name: bookName }, { merge: true })
  );

  const recCol = recordsCollectionRef(uid, bookName);
  const created = [];

  for (let i = 0; i < recordsList.length; i += BATCH_CHUNK_SIZE) {
    const chunk = recordsList.slice(i, i + BATCH_CHUNK_SIZE);
    const batch = writeBatch(db);

    chunk.forEach(item => {
      const { id, firebaseId, ...payload } = item;
      const newRef = doc(recCol);
      batch.set(newRef, payload);
      created.push({
        ...payload,
        firebaseId: newRef.id,
        id: newRef.id
      });
    });

    await withTimeout(batch.commit(), 25000);
  }

  return created;
}
