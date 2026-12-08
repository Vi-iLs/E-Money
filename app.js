(() => {
  "use strict";

  const DB_NAME = "e-money-personal";
  const DB_VERSION = 1;
  const STORE = "appState";
  const DEFAULT_DATA = {
    id: "main",
    accounts: [
      { id: "acc_bca", name: "BCA Pribadi", type: "bank", openingBalance: 0, createdAt: new Date().toISOString() },
      { id: "acc_bri", name: "BRI", type: "bank", openingBalance: 0, createdAt: new Date().toISOString() },
      { id: "acc_invest", name: "Invest", type: "investment", openingBalance: 0, createdAt: new Date().toISOString(), periodStartAt: new Date().toISOString(), periodOpeningBalance: 0, periodNumber: 1 }
    ],
    transactions: [],
    receivables: [],
    chatLog: [],
    bookkeeping: { lastCheckedAt: new Date().toISOString(), snapshots: [] },
    categories: {
      income: ["Gaji", "Investasi", "Investasi Pribadi", "Bisnis", "Penjualan", "Hadiah", "Lain-lain"],
      expense: ["Makanan", "Transportasi", "Rumah Tangga", "Tagihan", "Kesehatan", "Hiburan", "Belanja", "Kendaraan", "Lain-lain"]
    }
  };

  let db;
  let data;
  let activeCategoryType = "income";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const makeId = () => (crypto && crypto.randomUUID ? crypto.randomUUID() : "id_" + Date.now() + "_" + Math.random().toString(16).slice(2));
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  };
  const currentMonth = () => today().slice(0, 7);
  const money = value => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(value || 0));
  const numberValue = value => Math.round(Number(value || 0));
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const formatDate = value => {
    if (!value) return "—";
    const [y, m, d] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(y, m - 1, d));
  };
  const accountName = id => data.accounts.find(account => account.id === id)?.name || "Rekening dihapus";
  const accountBalance = id => {
    const account = data.accounts.find(item => item.id === id);
    if (!account) return 0;
    return data.transactions.reduce((balance, tx) => {
      if (tx.type === "income" && tx.accountId === id) return balance + tx.amount;
      if (tx.type === "expense" && tx.accountId === id) return balance - tx.amount;
      if (tx.type === "transfer") {
        if (tx.fromAccountId === id) return balance - tx.amount;
        if (tx.toAccountId === id) return balance + tx.amount;
      }
      if (tx.type === "loan" && tx.accountId === id) return balance - tx.amount;
      if (tx.type === "loan_payment" && tx.accountId === id) return balance + tx.amount;
      return balance;
    }, Number(account.openingBalance || 0));
  };
  const receivablePaid = item => (item.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const receivableRemaining = item => Math.max(0, Number(item.principal || 0) - receivablePaid(item));
  const receivableStatus = item => {
    const paid = receivablePaid(item);
    if (paid >= item.principal) return "paid";
    return paid > 0 ? "partial" : "open";
  };
  const statusLabel = status => ({ open: "Belum dibayar", partial: "Dibayar sebagian", paid: "Lunas" }[status] || status);
  const typeLabel = type => ({ income: "Pemasukan", expense: "Pengeluaran", transfer: "Transfer", loan: "Piutang diberikan", loan_payment: "Pembayaran piutang" }[type] || type);
  const monthName = month => {
    const [y, m] = month.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1));
  };

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE, { keyPath: "id" });
      };
      request.onsuccess = () => { db = request.result; resolve(db); };
      request.onerror = () => reject(request.error);
    });
  }
  function readState() {
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get("main");
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  }
  function persist() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ ...data, id: "main" });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Penyimpanan dibatalkan."));
    });
  }

  function toast(message, isError = false) {
    const el = document.createElement("div");
    el.className = "toast" + (isError ? " error" : "");
    el.textContent = message;
    $("#toastRegion").append(el);
    setTimeout(() => el.remove(), 3200);
  }
  function showModal(title, eyebrow, html) {
    $("#modalTitle").textContent = title;
    $("#modalEyebrow").textContent = eyebrow || "FORMULIR";
    $("#modalBody").innerHTML = html;
    $("#modalBackdrop").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }
  function closeModal() {
    $("#modalBackdrop").classList.add("hidden");
    $("#modalBody").innerHTML = "";
    document.body.style.overflow = "";
  }
  const accountOptions = selected => data.accounts.map(account =>
    '<option value="' + escapeHtml(account.id) + '"' + (account.id === selected ? " selected" : "") + ">" + escapeHtml(account.name) + "</option>"
  ).join("");
  const categoryOptions = (type, selected) => (data.categories[type] || []).map(category =>
    '<option value="' + escapeHtml(category) + '"' + (category === selected ? " selected" : "") + ">" + escapeHtml(category) + "</option>"
  ).join("");

  function normalizeText(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();
  }

  function parseCommandAmount(token) {
    const raw = String(token || "").replace(/\s/g, "");
    if (!raw) return null;
    const negative = raw.startsWith("-");
    const unsigned = raw.replace(/^[+-]/, "");
    let amount;
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(unsigned)) {
      amount = Number(unsigned.replace(/[.,]/g, ""));
    } else if (/^\d+(?:[.,]\d+)?$/.test(unsigned)) {
      const numeric = Number(unsigned.replace(",", "."));
      amount = numeric < 100000 ? Math.round(numeric * 1000) : Math.round(numeric);
    } else return null;
    if (!Number.isSafeInteger(amount)) return null;
    return negative ? -amount : amount;
  }

  function accountAliases(account) {
    const name = normalizeText(account.name);
    const aliases = [name];
    const first = name.split(" ")[0];
    if (first && first.length >= 3 && first !== name) aliases.push(first);
    if (account.type === "investment" || /invest/.test(name)) aliases.push("invest");
    return [...new Set(aliases)].sort((a, b) => b.length - a.length);
  }

  function findAccountMentions(text) {
    const normalized = normalizeText(text);
    const found = [];
    data.accounts.forEach(account => {
      accountAliases(account).forEach(alias => {
        const escaped = alias.replace(/[^a-z0-9 ]/g, "");
        const regex = new RegExp("(^|[^a-z0-9])(" + escaped + ")(?=$|[^a-z0-9])", "g");
        let match;
        while ((match = regex.exec(normalized)) !== null) {
          found.push({ account, alias, index: match.index + match[1].length, length: match[2].length });
        }
      });
    });
    found.sort((a, b) => a.index - b.index || b.length - a.length);
    const unique = [];
    found.forEach(item => {
      if (!unique.some(existing => existing.account.id === item.account.id)) unique.push(item);
    });
    return unique;
  }

  function categoryFromText(type, text, account) {
    let cleaned = normalizeText(text);
    cleaned = cleaned.replace(/\b(pemasukan|pemasuka|pemasukkan|pengeluaran|keluar|expense|income|masuk|kategori|rek|rekening|ke|dari|via|untuk)\b/g, " ");
    findAccountMentions(cleaned).forEach(mention => {
      accountAliases(mention.account).forEach(alias => { cleaned = cleaned.replace(alias, " "); });
    });
    cleaned = cleaned.replace(/\s+/g, " ").trim();
    const normalized = normalizeText(text);
    const categories = data.categories[type] || [];
    const exactMatch = categories.find(category => normalizeText(category) === cleaned);
    const match = exactMatch || [...categories].sort((a, b) => b.length - a.length).find(category => {
      const name = normalizeText(category);
      const words = name.split(" ").filter(word => word.length > 2);
      return cleaned.includes(name) || words.some(word => cleaned.split(" ").some(token => token.length > 2 && (word.startsWith(token) || token.startsWith(word))));
    });
    if (match) return match;
    if (type === "income" && account && (account.type === "investment" || /invest/.test(normalizeText(account.name)))) {
      return categories.find(category => normalizeText(category) === "investasi") || categories.find(category => /investasi pribadi/i.test(category)) || categories.find(category => /invest/i.test(category)) || "Investasi";
    }
    return categories.find(category => normalizeText(category) === "lain-lain") || categories[0] || "Lain-lain";
  }

  function accountMovementAt(accountId, tx, cutoffISO) {
    const stamp = tx.createdAt || (tx.date ? tx.date + "T00:00:00.000Z" : "");
    if (!stamp || stamp > cutoffISO) return 0;
    if (tx.type === "income" && tx.accountId === accountId) return Number(tx.amount || 0);
    if (tx.type === "expense" && tx.accountId === accountId) return -Number(tx.amount || 0);
    if (tx.type === "transfer" && tx.fromAccountId === accountId) return -Number(tx.amount || 0);
    if (tx.type === "transfer" && tx.toAccountId === accountId) return Number(tx.amount || 0);
    if (tx.type === "loan" && tx.accountId === accountId) return -Number(tx.amount || 0);
    if (tx.type === "loan_payment" && tx.accountId === accountId) return Number(tx.amount || 0);
    return 0;
  }

  function accountBalanceAt(accountId, cutoffISO) {
    const account = data.accounts.find(item => item.id === accountId);
    if (!account) return 0;
    return Number(account.openingBalance || 0) + data.transactions.reduce((sum, tx) => sum + accountMovementAt(accountId, tx, cutoffISO), 0);
  }

  function jakartaDateKey(date) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day;
  }

  function jakartaSlotDate(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day, 16, 0, 0));
  }

  function createBookkeepingSnapshot(slotDate) {
    const cutoffISO = slotDate.toISOString();
    const dateKey = jakartaDateKey(slotDate);
    const accountBalances = data.accounts.map(account => ({
      accountId: account.id, name: account.name, type: account.type,
      balance: accountBalanceAt(account.id, cutoffISO)
    }));
    const totalBalance = accountBalances.reduce((sum, account) => sum + account.balance, 0);
    const investmentReports = [];
    data.accounts.filter(account => account.type === "investment" || /invest/.test(normalizeText(account.name))).forEach(account => {
      const openingBalance = Number(account.periodOpeningBalance ?? account.openingBalance ?? 0);
      const periodStartAt = account.periodStartAt || account.createdAt || cutoffISO;
      const periodTransactions = data.transactions.filter(tx => {
        const stamp = tx.createdAt || (tx.date ? tx.date + "T00:00:00.000Z" : "");
        return stamp > periodStartAt && stamp <= cutoffISO &&
          (tx.accountId === account.id || tx.fromAccountId === account.id || tx.toAccountId === account.id);
      }).map(tx => ({
        id: tx.id, date: tx.date, type: tx.type, description: tx.description,
        category: tx.category, amount: tx.amount, accountId: tx.accountId,
        fromAccountId: tx.fromAccountId, toAccountId: tx.toAccountId
      }));
      const movement = periodTransactions.reduce((sum, tx) => sum + accountMovementAt(account.id, tx, cutoffISO), 0);
      const income = periodTransactions.filter(tx => tx.type === "income" && tx.accountId === account.id).reduce((sum, tx) => sum + tx.amount, 0);
      const expense = periodTransactions.filter(tx => tx.type === "expense" && tx.accountId === account.id).reduce((sum, tx) => sum + tx.amount, 0);
      const transferIn = periodTransactions.filter(tx => tx.type === "transfer" && tx.toAccountId === account.id).reduce((sum, tx) => sum + tx.amount, 0);
      const transferOut = periodTransactions.filter(tx => tx.type === "transfer" && tx.fromAccountId === account.id).reduce((sum, tx) => sum + tx.amount, 0);
      investmentReports.push({
        accountId: account.id, accountName: account.name, periodNumber: account.periodNumber || 1,
        periodStartAt, periodEndAt: cutoffISO, openingBalance, closingBalance: accountBalanceAt(account.id, cutoffISO),
        income, expense, transferIn, transferOut, netMovement: movement, transactions: periodTransactions
      });
      account.periodStartAt = cutoffISO;
      account.periodOpeningBalance = accountBalanceAt(account.id, cutoffISO);
      account.periodNumber = (account.periodNumber || 1) + 1;
    });
    const income = data.transactions.filter(tx => tx.date === dateKey && tx.type === "income").reduce((sum, tx) => sum + tx.amount, 0);
    const expense = data.transactions.filter(tx => tx.date === dateKey && tx.type === "expense").reduce((sum, tx) => sum + tx.amount, 0);
    const unpaid = data.receivables.reduce((sum, item) => {
      const paidByCutoff = (item.payments || []).reduce((total, payment) => {
        const stamp = payment.createdAt || (payment.date ? payment.date + "T00:00:00.000Z" : "");
        return total + (stamp && stamp <= cutoffISO ? Number(payment.amount || 0) : 0);
      }, 0);
      return sum + Math.max(0, Number(item.principal || 0) - paidByCutoff);
    }, 0);
    data.bookkeeping.snapshots.push({
      id: makeId(), date: dateKey, scheduledFor: cutoffISO, createdAt: new Date().toISOString(),
      totalBalance, accountBalances, incomeOnDate: income, expenseOnDate: expense,
      totalOutstandingReceivables: unpaid, investmentReports
    });
  }

  async function processBookkeepingSchedule() {
    if (!data) return;
    data.bookkeeping ||= { lastCheckedAt: new Date().toISOString(), snapshots: [] };
    data.bookkeeping.snapshots ||= [];
    const now = new Date();
    const lastChecked = new Date(data.bookkeeping.lastCheckedAt || now.toISOString());
    if (!Number.isNaN(lastChecked.getTime())) {
      const startKey = jakartaDateKey(lastChecked);
      const endKey = jakartaDateKey(now);
      const [sy, sm, sd] = startKey.split("-").map(Number);
      const [ey, em, ed] = endKey.split("-").map(Number);
      const startDay = Date.UTC(sy, sm - 1, sd);
      const endDay = Date.UTC(ey, em - 1, ed);
      for (let cursor = startDay; cursor <= endDay; cursor += 86400000) {
        const d = new Date(cursor);
        const weekday = d.getUTCDay();
        if (weekday !== 1 && weekday !== 4) continue;
        const key = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
        const slot = jakartaSlotDate(key);
        if (slot > lastChecked && slot <= now) {
          const already = data.bookkeeping.snapshots.some(snapshot => snapshot.scheduledFor === slot.toISOString());
          if (!already) createBookkeepingSnapshot(slot);
        }
      }
    }
    data.bookkeeping.lastCheckedAt = now.toISOString();
    await persist();
    if ($("#archiveList")) renderArchives();
  }

  function nextBookkeepingSlot() {
    const now = new Date();
    const startKey = jakartaDateKey(now);
    const [y, m, d] = startKey.split("-").map(Number);
    for (let index = 0; index < 8; index++) {
      const date = new Date(Date.UTC(y, m - 1, d + index));
      const day = date.getUTCDay();
      if (day !== 1 && day !== 4) continue;
      const key = date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0") + "-" + String(date.getUTCDate()).padStart(2, "0");
      const slot = jakartaSlotDate(key);
      if (slot > now) return slot;
    }
    return null;
  }

  function renderChat() {
    const log = data.chatLog || [];
    $("#chatMessages").innerHTML = log.map(item =>
      '<div class="chat-row ' + (item.role === "user" ? "user" : "assistant") + '"><div class="chat-bubble">' +
      escapeHtml(item.text).replace(/\n/g, "<br>") + '<small>' +
      new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(item.at)) +
      '</small></div></div>'
    ).join("");
    $("#chatMessages").scrollTop = $("#chatMessages").scrollHeight;
  }

  function saveChatMessage(role, text) {
    data.chatLog ||= [];
    data.chatLog.push({ role, text: String(text), at: new Date().toISOString() });
    if (data.chatLog.length > 120) data.chatLog = data.chatLog.slice(-120);
  }

  function buildHelpText() {
    return [
      "Perintah yang bisa digunakan:",
      "BCA +220  → pemasukan Rp220.000 ke BCA",
      "BRI -240  → pengeluaran Rp240.000 dari BRI",
      "pemasukan Investasi BCA +220",
      "pengeluaran Makan BRI -50",
      "piutang Andi BRI 500  → pinjaman Rp500.000",
      "bayar piutang Andi BCA 100",
      "transfer BCA ke BRI 300",
      "saldo BCA  |  saldo awal BCA 2500  |  laporan  |  arsip",
      "rekening tambah Jago bank 0",
      "kategori pemasukan tambah Bonus",
      "koreksi transaksi terakhir nominal 250",
      "koreksi transaksi [ID] kategori Makanan",
      "koreksi transaksi [ID] tanggal 2026-12-08",
      "koreksi piutang Andi nominal 550",
      "koreksi piutang Andi jatuh tempo 2026-12-20",
      "koreksi pembayaran piutang Andi nominal 80",
      "hapus pembayaran piutang Andi terakhir",
      "rekening ubah BCA Pribadi menjadi BCA Utama",
      "kategori ubah pemasukan Bonus menjadi Bonus Investasi",
      "hapus transaksi terakhir  |  hapus piutang Andi",
      "Nominal 220 berarti Rp220.000. Format 220.000 juga berarti Rp220.000."
    ].join("\n");
  }

  async function runChatCommand(rawInput) {
    const raw = String(rawInput || "").trim();
    if (!raw) return "Tulis perintah terlebih dahulu.";
    const normalized = normalizeText(raw);
    const amountMatch = raw.match(/([+-]?\s*\d[\d.,]*)\s*$/);
    const amountToken = amountMatch ? amountMatch[1].replace(/\s/g, "") : "";
    const signedAmount = amountMatch ? parseCommandAmount(amountToken) : null;
    const textWithoutAmount = amountMatch ? raw.slice(0, amountMatch.index).trim() : raw;
    const lowerWithoutAmount = normalizeText(textWithoutAmount);

    if (/^(bantuan|help|command|perintah|halo|hai)$/.test(normalized)) return buildHelpText();

    if (/^(saldo awal|koreksi saldo awal)\s+/.test(normalized)) {
      if (signedAmount === null || signedAmount < 0) return "Format saldo awal: saldo awal BCA 2500 (berarti Rp2.500.000).";
      const mentions = findAccountMentions(textWithoutAmount);
      if (!mentions.length) return "Rekening tidak ditemukan. Contoh: saldo awal BCA 2500";
      const account = mentions[0].account;
      account.openingBalance = Math.abs(signedAmount);
      if (account.type === "investment") account.periodOpeningBalance = accountBalance(account.id);
      await persist(); renderAll();
      return "Saldo awal rekening " + account.name + " diatur menjadi " + money(account.openingBalance) + ". Ini bukan pemasukan dan tidak menambah laporan pendapatan.";
    }

    if (/^(saldo|cek saldo|daftar rekening)(\s|$)|^rekening\s*$/.test(normalized)) {
      const mentions = findAccountMentions(textWithoutAmount);
      if (mentions.length) {
        const account = mentions[0].account;
        return account.name + ": " + money(accountBalance(account.id)) +
          (account.type === "investment" ? "\nPeriode pembukuan: " + (account.periodNumber || 1) : "");
      }
      return "Saldo seluruh rekening:\n" + data.accounts.map(account => account.name + ": " + money(accountBalance(account.id))).join("\n") +
        "\nTOTAL: " + money(data.accounts.reduce((sum, account) => sum + accountBalance(account.id), 0));
    }

    if (/^(laporan|ringkasan|rekap)(\s|$)/.test(normalized)) {
      const month = currentMonth();
      const rows = data.transactions.filter(tx => tx.date && tx.date.startsWith(month));
      const inc = rows.filter(tx => tx.type === "income").reduce((sum, tx) => sum + tx.amount, 0);
      const exp = rows.filter(tx => tx.type === "expense").reduce((sum, tx) => sum + tx.amount, 0);
      return "Laporan " + monthName(month) + "\nPemasukan: " + money(inc) + "\nPengeluaran: " + money(exp) +
        "\nSelisih: " + money(inc - exp) +
        "\nSaldo seluruh rekening: " + money(data.accounts.reduce((sum, account) => sum + accountBalance(account.id), 0)) +
        "\nSisa piutang: " + money(data.receivables.reduce((sum, item) => sum + receivableRemaining(item), 0));
    }

    if (/^(arsip|laporan lama|riwayat pembukuan)$/.test(normalized)) {
      const snapshots = [...(data.bookkeeping?.snapshots || [])].sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor)).slice(0, 8);
      return snapshots.length ? "Arsip pembukuan:\n" + snapshots.map(item => formatDate(item.date) + " · saldo " + money(item.totalBalance)).join("\n") :
        "Belum ada arsip pembukuan. Jadwal berikutnya: Senin atau Kamis pukul 23.00 WIB.";
    }

    const accountAdd = raw.match(/^rekening\s+(?:tambah|buat|baru)\s+(.+)$/i);
    if (accountAdd) {
      let tail = accountAdd[1].trim();
      let opening = 0;
      const addAmount = tail.match(/([+-]?\d[\d.,]*)\s*$/);
      if (addAmount) {
        opening = parseCommandAmount(addAmount[1]);
        tail = tail.slice(0, addAmount.index).trim();
      }
      const typeMatch = tail.match(/\s+(bank|tunai|cash|ewallet|e-wallet|dompet|tabungan|savings|invest|investment|investasi)$/i);
      let type = "other";
      if (typeMatch) {
        const typeWord = normalizeText(typeMatch[1]);
        type = ["invest", "investment", "investasi"].includes(typeWord) ? "investment" :
          typeWord === "bank" ? "bank" :
          ["tunai", "cash", "dompet"].includes(typeWord) ? "cash" :
          ["ewallet", "e-wallet"].includes(typeWord) ? "ewallet" :
          ["tabungan", "savings"].includes(typeWord) ? "savings" : "other";
        tail = tail.slice(0, typeMatch.index).trim();
      }
      const name = tail.trim();
      if (!name) return "Nama rekening belum disebut. Contoh: rekening tambah Jago bank 0";
      if (data.accounts.some(account => normalizeText(account.name) === normalizeText(name))) return "Rekening " + name + " sudah ada.";
      const account = { id: makeId(), name, type, openingBalance: Math.max(0, Number(opening || 0)), createdAt: new Date().toISOString() };
      if (type === "investment") {
        account.periodStartAt = new Date().toISOString();
        account.periodOpeningBalance = account.openingBalance;
        account.periodNumber = 1;
      }
      data.accounts.push(account);
      await persist(); renderAll();
      return "Rekening " + name + " berhasil dibuat dengan saldo awal " + money(account.openingBalance) + ".";
    }

    const categoryAdd = normalized.match(/^kategori\s+(pemasukan|income|pengeluaran|expense)\s+(?:tambah|buat|baru)\s+(.+)$/);
    if (categoryAdd) {
      const type = ["pemasukan", "income"].includes(categoryAdd[1]) ? "income" : "expense";
      const name = textWithoutAmount.replace(/^kategori\s+(pemasukan|income|pengeluaran|expense)\s+(tambah|buat|baru)\s+/i, "").trim();
      if (!name) return "Nama kategori belum disebut.";
      if ((data.categories[type] || []).some(item => normalizeText(item) === normalizeText(name))) return "Kategori " + name + " sudah ada.";
      data.categories[type].push(name);
      await persist(); renderCategories();
      return "Kategori " + name + " berhasil ditambahkan ke " + (type === "income" ? "pemasukan" : "pengeluaran") + ".";
    }

    const dateCorrection = raw.match(/^(?:koreksi|ubah|edit)\s+transaksi\s+(.+?)\s+tanggal\s+(\d{4}-\d{2}-\d{2})$/i);
    if (dateCorrection) {
      const idPart = normalizeText(dateCorrection[1]);
      const parsedDate = new Date(dateCorrection[2] + "T00:00:00");
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dateCorrection[2]) return "Format tanggal harus YYYY-MM-DD dan merupakan tanggal yang valid.";
      const candidates = data.transactions.filter(tx => ["income", "expense"].includes(tx.type));
      const target = idPart === "terakhir" || idPart === "last" ? candidates.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))[0] : candidates.find(tx => tx.id === idPart || tx.id.startsWith(idPart));
      if (!target) return "Transaksi tidak ditemukan.";
      target.date = dateCorrection[2];
      target.updatedAt = new Date().toISOString();
      await persist(); renderAll();
      return "Tanggal transaksi " + target.id.slice(0, 8) + " diubah menjadi " + formatDate(target.date) + ".";
    }

    if (/^(koreksi|ubah|edit)\s+transaksi\s+/.test(normalized)) {
      const tail = lowerWithoutAmount.replace(/^(koreksi|ubah|edit)\s+transaksi\s+/, "");
      const parts = tail.match(/^(.+?)\s+(nominal|kategori|keterangan|rekening)\s*(.*)$/);
      if (!parts) return "Format koreksi: koreksi transaksi terakhir nominal 250, kategori Makanan, keterangan Belanja, atau rekening BCA.";
      const idPart = parts[1].trim();
      const field = parts[2];
      const value = parts[3].trim();
      const candidates = data.transactions.filter(tx => ["income", "expense"].includes(tx.type)).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      const target = idPart === "terakhir" || idPart === "last" ? candidates[0] : candidates.find(tx => tx.id === idPart || tx.id.startsWith(idPart));
      if (!target) return "Transaksi tidak ditemukan. Gunakan ID pendek yang tampil di riwayat transaksi.";
      let result;
      if (field === "nominal") {
        if (signedAmount === null || signedAmount <= 0) return "Nominal koreksi tidak valid. Contoh: koreksi transaksi terakhir nominal 250";
        const oldAmount = target.amount;
        target.amount = Math.abs(signedAmount);
        result = "Nominal diubah dari " + money(oldAmount) + " menjadi " + money(target.amount) + ".";
      } else if (field === "kategori") {
        if (!value) return "Nama kategori baru belum disebut.";
        const existing = (data.categories[target.type] || []).find(category => normalizeText(category) === normalizeText(value));
        if (!existing) return "Kategori " + value + " belum tersedia. Tambahkan melalui: kategori " + (target.type === "income" ? "pemasukan" : "pengeluaran") + " tambah " + value;
        target.category = existing;
        target.description = (target.type === "income" ? "Pemasukan · " : "Pengeluaran · ") + existing;
        result = "Kategori transaksi diubah menjadi " + existing + ".";
      } else if (field === "keterangan") {
        if (!value) return "Keterangan baru belum disebut.";
        target.description = parts[3].trim();
        result = "Keterangan transaksi diperbarui.";
      } else if (field === "rekening") {
        const mentions = findAccountMentions(value);
        if (!mentions.length) return "Rekening tujuan tidak ditemukan.";
        target.accountId = mentions[0].account.id;
        result = "Transaksi dipindahkan ke rekening " + mentions[0].account.name + ".";
      }
      target.updatedAt = new Date().toISOString();
      await persist(); renderAll();
      return "Transaksi " + target.id.slice(0, 8) + " berhasil dikoreksi. " + result;
    }

    if (/^(hapus|batalkan|delete)\s+transaksi\s+/.test(normalized)) {
      const idPart = normalized.replace(/^(hapus|batalkan|delete)\s+transaksi\s+/, "").trim();
      const candidates = data.transactions.filter(tx => ["income", "expense"].includes(tx.type)).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      const target = idPart === "terakhir" || idPart === "last" ? candidates[0] : candidates.find(tx => tx.id === idPart || tx.id.startsWith(idPart));
      if (!target) return "Transaksi tidak ditemukan atau tidak dapat dihapus dari perintah ini.";
      data.transactions = data.transactions.filter(tx => tx.id !== target.id);
      await persist(); renderAll();
      return "Transaksi " + target.id.slice(0, 8) + " (" + target.description + ") dihapus melalui chatbot.";
    }

    if (/^koreksi\s+pembayaran\s+piutang\s+/.test(normalized)) {
      if (signedAmount === null || signedAmount <= 0) return "Format koreksi pembayaran: koreksi pembayaran piutang Andi nominal 80";
      const borrower = lowerWithoutAmount.replace(/^koreksi\s+pembayaran\s+piutang\s+/, "").replace(/\s+nominal\s*$/, "").trim();
      const item = data.receivables.find(row => normalizeText(row.borrower) === borrower);
      if (!item || !item.payments?.length) return "Riwayat pembayaran piutang tidak ditemukan.";
      const payment = [...item.payments].sort((a, b) => (b.createdAt || b.date || "").localeCompare(a.createdAt || a.date || ""))[0];
      const oldAmount = payment.amount;
      const totalPaidWithout = receivablePaid(item) - oldAmount;
      if (totalPaidWithout + Math.abs(signedAmount) > item.principal) return "Nominal baru membuat total pembayaran melebihi pokok piutang.";
      payment.amount = Math.abs(signedAmount);
      const paymentTx = data.transactions.find(tx => tx.id === payment.transactionId);
      if (paymentTx) paymentTx.amount = payment.amount;
      await persist(); renderAll();
      return "Pembayaran terakhir dari " + item.borrower + " dikoreksi dari " + money(oldAmount) + " menjadi " + money(payment.amount) + ". Sisa piutang: " + money(receivableRemaining(item)) + ".";
    }

    if (/^hapus\s+pembayaran\s+piutang\s+/.test(normalized)) {
      const borrower = normalized.replace(/^hapus\s+pembayaran\s+piutang\s+/, "").replace(/\s+terakhir$/, "").trim();
      const item = data.receivables.find(row => normalizeText(row.borrower) === borrower);
      if (!item || !item.payments?.length) return "Riwayat pembayaran tidak ditemukan.";
      const payment = [...item.payments].sort((a, b) => (b.createdAt || b.date || "").localeCompare(a.createdAt || a.date || ""))[0];
      item.payments = item.payments.filter(row => row.id !== payment.id);
      data.transactions = data.transactions.filter(tx => tx.id !== payment.transactionId);
      await persist(); renderAll();
      return "Pembayaran terakhir dari " + item.borrower + " dihapus. Sisa piutang sekarang " + money(receivableRemaining(item)) + ".";
    }

    const receivableFieldEdit = raw.match(/^(?:koreksi|ubah)\s+piutang\s+(.+?)\s+(nama|jatuh tempo|catatan|rekening)\s+(.+)$/i);
    if (receivableFieldEdit) {
      const borrower = normalizeText(receivableFieldEdit[1]);
      const field = normalizeText(receivableFieldEdit[2]);
      const value = receivableFieldEdit[3].trim();
      const item = data.receivables.find(row => normalizeText(row.borrower) === borrower);
      if (!item) return "Piutang atas nama " + borrower + " tidak ditemukan.";
      if (field === "nama") {
        const oldName = item.borrower;
        item.borrower = value;
        data.transactions.filter(tx => tx.receivableId === item.id).forEach(tx => {
          tx.description = tx.type === "loan" ? "Pinjaman kepada " + value : "Pembayaran dari " + value;
        });
        await persist(); renderAll();
        return "Nama peminjam " + oldName + " diubah menjadi " + value + ".";
      }
      if (field === "jatuh tempo") {
        const parsed = new Date(value + "T00:00:00");
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return "Jatuh tempo harus menggunakan format YYYY-MM-DD.";
        item.dueDate = value;
      } else if (field === "catatan") {
        item.note = value;
      } else if (field === "rekening") {
        const mentions = findAccountMentions(value);
        if (!mentions.length) return "Rekening tujuan tidak ditemukan.";
        item.accountId = mentions[0].account.id;
        const loanTx = data.transactions.find(tx => tx.type === "loan" && tx.receivableId === item.id);
        if (loanTx) loanTx.accountId = item.accountId;
      }
      await persist(); renderAll();
      return "Data piutang " + item.borrower + " berhasil diperbarui.";
    }

    if (/^koreksi\s+piutang\s+/.test(normalized)) {
      if (signedAmount === null || signedAmount <= 0) return "Format koreksi piutang: koreksi piutang Andi nominal 550";
      const borrower = lowerWithoutAmount.replace(/^koreksi\s+piutang\s+/, "").replace(/\s+nominal\s*$/, "").trim();
      const item = data.receivables.find(row => normalizeText(row.borrower) === borrower) ||
        data.receivables.find(row => normalizeText(row.borrower).includes(borrower) && borrower);
      if (!item) return "Data piutang atas nama " + borrower + " tidak ditemukan.";
      const paid = receivablePaid(item);
      const nextPrincipal = Math.abs(signedAmount);
      if (nextPrincipal < paid) return "Nominal baru tidak boleh lebih kecil dari pembayaran yang sudah diterima (" + money(paid) + ").";
      const oldPrincipal = item.principal;
      item.principal = nextPrincipal;
      const loanTx = data.transactions.find(tx => tx.type === "loan" && tx.receivableId === item.id);
      if (loanTx) loanTx.amount = nextPrincipal;
      await persist(); renderAll();
      return "Nilai pokok piutang " + item.borrower + " diubah dari " + money(oldPrincipal) + " menjadi " + money(nextPrincipal) + ".";
    }

    if (/^hapus\s+piutang\s+/.test(normalized)) {
      const borrower = normalized.replace(/^hapus\s+piutang\s+/, "").trim();
      const item = data.receivables.find(row => normalizeText(row.borrower) === borrower);
      if (!item) return "Piutang tidak ditemukan.";
      if (receivablePaid(item) > 0) return "Piutang ini sudah memiliki pembayaran. Catatan tidak dihapus agar riwayat pembayaran tetap utuh; gunakan koreksi bila nominalnya salah.";
      data.receivables = data.receivables.filter(row => row.id !== item.id);
      data.transactions = data.transactions.filter(tx => tx.receivableId !== item.id);
      await persist(); renderAll();
      return "Catatan piutang " + item.borrower + " dibatalkan dan transaksi pinjamannya dihapus.";
    }

    if (/^kategori\s+ubah\s+(pemasukan|income|pengeluaran|expense)\s+/.test(normalized)) {
      const typeMatch = normalized.match(/^kategori\s+ubah\s+(pemasukan|income|pengeluaran|expense)\s+/);
      const type = ["pemasukan", "income"].includes(typeMatch[1]) ? "income" : "expense";
      const body = textWithoutAmount.replace(/^kategori\s+ubah\s+(pemasukan|income|pengeluaran|expense)\s+/i, "");
      const rename = body.match(/^(.+?)\s+(?:menjadi|jadi|ke)\s+(.+)$/i);
      if (!rename) return "Format ubah kategori: kategori ubah pemasukan Bonus menjadi Bonus Investasi";
      const oldName = rename[1].trim();
      const newName = rename[2].trim();
      const index = data.categories[type].findIndex(category => normalizeText(category) === normalizeText(oldName));
      if (index < 0) return "Kategori lama tidak ditemukan.";
      if (data.categories[type].some(category => normalizeText(category) === normalizeText(newName))) return "Kategori baru sudah ada.";
      data.categories[type][index] = newName;
      data.transactions.filter(tx => tx.type === type && normalizeText(tx.category) === normalizeText(oldName)).forEach(tx => {
        tx.category = newName;
        tx.description = (type === "income" ? "Pemasukan · " : "Pengeluaran · ") + newName;
      });
      await persist(); renderAll();
      return "Kategori " + oldName + " diganti menjadi " + newName + ". Riwayat terkait ikut diperbarui.";
    }

    if (/^rekening\s+ubah\s+/.test(normalized)) {
      const body = textWithoutAmount.replace(/^rekening\s+ubah\s+/i, "");
      const rename = body.match(/^(.+?)\s+(?:menjadi|jadi|nama)\s+(.+)$/i);
      if (!rename) return "Format ubah rekening: rekening ubah BCA Pribadi menjadi BCA Utama";
      const oldName = normalizeText(rename[1]);
      const nextName = rename[2].trim();
      const account = data.accounts.find(row => normalizeText(row.name) === oldName || accountAliases(row).includes(oldName));
      if (!account) return "Rekening lama tidak ditemukan.";
      if (data.accounts.some(row => row.id !== account.id && normalizeText(row.name) === normalizeText(nextName))) return "Nama rekening baru sudah dipakai.";
      const previous = account.name;
      account.name = nextName;
      await persist(); renderAll();
      return "Nama rekening " + previous + " diganti menjadi " + nextName + ". Riwayat transaksi tetap terhubung.";
    }

    if (/^transfer\s+/.test(normalized)) {
      if (signedAmount === null || signedAmount === 0) return "Format transfer: transfer BCA ke BRI 300";
      const mentions = findAccountMentions(textWithoutAmount);
      if (mentions.length < 2 || mentions[0].account.id === mentions[1].account.id) return "Sebutkan dua rekening berbeda. Contoh: transfer BCA ke BRI 300";
      const from = mentions[0].account;
      const to = mentions[1].account;
      const amount = Math.abs(signedAmount);
      data.transactions.push({ id: makeId(), type: "transfer", description: "Transfer " + from.name + " ke " + to.name, amount, date: today(), category: "Transfer", fromAccountId: from.id, toAccountId: to.id, note: "Dicatat melalui chatbot", createdAt: new Date().toISOString() });
      await persist(); renderAll();
      return "Transfer " + money(amount) + " dari " + from.name + " ke " + to.name + " berhasil dicatat. Total saldo seluruh rekening tidak berubah.";
    }

    if (/^(piutang|pinjamkan|pinjaman)\s+/.test(normalized)) {
      if (signedAmount === null || signedAmount <= 0) return "Format piutang: piutang Andi BRI 500";
      const mentions = findAccountMentions(textWithoutAmount);
      if (!mentions.length) return "Rekening sumber belum ditemukan. Contoh: piutang Andi BRI 500";
      const account = mentions[0].account;
      let borrower = normalizeText(textWithoutAmount).replace(/^(piutang|pinjamkan|pinjaman)\s+/, "");
      accountAliases(account).forEach(alias => { borrower = borrower.replace(new RegExp("(^|[^a-z0-9])" + alias.replace(/[^a-z0-9 ]/g, "") + "(?=$|[^a-z0-9])", "g"), " "); });
      borrower = borrower.replace(/\b(dari|via|rek|rekening|kepada|untuk)\b/g, " ").replace(/\s+/g, " ").trim();
      if (!borrower) return "Nama peminjam belum disebut. Contoh: piutang Andi BRI 500";
      const amount = Math.abs(signedAmount);
      const displayName = borrower.replace(/\b\w/g, letter => letter.toUpperCase());
      const item = { id: makeId(), borrower: displayName, principal: amount, date: today(), dueDate: "", accountId: account.id, note: "Dicatat melalui chatbot", payments: [], createdAt: new Date().toISOString() };
      data.receivables.push(item);
      data.transactions.push({ id: makeId(), type: "loan", description: "Pinjaman kepada " + item.borrower, amount, date: today(), category: "Piutang", accountId: account.id, receivableId: item.id, note: item.note, createdAt: new Date().toISOString() });
      await persist(); renderAll();
      return "Piutang " + money(amount) + " kepada " + item.borrower + " dicatat dari rekening " + account.name + ".";
    }

    if (/^(bayar piutang|pembayaran piutang|terima piutang)\s+/.test(normalized)) {
      if (signedAmount === null || signedAmount <= 0) return "Format pembayaran: bayar piutang Andi BCA 100";
      const mentions = findAccountMentions(textWithoutAmount);
      if (!mentions.length) return "Rekening penerima belum disebut. Contoh: bayar piutang Andi BCA 100";
      const account = mentions[0].account;
      let borrower = normalizeText(textWithoutAmount).replace(/^(bayar piutang|pembayaran piutang|terima piutang)\s+/, "");
      accountAliases(account).forEach(alias => { borrower = borrower.replace(new RegExp("(^|[^a-z0-9])" + alias.replace(/[^a-z0-9 ]/g, "") + "(?=$|[^a-z0-9])", "g"), " "); });
      borrower = borrower.replace(/\b(dari|via|ke|rek|rekening)\b/g, " ").replace(/\s+/g, " ").trim();
      const item = data.receivables.find(row => normalizeText(row.borrower) === borrower && receivableRemaining(row) > 0) ||
        data.receivables.find(row => normalizeText(row.borrower).includes(borrower) && borrower && receivableRemaining(row) > 0);
      if (!item) return "Piutang atas nama " + borrower + " tidak ditemukan atau sudah lunas.";
      const amount = Math.abs(signedAmount);
      if (amount > receivableRemaining(item)) return "Nominal " + money(amount) + " melebihi sisa piutang " + money(receivableRemaining(item)) + ".";
      const txId = makeId();
      const payment = { id: makeId(), amount, date: today(), accountId: account.id, note: "Pembayaran diterima melalui chatbot", transactionId: txId, createdAt: new Date().toISOString() };
      item.payments.push(payment);
      data.transactions.push({ id: txId, type: "loan_payment", description: "Pembayaran dari " + item.borrower, amount, date: today(), category: "Pembayaran piutang", accountId: account.id, receivableId: item.id, paymentId: payment.id, note: payment.note, createdAt: new Date().toISOString() });
      await persist(); renderAll();
      return "Pembayaran " + money(amount) + " dari " + item.borrower + " diterima ke " + account.name + ". Sisa piutang: " + money(receivableRemaining(item)) + ".";
    }

    if (signedAmount === null || signedAmount === 0) return "Perintah belum dikenali. Ketik 'bantuan' untuk melihat contoh command.";
    const mentions = findAccountMentions(textWithoutAmount);
    if (!mentions.length) return "Nama rekening belum ditemukan. Sebutkan rekening yang terdaftar, misalnya BCA +220 atau BRI -240.";
    const account = mentions[0].account;
    const explicitExpense = /^(pengeluaran|keluar|expense|belanja|bayar)\b/.test(normalized);
    const explicitIncome = /^(pemasukan|pemasuka|pemasukkan|income|masuk)\b/.test(normalized);
    const type = explicitExpense || (!explicitIncome && signedAmount < 0) ? "expense" : "income";
    const category = categoryFromText(type, textWithoutAmount, account);
    const amount = Math.abs(signedAmount);
    const description = (type === "income" ? "Pemasukan" : "Pengeluaran") + " · " + category;
    data.transactions.push({ id: makeId(), type, description, amount, date: today(), category, accountId: account.id, note: "Dicatat melalui chatbot", createdAt: new Date().toISOString() });
    await persist(); renderAll();
    return (type === "income" ? "Pemasukan " : "Pengeluaran ") + money(amount) + " dicatat ke " + account.name + ". Kategori: " + category + ". Saldo sekarang: " + money(accountBalance(account.id)) + ".";
  }

  async function submitChat(input) {
    const command = String(input || "").trim();
    if (!command) return;
    saveChatMessage("user", command);
    renderChat();
    $("#chatInput").value = "";
    try {
      const response = await runChatCommand(command);
      saveChatMessage("assistant", response);
      await persist();
      renderChat();
    } catch (error) {
      console.error(error);
      saveChatMessage("assistant", "Perintah belum dapat diproses. Data tidak diubah. Periksa format command lalu coba lagi.");
      await persist();
      renderChat();
    }
  }

  function renderArchives() {
    const snapshots = [...(data.bookkeeping?.snapshots || [])].sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor));
    $("#archiveList").innerHTML = snapshots.map(snapshot =>
      '<button class="archive-item" data-view-archive="' + escapeHtml(snapshot.id) + '">' +
      '<span class="archive-date">' + formatDate(snapshot.date) + '</span>' +
      '<span class="archive-meta"><strong>Saldo total ' + money(snapshot.totalBalance) + '</strong><small>' + snapshot.investmentReports.length + ' rekening Invest · penutupan Senin/Kamis 23.00 WIB</small></span>' +
      '<span class="archive-arrow">›</span></button>'
    ).join("");
    $("#archiveEmpty").classList.toggle("hidden", snapshots.length > 0);
    const lastChecked = new Date(data.bookkeeping?.lastCheckedAt || new Date().toISOString());
    const next = nextBookkeepingSlot();
    $("#scheduleStatus").textContent = "Pemeriksaan terakhir: " +
      new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(lastChecked) +
      " WIB · Jadwal berikutnya: " + (next ? new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(next) + " WIB" : "—");
  }

  function showArchiveDetail(snapshotId) {
    const item = data.bookkeeping.snapshots.find(snapshot => snapshot.id === snapshotId);
    if (!item) return;
    const balances = item.accountBalances.map(account => '<div class="detail-line"><span>' + escapeHtml(account.name) + '</span><strong>' + money(account.balance) + '</strong></div>').join("");
    const investments = item.investmentReports.map(report =>
      '<div class="detail-block"><strong>' + escapeHtml(report.accountName) + ' · Periode ' + report.periodNumber + '</strong>' +
      '<div class="detail-line"><span>Saldo awal</span><strong>' + money(report.openingBalance) + '</strong></div>' +
      '<div class="detail-line"><span>Pemasukan</span><strong>' + money(report.income) + '</strong></div>' +
      '<div class="detail-line"><span>Pengeluaran</span><strong>' + money(report.expense) + '</strong></div>' +
      '<div class="detail-line"><span>Transfer masuk / keluar</span><strong>' + money(report.transferIn) + ' / ' + money(report.transferOut) + '</strong></div>' +
      '<div class="detail-line"><span>Saldo akhir periode</span><strong>' + money(report.closingBalance) + '</strong></div></div>'
    ).join("") || '<p class="privacy-note">Belum ada rekening Invest yang terdaftar pada tanggal penutupan.</p>';
    showModal("Laporan " + formatDate(item.date), "ARSIP PEMBUKUAN · 23.00 WIB",
      '<div class="detail-block"><div class="detail-line"><span>Total saldo seluruh rekening</span><strong>' + money(item.totalBalance) + '</strong></div>' +
      '<div class="detail-line"><span>Sisa piutang saat arsip</span><strong>' + money(item.totalOutstandingReceivables) + '</strong></div></div>' +
      '<h3 style="font-size:12px">Saldo per rekening</h3><div class="detail-block">' + balances + '</div>' +
      '<h3 style="font-size:12px">Penutupan periode Invest</h3>' + investments +
      '<div class="modal-actions" style="margin-top:16px"><button class="btn btn-secondary" data-close-modal>Tutup</button></div>');
  }

  function transactionForm(type, editId = null) {
    const current = editId ? data.transactions.find(tx => tx.id === editId && tx.type === type) : null;
    const isIncome = type === "income";
    const title = current ? "Edit transaksi" : (isIncome ? "Catat pemasukan" : "Catat pengeluaran");
    const categories = categoryOptions(type, current?.category || (isIncome ? "Gaji" : "Makanan"));
    showModal(title, isIncome ? "UANG MASUK" : "UANG KELUAR", `
      <form id="transactionForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field full"><label for="txDescription">Keterangan *</label><input id="txDescription" name="description" placeholder="${isIncome ? "Contoh: Gaji bulan Desember" : "Contoh: Belanja kebutuhan"}" value="${escapeHtml(current?.description || "")}" required maxlength="90"></div>
          <div class="form-field"><label for="txAmount">Nominal (Rp) *</label><input id="txAmount" name="amount" type="number" min="1" step="1" placeholder="0" value="${current?.amount ?? ""}" required></div>
          <div class="form-field"><label for="txDate">Tanggal *</label><input id="txDate" name="date" type="date" value="${escapeHtml(current?.date || today())}" required></div>
          <div class="form-field"><label for="txCategory">Kategori *</label><select id="txCategory" name="category" required>${categories}</select></div>
          <div class="form-field"><label for="txAccount">Masuk/keluar dari *</label><select id="txAccount" name="accountId" required>${accountOptions(current?.accountId || data.accounts[0]?.id)}</select></div>
          <div class="form-field full"><label for="txNote">Catatan (opsional)</label><textarea id="txNote" name="note" placeholder="Catatan tambahan...">${escapeHtml(current?.note || "")}</textarea></div>
        </div>
        <div class="modal-actions"><button type="button" class="btn btn-secondary" data-close-modal>Batal</button><button class="btn btn-primary" type="submit">${current ? "Simpan perubahan" : "Simpan " + (isIncome ? "pemasukan" : "pengeluaran")}</button></div>
      </form>`);
    $("#transactionForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const amount = numberValue(form.get("amount"));
      if (!Number.isSafeInteger(amount) || amount <= 0) return toast("Masukkan nominal yang valid.", true);
      const record = {
        id: current?.id || makeId(), type, description: String(form.get("description")).trim(), amount,
        date: String(form.get("date")), category: String(form.get("category")),
        accountId: String(form.get("accountId")), note: String(form.get("note") || "").trim(),
        createdAt: current?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString()
      };
      if (current) Object.assign(current, record); else data.transactions.push(record);
      await persist(); closeModal(); renderAll(); toast(current ? "Perubahan transaksi disimpan." : "Transaksi berhasil disimpan.");
    });
  }

  function transferForm() {
    if (data.accounts.length < 2) return toast("Tambahkan rekening kedua sebelum melakukan transfer.", true);
    showModal("Transfer antar rekening", "PERPINDAHAN SALDO", `
      <form id="transferForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field full"><label for="transferAmount">Nominal (Rp) *</label><input id="transferAmount" name="amount" type="number" min="1" step="1" placeholder="0" required></div>
          <div class="form-field"><label for="fromAccount">Dari rekening *</label><select id="fromAccount" name="fromAccountId" required>${accountOptions(data.accounts[0].id)}</select></div>
          <div class="form-field"><label for="toAccount">Ke rekening *</label><select id="toAccount" name="toAccountId" required>${accountOptions(data.accounts[1].id)}</select></div>
          <div class="form-field"><label for="transferDate">Tanggal *</label><input id="transferDate" type="date" name="date" value="${today()}" required></div>
          <div class="form-field"><label for="transferNote">Catatan</label><input id="transferNote" name="note" placeholder="Opsional"></div>
        </div>
        <p class="privacy-note">Transfer hanya memindahkan saldo. Tidak dihitung sebagai pemasukan atau pengeluaran.</p>
        <div class="modal-actions"><button type="button" class="btn btn-secondary" data-close-modal>Batal</button><button class="btn btn-primary" type="submit">Simpan transfer</button></div>
      </form>`);
    $("#transferForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const amount = numberValue(form.get("amount"));
      const fromAccountId = String(form.get("fromAccountId"));
      const toAccountId = String(form.get("toAccountId"));
      if (amount <= 0) return toast("Nominal transfer tidak valid.", true);
      if (fromAccountId === toAccountId) return toast("Rekening asal dan tujuan harus berbeda.", true);
      data.transactions.push({ id: makeId(), type: "transfer", description: "Transfer " + accountName(fromAccountId) + " → " + accountName(toAccountId), amount, date: String(form.get("date")), category: "Transfer", fromAccountId, toAccountId, note: String(form.get("note") || ""), createdAt: new Date().toISOString() });
      await persist(); closeModal(); renderAll(); toast("Transfer berhasil dicatat.");
    });
  }

  function receivableForm() {
    if (!data.accounts.length) return toast("Tambahkan rekening terlebih dahulu.", true);
    showModal("Catat piutang baru", "PINJAMAN DIBERIKAN", `
      <form id="receivableForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field full"><label for="borrower">Nama peminjam *</label><input id="borrower" name="borrower" maxlength="80" placeholder="Nama orang yang meminjam" required></div>
          <div class="form-field"><label for="principal">Nominal pinjaman (Rp) *</label><input id="principal" name="principal" type="number" min="1" step="1" placeholder="0" required></div>
          <div class="form-field"><label for="loanDate">Tanggal pinjaman *</label><input id="loanDate" name="date" type="date" value="${today()}" required></div>
          <div class="form-field"><label for="dueDate">Jatuh tempo</label><input id="dueDate" name="dueDate" type="date"></div>
          <div class="form-field"><label for="loanAccount">Rekening sumber *</label><select id="loanAccount" name="accountId" required>${accountOptions(data.accounts[0]?.id)}</select></div>
          <div class="form-field full"><label for="loanNote">Catatan</label><textarea id="loanNote" name="note" placeholder="Kesepakatan atau keterangan pinjaman..."></textarea></div>
        </div>
        <p class="privacy-note">Nominal pinjaman akan mengurangi saldo rekening sumber dan dicatat sebagai piutang, bukan pengeluaran konsumtif.</p>
        <div class="modal-actions"><button type="button" class="btn btn-secondary" data-close-modal>Batal</button><button class="btn btn-primary" type="submit">Simpan piutang</button></div>
      </form>`);
    $("#receivableForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const principal = numberValue(form.get("principal"));
      if (principal <= 0) return toast("Nominal pinjaman tidak valid.", true);
      const receivableId = makeId();
      const item = { id: receivableId, borrower: String(form.get("borrower")).trim(), principal, date: String(form.get("date")), dueDate: String(form.get("dueDate") || ""), accountId: String(form.get("accountId")), note: String(form.get("note") || "").trim(), payments: [], createdAt: new Date().toISOString() };
      data.receivables.push(item);
      data.transactions.push({ id: makeId(), type: "loan", description: "Pinjaman kepada " + item.borrower, amount: principal, date: item.date, category: "Piutang", accountId: item.accountId, receivableId, note: item.note, createdAt: new Date().toISOString() });
      await persist(); closeModal(); renderAll(); toast("Piutang berhasil dicatat.");
    });
  }

  function paymentForm(receivableId) {
    const item = data.receivables.find(row => row.id === receivableId);
    if (!item) return;
    const remaining = receivableRemaining(item);
    showModal("Tambah pembayaran", "PEMBAYARAN PIUTANG", `
      <div class="detail-block"><div class="detail-line"><span>Peminjam</span><strong>${escapeHtml(item.borrower)}</strong></div><div class="detail-line"><span>Sisa piutang</span><strong>${money(remaining)}</strong></div></div>
      <form id="paymentForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field full"><label for="paymentAmount">Nominal diterima (Rp) *</label><input id="paymentAmount" name="amount" type="number" min="1" max="${remaining}" step="1" placeholder="Maksimal ${remaining}" required></div>
          <div class="form-field"><label for="paymentDate">Tanggal diterima *</label><input id="paymentDate" name="date" type="date" value="${today()}" required></div>
          <div class="form-field"><label for="paymentAccount">Masuk ke rekening *</label><select id="paymentAccount" name="accountId" required>${accountOptions(item.accountId)}</select></div>
          <div class="form-field full"><label for="paymentNote">Catatan</label><input id="paymentNote" name="note" placeholder="Pembayaran ke-..."></div>
        </div>
        <div class="modal-actions"><button type="button" class="btn btn-secondary" data-close-modal>Batal</button><button class="btn btn-primary" type="submit">Simpan pembayaran</button></div>
      </form>`);
    $("#paymentForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const amount = numberValue(form.get("amount"));
      if (amount <= 0 || amount > receivableRemaining(item)) return toast("Nominal melebihi sisa piutang.", true);
      const paymentId = makeId();
      const txId = makeId();
      const payment = { id: paymentId, amount, date: String(form.get("date")), accountId: String(form.get("accountId")), note: String(form.get("note") || "").trim(), transactionId: txId };
      item.payments.push(payment);
      data.transactions.push({ id: txId, type: "loan_payment", description: "Pembayaran dari " + item.borrower, amount, date: payment.date, category: "Pembayaran piutang", accountId: payment.accountId, receivableId: item.id, paymentId, note: payment.note, createdAt: new Date().toISOString() });
      await persist(); closeModal(); renderAll(); toast(receivableStatus(item) === "paid" ? "Piutang lunas. Pembayaran berhasil dicatat." : "Pembayaran berhasil dicatat.");
    });
  }

  function receivableEditForm(receivableId) {
    const item = data.receivables.find(row => row.id === receivableId);
    if (!item) return;
    const html = '<form id="receivableEditForm" class="modal-form">' +
      '<div class="form-grid">' +
      '<div class="form-field full"><label for="editBorrower">Nama peminjam *</label><input id="editBorrower" name="borrower" maxlength="80" value="' + escapeHtml(item.borrower) + '" required></div>' +
      '<div class="form-field"><label for="editDueDate">Jatuh tempo</label><input id="editDueDate" name="dueDate" type="date" value="' + escapeHtml(item.dueDate || "") + '"></div>' +
      '<div class="form-field"><label>Tanggal pinjaman</label><input type="text" value="' + formatDate(item.date) + '" disabled></div>' +
      '<div class="form-field full"><label for="editLoanNote">Catatan</label><textarea id="editLoanNote" name="note">' + escapeHtml(item.note || "") + '</textarea></div>' +
      '</div><p class="privacy-note">Nominal, rekening sumber, dan riwayat pembayaran tidak diubah di sini agar saldo tetap konsisten.</p>' +
      '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-close-modal>Batal</button><button class="btn btn-primary" type="submit">Simpan perubahan</button></div></form>';
    showModal("Edit data piutang", "UBAH INFORMASI PINJAMAN", html);
    $("#receivableEditForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      item.borrower = String(form.get("borrower")).trim();
      item.dueDate = String(form.get("dueDate") || "");
      item.note = String(form.get("note") || "").trim();
      data.transactions.filter(tx => tx.receivableId === item.id).forEach(tx => {
        tx.description = tx.type === "loan" ? "Pinjaman kepada " + item.borrower : "Pembayaran dari " + item.borrower;
        if (tx.type === "loan") tx.note = item.note;
      });
      await persist(); closeModal(); renderAll(); toast("Data piutang diperbarui.");
    });
  }

  function receivableDetail(receivableId) {
    const item = data.receivables.find(row => row.id === receivableId);
    if (!item) return;
    const paid = receivablePaid(item);
    const remaining = receivableRemaining(item);
    const status = receivableStatus(item);
    const payments = [...(item.payments || [])].sort((a, b) => b.date.localeCompare(a.date));
    showModal("Detail piutang", "RIWAYAT PINJAMAN", `
      <div class="detail-block">
        <div class="detail-line"><span>Peminjam</span><strong>${escapeHtml(item.borrower)}</strong></div>
        <div class="detail-line"><span>Tanggal pinjaman</span><strong>${formatDate(item.date)}</strong></div>
        <div class="detail-line"><span>Jatuh tempo</span><strong>${formatDate(item.dueDate)}</strong></div>
        <div class="detail-line"><span>Rekening sumber</span><strong>${escapeHtml(accountName(item.accountId))}</strong></div>
        <div class="detail-line"><span>Pinjaman awal</span><strong>${money(item.principal)}</strong></div>
        <div class="detail-line"><span>Sudah diterima</span><strong class="amount-positive">${money(paid)}</strong></div>
        <div class="detail-line"><span>Sisa</span><strong>${money(remaining)}</strong></div>
        <div class="progress-track loan-progress"><div class="progress-fill" style="width:${Math.min(100, item.principal ? paid / item.principal * 100 : 0)}%"></div></div>
        <span class="status-pill ${status}">${statusLabel(status)}</span>
        ${item.note ? '<p class="privacy-note">' + escapeHtml(item.note) + "</p>" : ""}
      </div>
      <div class="panel-heading"><h2>Riwayat pembayaran</h2><span class="period-chip">${payments.length} pembayaran</span></div>
      <div class="table-wrap"><table><thead><tr><th>TANGGAL</th><th>REKENING</th><th class="align-right">NOMINAL</th></tr></thead><tbody>${payments.length ? payments.map(payment => '<tr><td>' + formatDate(payment.date) + '</td><td>' + escapeHtml(accountName(payment.accountId)) + '</td><td class="align-right amount-positive">' + money(payment.amount) + '</td></tr>').join("") : '<tr><td colspan="3">Belum ada pembayaran.</td></tr>'}</tbody></table></div>
      <div class="modal-actions" style="margin-top:18px"><button class="btn btn-secondary" data-close-modal>Tutup</button></div>`);
  }

  function accountForm() {
    showModal("Tambah rekening", "REKENING & DOMPET", `
      <form id="accountForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field full"><label for="accountName">Nama rekening *</label><input id="accountName" name="name" maxlength="40" placeholder="Contoh: BCA, Dompet, Tabungan" required></div>
          <div class="form-field"><label for="accountType">Jenis rekening</label><select id="accountType" name="type"><option value="bank">Bank</option><option value="cash">Tunai</option><option value="ewallet">E-wallet</option><option value="savings">Tabungan</option><option value="other">Lainnya</option></select></div>
          <div class="form-field"><label for="openingBalance">Saldo awal (Rp)</label><input id="openingBalance" name="openingBalance" type="number" min="0" step="1" value="0"></div>
        </div>
        <p class="privacy-note">Masukkan saldo saat mulai menggunakan aplikasi. Saldo awal bukan pemasukan, sehingga tidak memengaruhi laporan pemasukan.</p>
        <div class="modal-actions"><button type="button" class="btn btn-secondary" data-close-modal>Batal</button><button class="btn btn-primary" type="submit">Simpan rekening</button></div>
      </form>`);
    $("#accountForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const name = String(form.get("name")).trim();
      if (!name) return toast("Nama rekening wajib diisi.", true);
      if (data.accounts.some(account => account.name.toLowerCase() === name.toLowerCase())) return toast("Nama rekening sudah digunakan.", true);
      data.accounts.push({ id: makeId(), name, type: String(form.get("type")), openingBalance: numberValue(form.get("openingBalance")), createdAt: new Date().toISOString() });
      await persist(); closeModal(); renderAll(); toast("Rekening berhasil ditambahkan.");
    });
  }

  function renderDashboard() {
    const month = currentMonth();
    const monthly = data.transactions.filter(tx => tx.date?.startsWith(month));
    const income = monthly.filter(tx => tx.type === "income").reduce((sum, tx) => sum + tx.amount, 0);
    const expense = monthly.filter(tx => tx.type === "expense").reduce((sum, tx) => sum + tx.amount, 0);
    const principal = data.receivables.reduce((sum, item) => sum + item.principal, 0);
    const outstanding = data.receivables.reduce((sum, item) => sum + receivableRemaining(item), 0);
    $("#totalBalance").textContent = money(data.accounts.reduce((sum, account) => sum + accountBalance(account.id), 0));
    $("#monthIncome").textContent = money(income);
    $("#monthExpense").textContent = money(expense);
    $("#totalReceivables").textContent = money(outstanding);
    $("#incomeCaption").textContent = "Dari " + monthly.filter(tx => tx.type === "income").length + " transaksi pemasukan";
    $("#expenseCaption").textContent = "Dari " + monthly.filter(tx => tx.type === "expense").length + " transaksi pengeluaran";
    $("#receivableCaption").textContent = money(principal - outstanding) + " sudah diterima";
    $("#monthChip").textContent = monthName(month);
    $("#netCashflow").textContent = money(income - expense);
    renderCashflow(monthly);
    renderCategoryBreakdown(monthly);
    const latest = [...data.transactions].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 6);
    $("#recentTransactions").innerHTML = latest.length ? latest.map(transactionRow).join("") : '<tr><td colspan="5"><div class="empty-state compact">Belum ada transaksi. Mulai dengan mencatat pemasukan atau pengeluaran.</div></td></tr>';
  }

  function renderCashflow(monthly) {
    const chart = $("#cashflowChart");
    const [year, month] = currentMonth().split("-").map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    const buckets = Array.from({ length: 5 }, (_, index) => ({ label: ["1–7", "8–14", "15–21", "22–28", "29–31"][index], income: 0, expense: 0 }));
    monthly.forEach(tx => {
      if (tx.type !== "income" && tx.type !== "expense") return;
      const day = Number(tx.date.slice(8, 10));
      const bucket = Math.min(4, Math.floor((day - 1) / 7));
      buckets[bucket][tx.type] += tx.amount;
    });
    const max = Math.max(1, ...buckets.flatMap(bucket => [bucket.income, bucket.expense]));
    const hasData = buckets.some(bucket => bucket.income || bucket.expense);
    chart.innerHTML = hasData ? buckets.map(bucket => {
      const incomeHeight = bucket.income ? Math.max(4, bucket.income / max * 76) : 2;
      const expenseHeight = bucket.expense ? Math.max(4, bucket.expense / max * 76) : 2;
      return '<div class="bar-group"><div class="bar income" style="height:' + incomeHeight + 'px" title="Pemasukan: ' + money(bucket.income) + '"></div><div class="bar expense" style="height:' + expenseHeight + 'px" title="Pengeluaran: ' + money(bucket.expense) + '"></div><span class="bar-caption">' + bucket.label + '</span></div>';
    }).join("") : '<div class="empty-chart">Belum ada transaksi pemasukan atau pengeluaran bulan ini.</div>';
  }

  function renderCategoryBreakdown(monthly) {
    const totals = {};
    monthly.filter(tx => tx.type === "expense").forEach(tx => { totals[tx.category] = (totals[tx.category] || 0) + tx.amount; });
    const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const total = entries.reduce((sum, [, amount]) => sum + amount, 0);
    $("#categoryBreakdown").innerHTML = entries.length ? entries.map(([name, amount]) =>
      '<div class="breakdown-item"><div class="breakdown-meta"><span>' + escapeHtml(name) + '</span><strong>' + money(amount) + '</strong></div><div class="progress-track"><div class="progress-fill" style="width:' + (total ? amount / total * 100 : 0) + '%"></div></div></div>'
    ).join("") : '<div class="empty-state compact">Belum ada pengeluaran.</div>';
  }

  function transactionRow(tx, withActions = false) {
    const typeClass = tx.type === "income" ? "income" : tx.type === "expense" ? "expense" : "transfer";
    let amountClass = tx.type === "income" || tx.type === "loan_payment" ? "amount-positive" : tx.type === "expense" || tx.type === "loan" ? "amount-negative" : "";
    let prefix = tx.type === "income" || tx.type === "loan_payment" ? "+" : tx.type === "expense" || tx.type === "loan" ? "−" : "";
    let acc = tx.type === "transfer" ? accountName(tx.fromAccountId) + " → " + accountName(tx.toAccountId) : accountName(tx.accountId);
    return '<tr><td>' + formatDate(tx.date) + '</td><td><strong>' + escapeHtml(tx.description) + '</strong><div class="reference-id">ID ' + escapeHtml(tx.id.slice(0, 8)) + '</div>' + (tx.note ? '<div style="font-size:9px;color:#a0aab1;margin-top:3px">' + escapeHtml(tx.note) + '</div>' : "") + '</td><td><span class="type-pill ' + typeClass + '">' + escapeHtml(tx.category || typeLabel(tx.type)) + '</span></td><td>' + escapeHtml(acc) + '</td><td class="align-right ' + amountClass + '">' + prefix + money(tx.amount) + '</td></tr>';
  }

  function renderTransactions() {
    const month = $("#transactionMonth").value || currentMonth();
    const type = $("#transactionType").value;
    const search = $("#transactionSearch").value.trim().toLowerCase();
    const rows = [...data.transactions].filter(tx => tx.date?.startsWith(month) && (type === "all" || tx.type === type) && (!search || [tx.description, tx.category, tx.note, accountName(tx.accountId), accountName(tx.fromAccountId), accountName(tx.toAccountId)].join(" ").toLowerCase().includes(search))).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || ""));
    $("#transactionRows").innerHTML = rows.map(tx => transactionRow(tx, true)).join("");
    $("#transactionCount").textContent = rows.length + " transaksi";
    $("#transactionsEmpty").classList.toggle("hidden", rows.length > 0);
    $("#transactionRows").parentElement.parentElement.classList.toggle("hidden", rows.length === 0);
  }

  function renderReceivables() {
    const totalPrincipal = data.receivables.reduce((sum, item) => sum + item.principal, 0);
    const totalPaid = data.receivables.reduce((sum, item) => sum + receivablePaid(item), 0);
    const totalRemaining = data.receivables.reduce((sum, item) => sum + receivableRemaining(item), 0);
    $("#loanPrincipal").textContent = money(totalPrincipal);
    $("#loanPaid").textContent = money(totalPaid);
    $("#loanOutstanding").textContent = money(totalRemaining);
    const filter = $("#receivableFilter").value;
    const items = [...data.receivables].filter(item => filter === "all" || receivableStatus(item) === filter).sort((a, b) => b.date.localeCompare(a.date));
    $("#receivableRows").innerHTML = items.map(item => {
      const remaining = receivableRemaining(item);
      const status = receivableStatus(item);
      return '<tr><td><button class="text-button" data-detail-receivable="' + escapeHtml(item.id) + '">' + escapeHtml(item.borrower) + '</button></td><td>' + formatDate(item.date) + '</td><td>' + formatDate(item.dueDate) + '</td><td class="align-right">' + money(item.principal) + '</td><td class="align-right"><strong>' + money(remaining) + '</strong></td><td><span class="status-pill ' + status + '">' + statusLabel(status) + '</span></td></tr>';
    }).join("");
    $("#receivablesEmpty").classList.toggle("hidden", items.length > 0);
    $("#receivableRows").parentElement.parentElement.classList.toggle("hidden", items.length === 0);
  }

  function renderAccounts() {
    const typeNames = { cash: "Tunai", bank: "Bank", ewallet: "E-wallet", savings: "Tabungan", investment: "Investasi", other: "Lainnya" };
    const symbols = { cash: "◉", bank: "▤", ewallet: "▣", savings: "◇", investment: "◈", other: "▣" };
    $("#accountCards").innerHTML = data.accounts.length ? data.accounts.map(account =>
      '<article class="account-card"><div class="account-card-head"><span class="account-symbol">' + (symbols[account.type] || "▣") + '</span><span>' + (typeNames[account.type] || "Lainnya") + '</span></div><h3>' + escapeHtml(account.name) + '</h3><div class="account-balance">' + money(accountBalance(account.id)) + '</div><div class="account-sub">' + (account.type === "investment" ? "Periode " + (account.periodNumber || 1) + " · saldo awal periode " + money(account.periodOpeningBalance ?? account.openingBalance) : "Saldo awal " + money(account.openingBalance)) + '</div></article>'
    ).join("") : '<div class="empty-state">Belum ada rekening.</div>';
    $("#accountTotals").innerHTML = data.accounts.map(account =>
      '<div class="account-line"><span>' + escapeHtml(account.name) + '</span><strong>' + money(accountBalance(account.id)) + '</strong></div>'
    ).join("") + '<div class="account-line"><strong>Total seluruh saldo</strong><strong>' + money(data.accounts.reduce((sum, account) => sum + accountBalance(account.id), 0)) + '</strong></div>';
  }

  function renderCategories() {
    const income = (data.categories.income || []).map(category => '<div class="category-row"><span>' + escapeHtml(category) + '</span><span class="category-kind">Pemasukan</span></div>').join("");
    const expense = (data.categories.expense || []).map(category => '<div class="category-row"><span>' + escapeHtml(category) + '</span><span class="category-kind">Pengeluaran</span></div>').join("");
    $("#categoryList").innerHTML = '<div class="category-heading">Kategori pemasukan</div>' + (income || '<p class="privacy-note">Belum ada kategori.</p>') +
      '<div class="category-heading">Kategori pengeluaran</div>' + (expense || '<p class="privacy-note">Belum ada kategori.</p>');
  }

  function renderAll() {
    renderDashboard();
    renderTransactions();
    renderReceivables();
    renderAccounts();
    renderCategories();
  }

  function navigate(page) {
    $$(".page").forEach(section => section.classList.toggle("active", section.id === "page-" + page));
    $$(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.page === page));
    const labels = { dashboard: "Dashboard", chat: "Chatbot Keuangan", transactions: "Transaksi", receivables: "Piutang", archives: "Arsip Pembukuan", accounts: "Rekening & Dompet", settings: "Pengaturan" };
    $("#pageLabel").textContent = labels[page] || "Dashboard";
    $("#sidebar").classList.remove("open");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteTransaction(id) {
    const tx = data.transactions.find(item => item.id === id);
    if (!tx || !["income", "expense"].includes(tx.type)) return;
    if (!confirm("Hapus transaksi ini? Saldo rekening akan dihitung ulang.")) return;
    data.transactions = data.transactions.filter(item => item.id !== id);
    await persist(); renderAll(); toast("Transaksi dihapus.");
  }

  async function removeCategory(index) {
    const categories = data.categories[activeCategoryType];
    const name = categories[index];
    if (!name) return;
    if (!confirm('Hapus kategori "' + name + '" dari pilihan? Riwayat transaksi lama tetap memakai label ini.')) return;
    categories.splice(index, 1);
    await persist(); renderCategories(); toast("Kategori dihapus dari pilihan.");
  }

  function exportData() {
    const backup = { app: "E-Money", schemaVersion: 2, exportedAt: new Date().toISOString(), data: { accounts: data.accounts, transactions: data.transactions, receivables: data.receivables, categories: data.categories, chatLog: data.chatLog || [], bookkeeping: data.bookkeeping || { snapshots: [] } } };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "e-money-backup-" + today() + ".json"; link.click();
    URL.revokeObjectURL(url);
    toast("File backup berhasil dibuat.");
  }

  async function importData(file) {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = parsed?.data;
      if (parsed?.app !== "E-Money" || !incoming || !Array.isArray(incoming.accounts) || !Array.isArray(incoming.transactions) || !Array.isArray(incoming.receivables) || !incoming.categories || !Array.isArray(incoming.categories.income) || !Array.isArray(incoming.categories.expense)) {
        throw new Error("Format file bukan backup E-Money yang valid.");
      }
      if (!confirm("Pulihkan backup ini? Seluruh data yang sekarang tersimpan akan diganti.")) return;
      data = { id: "main", accounts: incoming.accounts, transactions: incoming.transactions, receivables: incoming.receivables, categories: incoming.categories };
      await persist(); renderAll(); toast("Backup berhasil dipulihkan.");
    } catch (error) {
      toast(error.message || "File backup tidak dapat dibaca.", true);
    } finally {
      $("#importBackup").value = "";
    }
  }

  function bindEvents() {
    document.addEventListener("click", event => {
      const nav = event.target.closest("[data-page]");
      if (nav) return navigate(nav.dataset.page);
      const go = event.target.closest("[data-go]");
      if (go) return navigate(go.dataset.go);
      const close = event.target.closest("[data-close-modal]");
      if (close) return closeModal();
      const detail = event.target.closest("[data-detail-receivable]");
      if (detail) return receivableDetail(detail.dataset.detailReceivable);
      const archive = event.target.closest("[data-view-archive]");
      if (archive) return showArchiveDetail(archive.dataset.viewArchive);
    });
    $("#mobileMenu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
    $("#closeModal").addEventListener("click", closeModal);
    $("#modalBackdrop").addEventListener("click", event => { if (event.target === $("#modalBackdrop")) closeModal(); });
    $("#chatForm").addEventListener("submit", event => {
      event.preventDefault();
      submitChat($("#chatInput").value);
    });
    $("#clearChatView").addEventListener("click", async () => {
      data.chatLog = [];
      saveChatMessage("assistant", "Riwayat tampilan chat dibersihkan. Catatan keuangan tidak berubah. Ketik 'bantuan' untuk melihat command.");
      await persist();
      renderChat();
    });
    $("#transactionMonth").value = currentMonth();
    $("#transactionMonth").addEventListener("change", renderTransactions);
    $("#transactionType").addEventListener("change", renderTransactions);
    $("#transactionSearch").addEventListener("input", renderTransactions);
    $("#receivableFilter").addEventListener("change", renderReceivables);
    $("#exportBackup").addEventListener("click", exportData);
    document.addEventListener("keydown", event => { if (event.key === "Escape") closeModal(); });
  }
  async function init() {
    $("#todayLabel").textContent = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date());
    try {
      if (!("indexedDB" in window)) throw new Error("Browser ini tidak mendukung IndexedDB.");
      await openDatabase();
      data = await readState();
      if (!data) { data = structuredClone(DEFAULT_DATA); await persist(); }
      data.accounts ||= [];
      data.transactions ||= [];
      data.receivables ||= [];
      data.categories ||= structuredClone(DEFAULT_DATA.categories);
      data.categories.income ||= [];
      data.categories.expense ||= [];
      data.chatLog ||= [];
      data.bookkeeping ||= { lastCheckedAt: new Date().toISOString(), snapshots: [] };
      data.bookkeeping.snapshots ||= [];
      if (data.accounts.length === 1 && data.accounts[0].name === "Tunai" && !data.transactions.length && !data.accounts[0].openingBalance) {
        data.accounts[0].name = "BCA Pribadi";
        data.accounts[0].type = "bank";
        data.accounts[0].id = "acc_bca";
      }
      const ensureAccount = (id, name, type) => {
        if (!data.accounts.some(account => account.id === id || normalizeText(account.name) === normalizeText(name))) {
          const createdAt = new Date().toISOString();
          const account = { id, name, type, openingBalance: 0, createdAt };
          if (type === "investment") {
            account.periodStartAt = createdAt;
            account.periodOpeningBalance = 0;
            account.periodNumber = 1;
          }
          data.accounts.push(account);
        }
      };
      if (!data.transactions.length && data.accounts.some(account => account.id === "acc_bca")) {
        ensureAccount("acc_bri", "BRI", "bank");
        ensureAccount("acc_invest", "Invest", "investment");
      }
      data.accounts.forEach(account => {
        if (account.type === "investment" && !account.periodStartAt) {
          account.periodStartAt = account.createdAt || new Date().toISOString();
          account.periodOpeningBalance = Number(account.openingBalance || 0);
          account.periodNumber = account.periodNumber || 1;
        }
      });
      await persist();
      bindEvents();
      renderAll();
      if (!data.chatLog.length) saveChatMessage("assistant", "Halo. Saya Asisten E-Money. Catat transaksi dengan command seperti BCA +220 atau BRI -240. Ketik 'bantuan' untuk semua contoh command.");
      renderChat();
      renderArchives();
      await processBookkeepingSchedule();
      setInterval(() => processBookkeepingSchedule().catch(error => console.error(error)), 30000);
    } catch (error) {
      console.error(error);
      document.body.innerHTML = '<main style="max-width:560px;margin:12vh auto;padding:24px;font-family:sans-serif"><h1>E-Money tidak dapat membuka penyimpanan</h1><p>' + escapeHtml(error.message) + '</p><p>Buka aplikasi melalui alamat HTTPS atau localhost dan pastikan penyimpanan browser diizinkan.</p></main>';
    }
  }

  init();
})();