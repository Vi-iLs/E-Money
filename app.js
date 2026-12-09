(() => {
  "use strict";
  const DB_NAME = "e-money-personal", DB_VERSION = 1, STORE = "appState";
  const DEFAULT_DATA = {
    id: "main",
    accounts: [
      { id: "acc_bca", name: "BCA Pribadi", type: "bank", openingBalance: 0, createdAt: new Date().toISOString() },
      { id: "acc_bri", name: "BRI", type: "bank", openingBalance: 0, createdAt: new Date().toISOString() },
      { id: "acc_invest", name: "Invest", type: "investment", openingBalance: 0, createdAt: new Date().toISOString(), periodStartAt: new Date().toISOString(), periodOpeningBalance: 0, periodNumber: 1 }
    ],
    transactions: [], chatLog: [], viviEntries: [], ui: { selectedAccountId: "acc_bca" },
    bookkeeping: { lastCheckedAt: new Date().toISOString(), snapshots: [] }
  };
  let db, data;
  const $ = (selector, root = document) => root.querySelector(selector);
  const makeId = () => window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : "id_" + Date.now() + "_" + Math.random().toString(16).slice(2);
  const money = value => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(value || 0));
  const today = () => jakartaDateKey(new Date());
  const currentMonth = () => today().slice(0, 7);
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const formatDate = value => {
    if (!value) return "—";
    const [y, m, d] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(y, m - 1, d));
  };
  const formatShortDate = value => {
    if (!value) return "";
    const [y, m, d] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short" }).format(new Date(y, m - 1, d));
  };
  const displayAccountName = account => {
    if (!account) return "Rekening tidak ditemukan";
    if (account.id === "acc_bca" || normalizeText(account.name) === "bca pribadi") return "BCA";
    if (account.type === "investment" || /invest/i.test(account.name)) return "IN";
    return account.name;
  };
  const accountName = id => displayAccountName(data.accounts.find(account => account.id === id));
  const isViviSelected = () => data?.ui?.selectedAccountId === "special:vivi";
  const isLivinSelected = () => data?.ui?.selectedAccountId === "special:livin";
  const selectedAccount = () => (isViviSelected() || isLivinSelected()) ? null : (data.accounts.find(account => account.id === data.ui.selectedAccountId) || data.accounts[0]);
  const escapeRegExp = value => value.replace(/[|\\{}()[\]^$+*?.-]/g, "\\$&");

  function normalizeText(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();
  }
  function setMobileView(view) {
    const showChat = view === "chat";
    const root = document.documentElement;
    root.classList.toggle("mobile-chat-view", showChat);
    root.classList.toggle("mobile-report-view", !showChat);
    document.querySelectorAll("[data-mobile-view]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.mobileView === (showChat ? "chat" : "report")));
    });
  }
  function parseCommandAmount(token) {
    const raw = String(token || "").replace(/\s/g, "");
    if (!raw) return null;
    const negative = raw.startsWith("-");
    const unsigned = raw.replace(/^[+-]/, "");
    let amount;
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(unsigned)) amount = Number(unsigned.replace(/[.,]/g, ""));
    else if (/^\d+(?:[.,]\d+)?$/.test(unsigned)) {
      const numeric = Number(unsigned.replace(",", "."));
      amount = numeric < 100000 ? Math.round(numeric * 1000) : Math.round(numeric);
    } else return null;
    if (!Number.isSafeInteger(amount)) return null;
    return negative ? -amount : amount;
  }
  function parseSignedAmountSequence(text) {
    const matches = [...String(text || "").matchAll(/([+-])\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)/g)];
    return matches.map(match => ({
      token: match[1] + match[2].replace(/\s/g, ""),
      amount: parseCommandAmount(match[1] + match[2].replace(/\s/g, "")),
      index: match.index,
      length: match[0].length
    })).filter(item => item.amount !== null && item.amount !== 0);
  }
  function stripSignedAmountSequence(text, matches) {
    let result = String(text || "");
    for (let i = matches.length - 1; i >= 0; i--) {
      const item = matches[i];
      result = result.slice(0, item.index) + " " + result.slice(item.index + item.length);
    }
    return result.replace(/\s+/g, " ").trim();
  }
  function roundUpToFive(value) {
    return Math.ceil((Number(value) - 1e-9) / 5) * 5;
  }
  function roundDownToFive(value) {
    return Math.floor((Number(value) + 1e-9) / 5) * 5;
  }
  function calculateViviAmounts(inputAmount) {
    const direction = inputAmount < 0 ? -1 : 1;
    const nominalInThousands = Math.abs(Number(inputAmount || 0)) / 1000;
    const multiplied = nominalInThousands * 69;
    const mandiriRaw = multiplied * 0.03 - 250;
    const viviRaw = multiplied * 0.01;
    return {
      mandiriAmount: roundUpToFive(mandiriRaw) * 1000 * direction,
      viviAmount: roundDownToFive(viviRaw) * 1000 * direction,
      multiplied
    };
  }
  function formatTime(value) {
    if (!value) return "jam tidak tersedia";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "jam tidak tersedia";
    return new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(parsed);
  }
  function accountAliases(account) {
    const name = normalizeText(account.name), aliases = [name], first = name.split(" ")[0];
    if (first && first.length >= 3 && first !== name) aliases.push(first);
    if (account.type === "investment" || /invest/.test(name)) aliases.push("invest", "in");
    if (account.id === "acc_bca" || /bca/.test(name)) aliases.push("bc");
    if (account.id === "acc_bri" || /^bri$/.test(name)) aliases.push("br");
    return [...new Set(aliases)].sort((a, b) => b.length - a.length);
  }
  function findAccountMentions(text) {
    const normalized = normalizeText(text), found = [];
    data.accounts.forEach(account => accountAliases(account).forEach(alias => {
      const regex = new RegExp("(^|[^a-z0-9])(" + escapeRegExp(alias) + ")(?=$|[^a-z0-9])", "g");
      let match;
      while ((match = regex.exec(normalized)) !== null) found.push({ account, alias, index: match.index + match[1].length, length: match[2].length });
    }));
    found.sort((a, b) => a.index - b.index || b.length - a.length);
    const unique = [];
    found.forEach(item => { if (!unique.some(existing => existing.account.id === item.account.id)) unique.push(item); });
    return unique;
  }
  function accountBalance(id) {
    const account = data.accounts.find(item => item.id === id);
    if (!account) return 0;
    return Number(account.openingBalance || 0) + data.transactions.reduce((balance, tx) => {
      if (tx.type === "income" && tx.accountId === id) return balance + Number(tx.amount || 0);
      if (tx.type === "expense" && tx.accountId === id) return balance - Number(tx.amount || 0);
      if (tx.type === "transfer" && tx.fromAccountId === id) return balance - Number(tx.amount || 0);
      if (tx.type === "transfer" && tx.toAccountId === id) return balance + Number(tx.amount || 0);
      if (tx.type === "investment_reset" && tx.accountId === id) return balance + Number(tx.delta || 0);
      return balance;
    }, 0);
  }
  function accountMovementAt(accountId, tx, cutoffISO) {
    const stamp = tx.createdAt || (tx.date ? tx.date + "T00:00:00.000Z" : "");
    if (!stamp || stamp > cutoffISO) return 0;
    if (tx.type === "income" && tx.accountId === accountId) return Number(tx.amount || 0);
    if (tx.type === "expense" && tx.accountId === accountId) return -Number(tx.amount || 0);
    if (tx.type === "transfer" && tx.fromAccountId === accountId) return -Number(tx.amount || 0);
    if (tx.type === "transfer" && tx.toAccountId === accountId) return Number(tx.amount || 0);
    if (tx.type === "investment_reset" && tx.accountId === accountId) return Number(tx.delta || 0);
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
  function commandTimestamp(dateKey) {
    const now = new Date();
    if (!dateKey) return now.getTime();
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(now).map(part => [part.type, part.value]));
    const localStamp = dateKey + "T" + parts.hour + ":" + parts.minute + ":" + parts.second +
      "." + String(now.getMilliseconds()).padStart(3, "0") + "+07:00";
    return new Date(localStamp).getTime();
  }
  function jakartaSlotDate(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day, 16, 30, 0));
  }
  function createBookkeepingSnapshot(slotDate, kind = "scheduled") {
    const cutoffISO = slotDate.toISOString(), dateKey = jakartaDateKey(slotDate);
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
        amount: tx.amount, delta: tx.delta, accountId: tx.accountId,
        fromAccountId: tx.fromAccountId, toAccountId: tx.toAccountId, createdAt: tx.createdAt
      }));
      const sumType = (type, field) => periodTransactions
        .filter(tx => tx.type === type && tx[field] === account.id)
        .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      const income = sumType("income", "accountId");
      const expense = sumType("expense", "accountId");
      const transferIn = sumType("transfer", "toAccountId");
      const transferOut = sumType("transfer", "fromAccountId");
      const closingBalance = accountBalanceAt(account.id, cutoffISO);
      investmentReports.push({
        accountId: account.id, accountName: account.name, periodNumber: account.periodNumber || 1,
        periodStartAt, periodEndAt: cutoffISO, openingBalance, closingBalance,
        income, expense, transferIn, transferOut,
        totalIn: income + transferIn, totalOut: expense + transferOut,
        netMovement: closingBalance - openingBalance, transactions: periodTransactions
      });
    });
    const income = data.transactions.filter(tx => tx.date === dateKey && tx.type === "income").reduce((sum, tx) => sum + tx.amount, 0);
    const expense = data.transactions.filter(tx => tx.date === dateKey && tx.type === "expense").reduce((sum, tx) => sum + tx.amount, 0);
    data.bookkeeping.snapshots.push({
      id: makeId(), date: dateKey, scheduledFor: cutoffISO, createdAt: new Date().toISOString(),
      kind, title: kind === "migration" ? "Saldo IN sebelum reset awal" : "Penutupan periode IN",
      totalBalance, accountBalances, incomeOnDate: income, expenseOnDate: expense, investmentReports
    });
  }
  function cleanOldPiutangData() {
    data.bookkeeping ||= { lastCheckedAt: new Date().toISOString(), snapshots: [] };
    data.bookkeeping.snapshots ||= [];
    if (data.bookkeeping.noReceivablesMigrationDone) return;
    data.transactions = (data.transactions || []).filter(tx =>
      !["loan", "loan_payment"].includes(tx.type) && !tx.receivableId && !tx.paymentId
    );
    data.transactions.forEach(tx => { delete tx.category; delete tx.receivableId; delete tx.paymentId; });
    delete data.receivables;
    delete data.categories;
    data.chatLog = (data.chatLog || []).filter(item =>
      !/piutang|pinjam|peminjam|cicilan|pembayaran piutang|kategori|category/i.test(item.text || "")
    );
    const snapshots = [...data.bookkeeping.snapshots].sort((a, b) => (a.scheduledFor || "").localeCompare(b.scheduledFor || ""));
    const investmentBalances = new Map();
    snapshots.forEach(snapshot => {
      const cutoff = snapshot.scheduledFor || new Date((snapshot.date || today()) + "T16:30:00+07:00").toISOString();
      snapshot.accountBalances = data.accounts.map(account => ({
        accountId: account.id, name: account.name, type: account.type,
        balance: accountBalanceAt(account.id, cutoff)
      }));
      snapshot.totalBalance = snapshot.accountBalances.reduce((sum, item) => sum + item.balance, 0);
      delete snapshot.totalOutstandingReceivables;
      snapshot.incomeOnDate = data.transactions.filter(tx => tx.date === snapshot.date && tx.type === "income").reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      snapshot.expenseOnDate = data.transactions.filter(tx => tx.date === snapshot.date && tx.type === "expense").reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      (snapshot.investmentReports || []).forEach(report => {
        const account = data.accounts.find(item => item.id === report.accountId);
        report.transactions = (report.transactions || []).filter(tx =>
          !["loan", "loan_payment"].includes(tx.type) && !tx.receivableId && !tx.paymentId
        );
        report.transactions.forEach(tx => { delete tx.category; delete tx.receivableId; delete tx.paymentId; });
        if (!account) return;
        const opening = investmentBalances.has(account.id) ? investmentBalances.get(account.id) : Number(report.openingBalance ?? account.openingBalance ?? 0);
        report.openingBalance = opening;
        report.income = report.transactions.filter(tx => tx.type === "income" && tx.accountId === account.id).reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
        report.expense = report.transactions.filter(tx => tx.type === "expense" && tx.accountId === account.id).reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
        report.transferIn = report.transactions.filter(tx => tx.type === "transfer" && tx.toAccountId === account.id).reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
        report.transferOut = report.transactions.filter(tx => tx.type === "transfer" && tx.fromAccountId === account.id).reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
        report.netMovement = report.income - report.expense + report.transferIn - report.transferOut;
        report.closingBalance = opening + report.netMovement;
        report.totalIn = report.income + report.transferIn;
        report.totalOut = report.expense + report.transferOut;
        investmentBalances.set(account.id, report.closingBalance);
      });
    });
    data.bookkeeping.noReceivablesMigrationDone = true;
    data.ui ||= { selectedAccountId: "acc_bca" };
    if (!data.accounts.some(account => account.id === data.ui.selectedAccountId)) data.ui.selectedAccountId = data.accounts[0]?.id || "";
  }
  function nextBookkeepingSlot() {
    const now = new Date(), startKey = jakartaDateKey(now), [y, m, d] = startKey.split("-").map(Number);
    for (let index = 0; index < 8; index++) {
      const date = new Date(Date.UTC(y, m - 1, d + index)), day = date.getUTCDay();
      if (day !== 1 && day !== 4) continue;
      const key = date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0") + "-" + String(date.getUTCDate()).padStart(2, "0");
      const target = jakartaSlotDate(key);
      if (target > now) return target;
    }
    return null;
  }
  function investmentAccounts() {
    return data.accounts.filter(account => account.type === "investment" || /invest/.test(normalizeText(account.name)));
  }
  function resetInvestAccountsAt(slotDate) {
    const cutoffISO = slotDate.toISOString();
    data.bookkeeping.investmentResetSlots ||= [];
    if (data.bookkeeping.investmentResetSlots.includes(cutoffISO)) return false;
    const dateKey = jakartaDateKey(slotDate);
    investmentAccounts().forEach(account => {
      const closingBalance = accountBalanceAt(account.id, cutoffISO);
      if (Math.abs(closingBalance) > 0.000001) {
        data.transactions.push({
          id: makeId(), type: "investment_reset", description: "Penutupan periode · saldo kembali 0",
          amount: Math.abs(closingBalance), delta: -closingBalance, date: dateKey, accountId: account.id,
          createdAt: cutoffISO, note: "Saldo Invest tidak dibawa ke periode berikutnya."
        });
      }
      account.periodStartAt = cutoffISO;
      account.periodOpeningBalance = 0;
      account.periodNumber = (account.periodNumber || 1) + 1;
    });
    data.bookkeeping.investmentResetSlots.push(cutoffISO);
    data.bookkeeping.investResetModel = 1;
    return true;
  }
  async function initializeInvestmentResetModel() {
    data.bookkeeping ||= { lastCheckedAt: new Date().toISOString(), snapshots: [] };
    data.bookkeeping.snapshots ||= [];
    if (data.bookkeeping.investResetModel) return;
    const accounts = investmentAccounts();
    if (!accounts.length) {
      data.bookkeeping.investResetModel = 1;
      await persist();
      return;
    }
    if (data.transactions.some(tx => tx.type === "investment_reset")) {
      data.bookkeeping.investResetModel = 1;
      accounts.forEach(account => {
        account.periodOpeningBalance = 0;
        account.periodStartAt ||= new Date().toISOString();
        account.periodNumber ||= 1;
      });
      await persist();
      return;
    }
    const investIds = new Set(accounts.map(account => account.id));
    const hasHistory = data.transactions.some(tx =>
      investIds.has(tx.accountId) || investIds.has(tx.fromAccountId) || investIds.has(tx.toAccountId)
    ) || accounts.some(account => Math.abs(accountBalance(account.id)) > 0.000001);
    const now = new Date();
    if (hasHistory) {
      createBookkeepingSnapshot(now, "migration");
      resetInvestAccountsAt(now);
    } else {
      accounts.forEach(account => {
        account.periodStartAt = now.toISOString();
        account.periodOpeningBalance = 0;
        account.periodNumber ||= 1;
      });
      data.bookkeeping.investResetModel = 1;
      data.bookkeeping.investmentResetSlots ||= [];
    }
    await persist();
  }
  async function processBookkeepingSchedule() {
    if (!data) return;
    data.bookkeeping ||= { lastCheckedAt: new Date().toISOString(), snapshots: [] };
    data.bookkeeping.snapshots ||= [];
    const now = new Date(), lastChecked = new Date(data.bookkeeping.lastCheckedAt || now.toISOString());
    if (!Number.isNaN(lastChecked.getTime())) {
      const startKey = jakartaDateKey(lastChecked), endKey = jakartaDateKey(now);
      const [sy, sm, sd] = startKey.split("-").map(Number), [ey, em, ed] = endKey.split("-").map(Number);
      for (let cursor = Date.UTC(sy, sm - 1, sd); cursor <= Date.UTC(ey, em - 1, ed); cursor += 86400000) {
        const d = new Date(cursor), weekday = d.getUTCDay();
        if (weekday !== 1 && weekday !== 4) continue;
        const key = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
        const slot = jakartaSlotDate(key), slotISO = slot.toISOString();
        if (slot > lastChecked && slot <= now) {
          const already = data.bookkeeping.snapshots.some(snapshot => snapshot.scheduledFor === slotISO);
          if (!already) createBookkeepingSnapshot(slot, "scheduled");
          resetInvestAccountsAt(slot);
        }
      }
    }
    data.bookkeeping.lastCheckedAt = now.toISOString();
    await persist();
    renderScheduleStatus();
  }
  function renderScheduleStatus() {
    const next = nextBookkeepingSlot();
    const label = next ? new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(next) : "—";
    $("#scheduleStatus").textContent = "Tutup buku IN Senin & Kamis pukul 23.30 WIB · berikutnya " + label + ". Aplikasi perlu terbuka; jika terlewat, diproses saat dibuka kembali.";
  }
  function renderAccountTabs() {
    const accounts = data.accounts.map(account =>
      '<button class="account-tab ' + (account.id === data.ui.selectedAccountId ? "active" : "") + '" data-account="' + escapeHtml(account.id) + '">' +
      escapeHtml(displayAccountName(account)) + '</button>'
    ).join("");
    const vivi = '<button class="account-tab account-tab-vivi ' + (isViviSelected() ? "active" : "") + '" data-account="special:vivi">V</button>';
    const livin = '<button class="account-tab account-tab-livin ' + (isLivinSelected() ? "active" : "") + '" data-account="special:livin">L</button>';
    $("#accountTabs").innerHTML = accounts + vivi + livin;
  }
  function signedMoney(value) {
    const number = Number(value || 0);
    return (number > 0 ? "+" : number < 0 ? "−" : "") + money(Math.abs(number));
  }
  function calculateBcaBriSummary() {
    const coreIds = new Set(["acc_bca", "acc_bri"]);
    let income = 0, expense = 0;
    data.transactions.forEach(tx => {
      const amount = Number(tx.amount || 0);
      if (tx.type === "income" && coreIds.has(tx.accountId)) income += amount;
      else if (tx.type === "expense" && coreIds.has(tx.accountId)) expense += amount;
      else if (tx.type === "transfer") {
        const fromCore = coreIds.has(tx.fromAccountId);
        const toCore = coreIds.has(tx.toAccountId);
        if (fromCore && !toCore) expense += amount;
        else if (!fromCore && toCore) income += amount;
      }
    });
    const balance = data.accounts.filter(account => coreIds.has(account.id))
      .reduce((sum, account) => sum + accountBalance(account.id), 0);
    return { income, expense, difference: income - expense, balance };
  }
  function renderBankSummary() {
    const summary = calculateBcaBriSummary();
    $("#summaryIn").textContent = signedMoney(summary.income);
    $("#summaryOut").textContent = signedMoney(-summary.expense);
    $("#summaryDifference").textContent = signedMoney(summary.difference);
    $("#summaryBalance").textContent = signedMoney(summary.balance);
  }
  function renderInvestHistory() {
    const rows = [...(data.bookkeeping?.snapshots || [])]
      .sort((a, b) => (b.scheduledFor || "").localeCompare(a.scheduledFor || ""))
      .flatMap(snapshot => (snapshot.investmentReports || []).map(report => ({ snapshot, report })));
    $("#investArchiveSummary").innerHTML = rows.length ? rows.map(({snapshot,report}) => {
      const incoming = Number(report.totalIn ?? (report.income || 0) + (report.transferIn || 0));
      const outgoing = Number(report.totalOut ?? (report.expense || 0) + (report.transferOut || 0));
      const label = snapshot.kind === "migration" ? "Saldo sebelum reset" : "Tutup " + formatDate(snapshot.date);
      return '<article class="history-item">' +
        '<div class="history-item-head"><strong>' + escapeHtml(label) + '</strong><small>' + formatDate(snapshot.date) + ' · ' + formatTime(snapshot.scheduledFor || snapshot.createdAt) + '</small></div>' +
        '<div class="history-values"><span>Masuk <b class="positive">' + signedMoney(incoming) + '</b></span>' +
        '<span>Keluar <b class="negative">' + signedMoney(-outgoing) + '</b></span>' +
        '<span>Sisa <b>' + signedMoney(report.closingBalance) + '</b></span></div></article>';
    }).join("") : '<p class="history-empty">Ringkasan IN akan muncul setelah penutupan periode pertama.</p>';
  }
  function renderSummary() {
    const account = selectedAccount();
    const resetVivi = $("#resetVivi");
    const resetLivin = $("#resetLivin");
    const livinFilter = $("#livinFilterPanel");
    const livinFooter = $("#livinTotalFooter");
    if (isLivinSelected()) {
      const entries = data.livinEntries || [];
      const total = entries.reduce((sum, item) => sum + Number(item.amount || 0), 0);
      $("#selectedAccountName").textContent = "L";
      $("#selectedAccountBalance").textContent = signedMoney(total);
      $("#selectedBalanceLabel").textContent = "Total seluruh catatan";
      $("#periodLabel").textContent = "Catatan terpisah dari rekening";
      resetVivi.hidden = true;
      resetLivin.hidden = false;
      resetLivin.disabled = entries.length === 0;
      livinFilter.hidden = false;
      livinFooter.hidden = false;
      syncLivinDateInputs();
      return;
    }
    livinFilter.hidden = true;
    livinFooter.hidden = true;
    resetLivin.hidden = true;
    if (isViviSelected()) {
      const entries = data.viviEntries || [];
      const mandiriTotal = entries.reduce((sum, item) => sum + Number(item.mandiriAmount || 0), 0);
      const viviTotal = entries.reduce((sum, item) => sum + Number(item.viviAmount || 0), 0);
      $("#selectedAccountName").textContent = "V";
      $("#selectedAccountBalance").textContent = "M " + signedMoney(mandiriTotal) + " · V " + signedMoney(viviTotal);
      $("#selectedBalanceLabel").textContent = "Total akumulasi";
      $("#periodLabel").textContent = "Terpisah dari saldo BCA, BRI, dan IN";
      resetVivi.hidden = false;
      resetVivi.disabled = entries.length === 0;
      return;
    }
    if (resetVivi) resetVivi.hidden = true;
    if (!account) return;
    $("#selectedAccountName").textContent = displayAccountName(account);
    $("#selectedAccountBalance").textContent = money(accountBalance(account.id));
    $("#selectedBalanceLabel").textContent = "Saldo rekening";
    $("#periodLabel").textContent = account.type === "investment"
      ? "Periode IN " + (account.periodNumber || 1) + " · dimulai dari Rp0"
      : "Saldo berjalan · seluruh catatan";
  }
  function defaultLivinFromDate() { return today().slice(0,7) + "-01"; }
  function syncLivinDateInputs() {
    data.ui ||= {};
    if (!data.ui.livinDateFrom) data.ui.livinDateFrom = defaultLivinFromDate();
    if (!data.ui.livinDateTo) data.ui.livinDateTo = today();
    const from = $("#livinDateFrom"), to = $("#livinDateTo");
    if (from && from.value !== data.ui.livinDateFrom) from.value = data.ui.livinDateFrom;
    if (to && to.value !== data.ui.livinDateTo) to.value = data.ui.livinDateTo;
  }
  function getLivinFilteredEntries() {
    const from = data.ui?.livinDateFrom || defaultLivinFromDate();
    const to = data.ui?.livinDateTo || today();
    return (data.livinEntries || []).filter(item => item.date >= from && item.date <= to)
      .sort((a,b) => (a.date || "").localeCompare(b.date || "") || (a.createdAt || "").localeCompare(b.createdAt || ""));
  }
  function renderLivinLedger() {
    const entries = getLivinFilteredEntries();
    $("#ledgerHead").innerHTML = '<tr><th scope="col">TANGGAL / JAM</th><th scope="col">CATATAN</th></tr>';
    $("#ledgerCount").textContent = entries.length + " catatan";
    $("#ledgerRows").innerHTML = entries.length ? '<tr><td colspan="2"><div class="livin-entry-grid">' +
      entries.map(item => {
        const positive = Number(item.amount || 0) >= 0;
        return '<article class="livin-entry ' + (positive ? "is-positive" : "is-negative") + '">' +
          '<small>' + formatShortDate(item.date) + ' · ' + formatTime(item.createdAt) + '</small>' +
          '<strong>' + signedMoney(item.amount) + '</strong></article>';
      }).join("") + '</div></td></tr>' :
      '<tr><td colspan="2" class="empty-row">Tidak ada catatan pada rentang tanggal ini.</td></tr>';
    const total = entries.reduce((sum,item) => sum + Number(item.amount || 0),0);
    const incoming = entries.filter(item => item.amount > 0).reduce((sum,item) => sum + item.amount,0);
    const outgoing = entries.filter(item => item.amount < 0).reduce((sum,item) => sum + Math.abs(item.amount),0);
    $("#livinFooterIn").textContent = signedMoney(incoming);
    $("#livinFooterOut").textContent = signedMoney(-outgoing);
    $("#livinFooterNet").textContent = signedMoney(total);
    $("#livinFooterNet").className = total >= 0 ? "livin-total-net positive" : "livin-total-net negative";
  }
  function renderViviLedger() {
    const entries = [...(data.viviEntries || [])].sort((a, b) =>
      (a.date || "").localeCompare(b.date || "") || (a.createdAt || "").localeCompare(b.createdAt || "")
    );
    let mandiriRunning = 0, viviRunning = 0;
    const rows = entries.map(item => {
      mandiriRunning += Number(item.mandiriAmount || 0);
      viviRunning += Number(item.viviAmount || 0);
      return { item, mandiriRunning, viviRunning };
    }).reverse();
    $("#ledgerHead").innerHTML = '<tr><th scope="col">INPUT</th><th scope="col">MANDIRI</th><th scope="col">V</th></tr>';
    $("#ledgerCount").textContent = entries.length + " catatan hitungan";
    $("#ledgerRows").innerHTML = rows.length ? rows.map(({item,mandiriRunning,viviRunning}) => {
      const stamp = formatShortDate(item.date) + " · " + formatTime(item.createdAt);
      return '<tr>' +
        '<td><div class="flow-cell"><small>' + stamp + '</small><strong>Input</strong><b>' + signedMoney(item.inputAmount) + '</b></div></td>' +
        '<td><div class="flow-cell income-cell"><b>' + signedMoney(item.mandiriAmount) + '</b><small>Total: ' + money(mandiriRunning) + '</small></div></td>' +
        '<td><div class="flow-cell income-cell"><b>' + signedMoney(item.viviAmount) + '</b><small>Total: ' + money(viviRunning) + '</small></div></td>' +
        '</tr>';
    }).join("") : '<tr><td colspan="3" class="empty-row">Belum ada data V. Ketik +340 di Chat.</td></tr>';
  }
  function renderLedger() {
    if (isLivinSelected()) { $("#ledgerTable").classList.add("livin-table"); renderLivinLedger(); return; }
    $("#ledgerTable").classList.remove("livin-table");
    if (isViviSelected()) { renderViviLedger(); return; }
    $("#ledgerHead").innerHTML = '<tr><th scope="col">PEMASUKAN</th><th scope="col">PENGELUARAN</th><th scope="col">SISA UANG</th></tr>';
    const account = selectedAccount();
    if (!account) {
      $("#ledgerRows").innerHTML = '<tr><td colspan="3" class="empty-row">Belum ada rekening.</td></tr>';
      return;
    }
    const entries = [];
    data.transactions.forEach(tx => {
      if (tx.type === "income" && tx.accountId === account.id) entries.push({ tx, side: "income", movement: Number(tx.amount || 0), amount: Number(tx.amount || 0), label: tx.description || "Pemasukan" });
      else if (tx.type === "expense" && tx.accountId === account.id) entries.push({ tx, side: "expense", movement: -Number(tx.amount || 0), amount: Number(tx.amount || 0), label: tx.description || "Pengeluaran" });
      else if (tx.type === "transfer" && tx.fromAccountId === account.id) entries.push({ tx, side: "expense", movement: -Number(tx.amount || 0), amount: Number(tx.amount || 0), label: "Transfer ke " + accountName(tx.toAccountId) });
      else if (tx.type === "transfer" && tx.toAccountId === account.id) entries.push({ tx, side: "income", movement: Number(tx.amount || 0), amount: Number(tx.amount || 0), label: "Transfer dari " + accountName(tx.fromAccountId) });
      else if (tx.type === "investment_reset" && tx.accountId === account.id) {
        const delta = Number(tx.delta || 0);
        entries.push({ tx, side: delta < 0 ? "expense" : "income", movement: delta, amount: Math.abs(delta), label: "Penutupan periode · reset ke 0" });
      }
    });
    entries.sort((a, b) => (a.tx.date || "").localeCompare(b.tx.date || "") || (a.tx.createdAt || "").localeCompare(b.tx.createdAt || ""));
    let running = Number(account.openingBalance || 0);
    const calculated = entries.map(item => { running += item.movement; return { ...item, balance: running }; }).reverse();
    $("#ledgerCount").textContent = entries.length + " catatan";
    $("#ledgerRows").innerHTML = calculated.length ? calculated.map(item => {
      const tx = item.tx, dateTime = formatShortDate(tx.date) + " · " + formatTime(tx.createdAt), id = String(tx.id || "").slice(0, 8);
      const incomeCell = item.side === "income"
        ? '<div class="flow-cell income-cell"><small>' + dateTime + '</small><strong>' + escapeHtml(item.label) + '</strong><b>+' + money(item.amount) + '</b></div>' : '<span class="cell-dash">—</span>';
      const expenseCell = item.side === "expense"
        ? '<div class="flow-cell expense-cell"><small>' + dateTime + '</small><strong>' + escapeHtml(item.label) + '</strong><b>−' + money(item.amount) + '</b></div>' : '<span class="cell-dash">—</span>';
      return '<tr><td>' + incomeCell + '</td><td>' + expenseCell + '</td><td class="balance-cell"><strong>' + money(item.balance) + '</strong><small>ID ' + escapeHtml(id) + '</small></td></tr>';
    }).join("") : '<tr><td colspan="3" class="empty-row">Belum ada transaksi di rekening ini.</td></tr>';
  }
  function renderChat() {
    $("#chatMessages").innerHTML = (data.chatLog || []).map(item =>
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
    if (data.chatLog.length > 100) data.chatLog = data.chatLog.slice(-100);
  }
  function renderAll() { renderAccountTabs(); renderBankSummary(); renderInvestHistory(); renderSummary(); renderLedger(); renderChat(); renderScheduleStatus(); }
  function buildHelpText() {
    return [
      "Contoh perintah:",
      "bc +220  → pemasukan Rp220.000 ke BCA",
      "br -240  → pengeluaran Rp240.000 dari BRI",
      "in +220  → pemasukan Rp220.000 ke IN",
      "01/12 V +340  → catat hitungan V pada 1 Desember tahun berjalan.",
      "01/12/2026 L +200-500  → catat dua nilai L pada tanggal lengkap tersebut.",
      "Tanggal di depan perintah berlaku untuk seluruh nominal dalam pesan itu.",
      "bc +200-100-50  → tiga transaksi dicatat berurutan",
      "V +340 untuk menghitung Mandiri +455 dan V +230. Ketik V saja untuk memilih mode.",
      "Rumus V: nominal × 69; Mandiri = 3% hasil dikurangi 250 (dibulatkan ke atas ke kelipatan 5); V = 1% hasil (dibulatkan ke bawah ke kelipatan 5).",
      "Reset V hanya menghapus catatan hitungan V; rekening bank tidak berubah.",
      "L +200+500-800 untuk menyimpan catatan. Ketik L saja untuk memilih mode.",
      "Setiap angka L disimpan berdampingan; footer menjumlahkan rentang tanggal yang dipilih.",
      "Filter kalender L memakai tanggal awal dan akhir. Reset L hanya menghapus catatan L.",
      "bc in -500  → pindahkan Rp500.000 dari BCA ke IN",
      "bc in +500  → pindahkan Rp500.000 dari IN ke BCA",
      "br in -500  → pindahkan Rp500.000 dari BRI ke IN",
      "br bc -500  → pindahkan Rp500.000 dari BRI ke BCA",
      "bc br +500  → pindahkan Rp500.000 dari BRI ke BCA",
      "Format dua rekening: minus = rekening pertama mengirim; plus = rekening kedua mengirim.",
      "pemasukan Gaji BCA +220",
      "pengeluaran Makan BRI -50",
      "transfer BCA ke BRI 300",
      "saldo BCA  |  saldo awal BCA 2500  |  laporan  |  arsip",
      "rekening tambah Jago bank 0",
      "rekening ubah BCA Pribadi menjadi BCA Utama",
      "koreksi transaksi terakhir nominal 250",
      "koreksi transaksi [ID] keterangan Belanja",
      "koreksi transaksi [ID] rekening BRI",
      "koreksi transaksi [ID] tanggal 2026-12-08",
      "hapus transaksi terakhir",
      "Nominal 220 berarti Rp220.000. Format 220.000 juga berarti Rp220.000."
    ].join("\n");
  }
  function transactionDescription(text, accountMentions, type) {
    let label = String(text || "").replace(/^(pemasukan|pemasuka|pemasukkan|pengeluaran|keluar|income|expense|masuk|belanja|bayar)\s*/i, "");
    label = label.replace(/\b(rek|rekening|via|dari|ke|untuk)\b/gi, " ");
    accountMentions.forEach(item => {
      const escaped = escapeRegExp(item.alias);
      label = label.replace(new RegExp("(^|[^a-z0-9])" + escaped + "(?=$|[^a-z0-9])", "ig"), " ");
    });
    label = label.replace(/\s+/g, " ").trim().replace(/^[·:,-]+|[·:,-]+$/g, "").trim();
    if (!label) return type === "income" ? "Pemasukan" : "Pengeluaran";
    return label.charAt(0).toLocaleUpperCase("id-ID") + label.slice(1);
  }
  function findTransaction(targetText) {
    const candidates = data.transactions.filter(tx => ["income", "expense"].includes(tx.type)).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    const target = normalizeText(targetText);
    if (target === "terakhir" || target === "last") return candidates[0];
    return candidates.find(tx => tx.id === target || String(tx.id).startsWith(target));
  }
  async function runChatCommand(rawInput) {
    let raw = String(rawInput || "").trim();
    if (!raw) return "Tulis perintah terlebih dahulu.";
    let dateOverride = null;
    const datePrefix = raw.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s+(.+)$/);
    if (datePrefix) {
      const day = Number(datePrefix[1]), month = Number(datePrefix[2]);
      const year = datePrefix[3] ? Number(datePrefix[3]) : Number(today().slice(0, 4));
      const check = new Date(Date.UTC(year, month - 1, day));
      if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
        return "Tanggal tidak valid. Gunakan DD/MM atau DD/MM/YYYY, contoh 01/12 V +340.";
      }
      dateOverride = year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
      raw = datePrefix[4].trim();
    }
    const dateNote = dateOverride ? " Tanggal: " + formatDate(dateOverride) + "." : "";
    const normalized = normalizeText(raw);
    const amountMatch = raw.match(/([+-]?\s*\d[\d.,]*)\s*$/);
    const signedAmount = amountMatch ? parseCommandAmount(amountMatch[1].replace(/\s/g, "")) : null;
    const textWithoutAmount = amountMatch ? raw.slice(0, amountMatch.index).trim() : raw;
    const lowerWithoutAmount = normalizeText(textWithoutAmount);

    if (/^(bantuan|help|command|perintah|halo|hai)$/.test(normalized)) return buildHelpText();
    if (/^(l|livin)$/.test(normalized)) {
      data.ui.selectedAccountId = "special:livin";
      await persist(); renderAll();
      return "Mode L dipilih. Ketik +200-500 untuk mencatat angka.";
    }
    if (/^(v|vivi)$/.test(normalized)) {
      data.ui.selectedAccountId = "special:vivi";
      await persist(); renderAll();
      return "Mode V dipilih. Ketik +340 untuk menghitung.";
    }
    if (/^(saldo awal|koreksi saldo awal)\s+/.test(normalized)) {
      if (signedAmount === null || signedAmount < 0) return "Format saldo awal: saldo awal BCA 2500 (berarti Rp2.500.000).";
      const mentions = findAccountMentions(textWithoutAmount);
      if (!mentions.length) return "Rekening tidak ditemukan. Contoh: saldo awal BCA 2500";
      const account = mentions[0].account;
      account.openingBalance = Math.abs(signedAmount);
      if (account.type === "investment") account.periodOpeningBalance = accountBalance(account.id);
      await persist(); renderAll();
      return "Saldo awal " + displayAccountName(account) + " diatur menjadi " + money(account.openingBalance) + ".";
    }
    if (/^(saldo|cek saldo|daftar rekening)(\s|$)|^rekening\s*$/.test(normalized)) {
      const mentions = findAccountMentions(textWithoutAmount);
      if (mentions.length) return displayAccountName(mentions[0].account) + ": " + money(accountBalance(mentions[0].account.id));
      return "Saldo rekening:\n" + data.accounts.map(account => displayAccountName(account) + ": " + money(accountBalance(account.id))).join("\n") +
        "\nTOTAL: " + money(data.accounts.reduce((sum, account) => sum + accountBalance(account.id), 0));
    }
    if (/^(laporan|ringkasan|rekap)(\s|$)/.test(normalized)) {
      const month = currentMonth(), rows = data.transactions.filter(tx => tx.date && tx.date.startsWith(month));
      const inc = rows.filter(tx => tx.type === "income").reduce((sum, tx) => sum + tx.amount, 0);
      const exp = rows.filter(tx => tx.type === "expense").reduce((sum, tx) => sum + tx.amount, 0);
      return "Laporan " + month + "\nPemasukan: " + money(inc) + "\nPengeluaran: " + money(exp) +
        "\nSelisih: " + money(inc - exp) + "\nSaldo semua rekening: " + money(data.accounts.reduce((sum, account) => sum + accountBalance(account.id), 0));
    }
    if (/^(arsip|laporan lama|riwayat pembukuan)$/.test(normalized)) {
      const snapshots = [...(data.bookkeeping?.snapshots || [])].sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor)).slice(0, 10);
      return snapshots.length ? "Arsip pembukuan:\n" + snapshots.map(item => formatDate(item.date) + " · saldo " + money(item.totalBalance)).join("\n") :
        "Belum ada arsip. Penutupan berikutnya Senin atau Kamis pukul 23.30 WIB.";
    }

    const accountAdd = raw.match(/^rekening\s+(?:tambah|buat|baru)\s+(.+)$/i);
    if (accountAdd) {
      let tail = accountAdd[1].trim(), opening = 0;
      const addAmount = tail.match(/([+-]?\d[\d.,]*)\s*$/);
      if (addAmount) { opening = parseCommandAmount(addAmount[1]); tail = tail.slice(0, addAmount.index).trim(); }
      const typeMatch = tail.match(/\s+(bank|tunai|cash|ewallet|e-wallet|dompet|tabungan|savings|invest|investment|investasi)$/i);
      let type = "other";
      if (typeMatch) {
        const typeWord = normalizeText(typeMatch[1]);
        type = ["invest", "investment", "investasi"].includes(typeWord) ? "investment" : typeWord === "bank" ? "bank" :
          ["tunai", "cash", "dompet"].includes(typeWord) ? "cash" : ["ewallet", "e-wallet"].includes(typeWord) ? "ewallet" :
          ["tabungan", "savings"].includes(typeWord) ? "savings" : "other";
        tail = tail.slice(0, typeMatch.index).trim();
      }
      const name = tail.trim();
      if (!name) return "Nama rekening belum disebut. Contoh: rekening tambah Jago bank 0";
      if (data.accounts.some(account => normalizeText(account.name) === normalizeText(name))) return "Rekening " + name + " sudah ada.";
      const account = { id: makeId(), name, type, openingBalance: Math.max(0, Number(opening || 0)), createdAt: new Date().toISOString() };
      if (type === "investment") { account.periodStartAt = new Date().toISOString(); account.periodOpeningBalance = account.openingBalance; account.periodNumber = 1; }
      data.accounts.push(account);
      data.ui.selectedAccountId = account.id;
      await persist(); renderAll();
      return "Rekening " + name + " dibuat dan dipilih.";
    }
    if (/^rekening\s+ubah\s+/.test(normalized)) {
      const body = textWithoutAmount.replace(/^rekening\s+ubah\s+/i, "");
      const rename = body.match(/^(.+?)\s+(?:menjadi|jadi|nama)\s+(.+)$/i);
      if (!rename) return "Format: rekening ubah BCA Pribadi menjadi BCA Utama";
      const oldName = normalizeText(rename[1]), nextName = rename[2].trim();
      const account = data.accounts.find(row => normalizeText(row.name) === oldName || accountAliases(row).includes(oldName));
      if (!account) return "Rekening lama tidak ditemukan.";
      if (data.accounts.some(row => row.id !== account.id && normalizeText(row.name) === normalizeText(nextName))) return "Nama rekening baru sudah dipakai.";
      const previous = account.name; account.name = nextName;
      await persist(); renderAll();
      return "Nama rekening " + previous + " diubah menjadi " + nextName + ".";
    }

    const dateCorrection = raw.match(/^(?:koreksi|ubah|edit)\s+transaksi\s+(.+?)\s+tanggal\s+(\d{4}-\d{2}-\d{2})$/i);
    if (dateCorrection) {
      const [dateYear, dateMonth, dateDay] = dateCorrection[2].split("-").map(Number);
      const parsed = new Date(dateYear, dateMonth - 1, dateDay);
      if (parsed.getFullYear() !== dateYear || parsed.getMonth() !== dateMonth - 1 || parsed.getDate() !== dateDay) return "Tanggal harus valid dengan format YYYY-MM-DD.";
      const target = findTransaction(dateCorrection[1]);
      if (!target) return "Transaksi tidak ditemukan.";
      target.date = dateCorrection[2]; target.updatedAt = new Date().toISOString();
      await persist(); renderAll();
      return "Tanggal transaksi " + target.id.slice(0, 8) + " diubah menjadi " + formatDate(target.date) + ".";
    }
    if (/^(koreksi|ubah|edit)\s+transaksi\s+/.test(normalized)) {
      const tail = lowerWithoutAmount.replace(/^(koreksi|ubah|edit)\s+transaksi\s+/, "");
      const parts = tail.match(/^(.+?)\s+(nominal|keterangan|rekening)\s*(.*)$/);
      if (!parts) return "Format koreksi: koreksi transaksi terakhir nominal 250, keterangan Belanja, atau rekening BRI.";
      const target = findTransaction(parts[1].trim());
      if (!target) return "Transaksi tidak ditemukan. Gunakan ID singkat yang tampil di kolom saldo.";
      const field = parts[2], value = parts[3].trim();
      let result = "";
      if (field === "nominal") {
        if (signedAmount === null || signedAmount <= 0) return "Nominal koreksi tidak valid.";
        const old = target.amount; target.amount = Math.abs(signedAmount);
        result = "Nominal " + money(old) + " menjadi " + money(target.amount) + ".";
      } else if (field === "keterangan") {
        if (!value) return "Keterangan baru belum disebut.";
        target.description = textWithoutAmount.replace(/^.*?\s+keterangan\s+/i, "").trim();
        result = "Keterangan transaksi diperbarui.";
      } else if (field === "rekening") {
        const mentions = findAccountMentions(value);
        if (!mentions.length) return "Rekening baru tidak ditemukan.";
        target.accountId = mentions[0].account.id;
        result = "Transaksi dipindahkan ke rekening " + displayAccountName(mentions[0].account) + ".";
      }
      target.updatedAt = new Date().toISOString();
      await persist(); renderAll();
      return "Transaksi " + target.id.slice(0, 8) + " dikoreksi. " + result;
    }
    if (/^(hapus|batalkan|delete)\s+transaksi\s+/.test(normalized)) {
      const targetText = normalized.replace(/^(hapus|batalkan|delete)\s+transaksi\s+/, "").trim();
      const target = findTransaction(targetText);
      if (!target) return "Transaksi tidak ditemukan.";
      data.transactions = data.transactions.filter(tx => tx.id !== target.id);
      await persist(); renderAll();
      return "Transaksi " + target.id.slice(0, 8) + " (" + target.description + ") dihapus.";
    }
    if (/^transfer\s+/.test(normalized)) {
      if (signedAmount === null || signedAmount === 0) return "Format transfer: transfer BCA ke BRI 300";
      const mentions = findAccountMentions(textWithoutAmount);
      if (mentions.length < 2 || mentions[0].account.id === mentions[1].account.id) return "Sebutkan dua rekening berbeda. Contoh: transfer BCA ke BRI 300";
      const from = mentions[0].account, to = mentions[1].account, amount = Math.abs(signedAmount);
      const available = accountBalance(from.id);
      if (available < amount) return "Saldo " + displayAccountName(from) + " tidak cukup untuk transfer " + money(amount) + ". Saldo tersedia: " + money(available) + ". Tidak ada transaksi yang dicatat.";
      const timestamp = new Date(commandTimestamp(dateOverride));
      data.transactions.push({
        id: makeId(), type: "transfer", description: "Transfer " + displayAccountName(from) + " ke " + displayAccountName(to),
        amount, date: jakartaDateKey(timestamp), fromAccountId: from.id, toAccountId: to.id,
        createdAt: timestamp.toISOString(), note: "Transfer internal; tidak dihitung sebagai pemasukan atau pengeluaran baru."
      });
      await persist(); renderAll();
      return "Transfer " + money(amount) + " dari " + displayAccountName(from) + " ke " + displayAccountName(to) + " dicatat. Saldo " + displayAccountName(from) + ": " + money(accountBalance(from.id)) + "; saldo " + displayAccountName(to) + ": " + money(accountBalance(to.id)) + "." + dateNote;
    }

    const pairSequence = parseSignedAmountSequence(raw);
    const pairText = stripSignedAmountSequence(raw, pairSequence);
    const pairMentions = findAccountMentions(pairText);
    if (pairMentions.length >= 2 && pairSequence.length) {
      const first = pairMentions[0].account;
      const second = pairMentions[1].account;
      if (first.id === second.id) return "Pilih dua rekening yang berbeda.";
      const simulated = new Map([[first.id, accountBalance(first.id)], [second.id, accountBalance(second.id)]]);
      const planned = [];
      for (const item of pairSequence) {
        const from = item.amount < 0 ? first : second;
        const to = item.amount < 0 ? second : first;
        const amount = Math.abs(item.amount);
        const available = simulated.has(from.id) ? simulated.get(from.id) : accountBalance(from.id);
        if (available < amount) {
          return "Saldo " + displayAccountName(from) + " tidak cukup untuk memindahkan " + money(amount) +
            ". Saldo tersedia: " + money(available) + ". Tidak ada transaksi yang dicatat.";
        }
        simulated.set(from.id, available - amount);
        simulated.set(to.id, (simulated.has(to.id) ? simulated.get(to.id) : accountBalance(to.id)) + amount);
        planned.push({ from, to, amount });
      }
      const baseTime = commandTimestamp(dateOverride);
      const created = planned.map((item, index) => {
        const timestamp = new Date(baseTime + index);
        const tx = {
          id: makeId(), type: "transfer",
          description: "Pindah dana " + displayAccountName(item.from) + " → " + displayAccountName(item.to),
          amount: item.amount, date: jakartaDateKey(timestamp),
          fromAccountId: item.from.id, toAccountId: item.to.id,
          createdAt: timestamp.toISOString(), note: "Transfer internal; bukan pemasukan atau pengeluaran baru."
        };
        data.transactions.push(tx);
        return tx;
      });
      await persist(); renderAll();
      const total = planned.reduce((sum, item) => sum + item.amount, 0);
      const directionList = [...new Set(planned.map(item => displayAccountName(item.from) + " → " + displayAccountName(item.to)))].join("; ");
      return created.length + " perpindahan dana dicatat: " + directionList +
        ". Total dipindahkan: " + money(total) + ". Saldo " + displayAccountName(first) + ": " + money(accountBalance(first.id)) +
        "; saldo " + displayAccountName(second) + ": " + money(accountBalance(second.id)) + "." + dateNote;
    }

    const sequence = parseSignedAmountSequence(raw);
    const sequenceLabel = stripSignedAmountSequence(raw, sequence);
    const explicitVivi = /^(?:vivi|v)$/i.test(sequenceLabel);
    const explicitLivin = /^(?:livin|l)$/i.test(sequenceLabel);
    if (sequence.length && (explicitLivin || (!explicitVivi && isLivinSelected()))) {
      if (sequenceLabel && !explicitLivin) return "Saat mode Livin, masukkan angka bertanda saja, misalnya +200+500-800.";
      const baseTime = commandTimestamp(dateOverride);
      const created = sequence.map((item,index) => {
        const timestamp = new Date(baseTime + index);
        const entry = {
          id: makeId(), amount: item.amount,
          date: jakartaDateKey(timestamp), createdAt: timestamp.toISOString()
        };
        data.livinEntries ||= [];
        data.livinEntries.push(entry);
        return entry;
      });
      await persist(); renderAll();
      const total = created.reduce((sum,item) => sum + Number(item.amount || 0),0);
      return created.length + " catatan L disimpan: " + created.map(item => signedMoney(item.amount)).join(", ") +
        ". Total rangkaian: " + signedMoney(total) + "." + dateNote;
    }
    if (sequence.length && (explicitVivi || (!explicitLivin && isViviSelected()))) {
      if (sequenceLabel && !explicitVivi) return "Saat mode Vivi, masukkan nominal saja, misalnya +340 atau +340+200.";
      if (sequence.some(item => item.amount < 0)) return "Input V harus menggunakan nominal positif, misalnya +340. Gunakan Reset V untuk mengosongkan catatan.";
      const baseTime = commandTimestamp(dateOverride);
      const created = sequence.map((item, index) => {
        const calculated = calculateViviAmounts(item.amount);
        const timestamp = new Date(baseTime + index);
        const entry = {
          id: makeId(), inputAmount: item.amount,
          mandiriAmount: calculated.mandiriAmount, viviAmount: calculated.viviAmount,
          multiplied: calculated.multiplied,
          date: jakartaDateKey(timestamp), createdAt: timestamp.toISOString()
        };
        data.viviEntries ||= [];
        data.viviEntries.push(entry);
        return entry;
      });
      await persist(); renderAll();
      return created.map(item => "Input " + signedMoney(item.inputAmount) +
        " → Mandiri " + signedMoney(item.mandiriAmount) + " · V " + signedMoney(item.viviAmount)).join("\n") +
        "\n" + created.length + " hitungan disimpan di catatan V. Rekening bank tidak berubah." + dateNote;
    }
    if (!sequence.length) return "Perintah belum dikenali. Gunakan contoh bc +200-100 atau ketik bantuan.";
    const mentions = findAccountMentions(stripSignedAmountSequence(raw, sequence));
    const account = mentions.length ? mentions[0].account : selectedAccount();
    if (!account) return "Pilih rekening terlebih dahulu.";
    const descriptionText = stripSignedAmountSequence(raw, sequence);
    const descriptionMentions = findAccountMentions(descriptionText);
    const description = transactionDescription(descriptionText, descriptionMentions, "income");
    const baseTime = commandTimestamp(dateOverride);
    const createdTransactions = sequence.map((item, index) => {
      const type = item.amount > 0 ? "income" : "expense";
      const amount = Math.abs(item.amount);
      const tx = {
        id: makeId(), type, description: description === "Pemasukan" ? (type === "income" ? "Pemasukan" : "Pengeluaran") : description,
        amount, date: jakartaDateKey(new Date(baseTime + index)), accountId: account.id,
        createdAt: new Date(baseTime + index).toISOString()
      };
      data.transactions.push(tx);
      return tx;
    });
    await persist(); renderAll();
    const net = sequence.reduce((sum, item) => sum + item.amount, 0);
    return createdTransactions.length + " transaksi dicatat ke " + displayAccountName(account) + ". Perubahan bersih: " +
      (net >= 0 ? "+" : "−") + money(Math.abs(net)) + ". Sisa saldo: " + money(accountBalance(account.id)) + "." + dateNote;

  }

  async function submitChat(raw) {
    const message = String(raw || "").trim();
    if (!message) return;
    $("#chatInput").value = "";
    saveChatMessage("user", message); renderChat(); await persist();
    try { saveChatMessage("assistant", await runChatCommand(message)); }
    catch (error) { console.error(error); saveChatMessage("assistant", "Perintah gagal diproses. Periksa format lalu coba kembali."); }
    await persist(); renderAll(); $("#chatInput").focus();
  }

  function exportData() {
    const backup = { app: "E-Money", schemaVersion: 4, exportedAt: new Date().toISOString(), data: {
      accounts: data.accounts, transactions: data.transactions, viviEntries: data.viviEntries || [], livinEntries: data.livinEntries || [], chatLog: data.chatLog || [], ui: data.ui || {}, bookkeeping: data.bookkeeping || { snapshots: [] }
    } };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = "e-money-backup-" + today() + ".json"; link.click(); URL.revokeObjectURL(url);
  }
  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "id" }); };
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
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Penyimpanan dibatalkan."));
    });
  }
  function toast(message) {
    const el = document.createElement("div"); el.className = "toast"; el.textContent = message;
    $("#toastRegion").append(el); setTimeout(() => el.remove(), 2800);
  }
  function bindEvents() {
    document.addEventListener("click", event => {
      const viewButton = event.target.closest("[data-mobile-view]");
      if (viewButton) {
        setMobileView(viewButton.dataset.mobileView);
        return;
      }
      const account = event.target.closest("[data-account]");
      if (!account) return;
      data.ui.selectedAccountId = account.dataset.account;
      persist().then(renderAll);
    });
    $("#resetVivi").addEventListener("click", async () => {
      if (!(data.viviEntries || []).length) return;
      if (!window.confirm("Reset semua catatan V? Rekening bank dan transaksi lain tidak berubah.")) return;
      data.viviEntries = [];
      await persist();
      renderAll();
      toast("Catatan V sudah direset. Rekening bank tidak berubah.");
    });
    $("#resetLivin").addEventListener("click", async () => {
      if (!(data.livinEntries || []).length) return;
      if (!window.confirm("Reset semua catatan L? Data rekening dan catatan V tidak berubah.")) return;
      data.livinEntries = [];
      await persist();
      renderAll();
      toast("Semua catatan L sudah direset.");
    });
    $("#livinDateFrom").addEventListener("change", async event => {
      data.ui.livinDateFrom = event.target.value || defaultLivinFromDate();
      if (data.ui.livinDateTo < data.ui.livinDateFrom) data.ui.livinDateTo = data.ui.livinDateFrom;
      await persist(); renderAll();
    });
    $("#livinDateTo").addEventListener("change", async event => {
      data.ui.livinDateTo = event.target.value || today();
      if (data.ui.livinDateTo < data.ui.livinDateFrom) data.ui.livinDateFrom = data.ui.livinDateTo;
      await persist(); renderAll();
    });
    $("#chatForm").addEventListener("submit", event => { event.preventDefault(); submitChat($("#chatInput").value); });
    $("#clearChat").addEventListener("click", async () => {
      data.chatLog = [];
      saveChatMessage("assistant", "Riwayat chat dibersihkan. Catatan transaksi dan saldo tetap tersimpan.");
      await persist(); renderChat();
    });
    $("#exportBackup").addEventListener("click", () => { exportData(); toast("Backup JSON dibuat."); });
    $("#chatInput").addEventListener("focus", () => {
      setMobileView("chat");
      syncVisibleViewport();
    });
    $("#chatInput").addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); $("#chatForm").requestSubmit(); }
    });
  }
  function syncVisibleViewport() {
    const viewport = window.visualViewport;
    const height = viewport ? viewport.height : window.innerHeight;
    const offsetTop = viewport ? viewport.offsetTop : 0;
    document.documentElement.style.setProperty("--app-visible-height", Math.round(height) + "px");
    document.documentElement.style.setProperty("--app-visible-top", Math.round(offsetTop) + "px");
    const fullHeight = Math.max(window.innerHeight || 0, window.screen?.height || 0);
    const chatInputFocused = document.activeElement === $("#chatInput");
    const keyboardOpen = window.innerWidth <= 760 && chatInputFocused && fullHeight - height > 120;
    document.documentElement.classList.toggle("keyboard-open", keyboardOpen);
  }
  async function init() {
    setMobileView("report");
    syncVisibleViewport();
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", syncVisibleViewport);
      window.visualViewport.addEventListener("scroll", syncVisibleViewport);
    }
    window.addEventListener("resize", syncVisibleViewport);
    const historyDetails = $("#investHistoryDetails");
    if (historyDetails) historyDetails.open = window.innerWidth > 760;
    $("#todayLabel").textContent = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date());
    try {
      if (!("indexedDB" in window)) throw new Error("Browser ini tidak mendukung penyimpanan lokal.");
      await openDatabase(); data = await readState();
      if (!data) data = structuredClone(DEFAULT_DATA);
      data.accounts ||= structuredClone(DEFAULT_DATA.accounts);
      data.transactions ||= []; data.chatLog ||= []; data.viviEntries ||= []; data.livinEntries ||= [];
      data.ui ||= { selectedAccountId: "acc_bca" };
      data.bookkeeping ||= { lastCheckedAt: new Date().toISOString(), snapshots: [] };
      data.bookkeeping.snapshots ||= [];
      if (data.accounts.length === 1 && data.accounts[0].name === "Tunai" && !data.transactions.length && !data.accounts[0].openingBalance) {
        data.accounts[0].name = "BCA Pribadi"; data.accounts[0].type = "bank"; data.accounts[0].id = "acc_bca";
      }
      const ensureAccount = (id, name, type) => {
        if (!data.accounts.some(account => account.id === id || normalizeText(account.name) === normalizeText(name))) {
          const createdAt = new Date().toISOString();
          const account = { id, name, type, openingBalance: 0, createdAt };
          if (type === "investment") { account.periodStartAt = createdAt; account.periodOpeningBalance = 0; account.periodNumber = 1; }
          data.accounts.push(account);
        }
      };
      if (data.accounts.some(account => account.id === "acc_bca")) {
        ensureAccount("acc_bri", "BRI", "bank"); ensureAccount("acc_invest", "Invest", "investment");
      }
      data.accounts.forEach(account => {
        if (account.type === "investment" && !account.periodStartAt) {
          account.periodStartAt = account.createdAt || new Date().toISOString();
          account.periodOpeningBalance = Number(account.openingBalance || 0); account.periodNumber = account.periodNumber || 1;
        }
      });
      cleanOldPiutangData();
      await persist();
      await processBookkeepingSchedule();
      await initializeInvestmentResetModel();
      await persist();
      bindEvents();
      renderAll();
      if (!data.chatLog.length) {
        saveChatMessage("assistant", "Pilih BCA, BRI, atau IN untuk melihat laporan. Gunakan V untuk hitungan dan L untuk catatan.");
        await persist(); renderChat();
      }
      window.setInterval(() => processBookkeepingSchedule().catch(error => console.error(error)), 30000);
    } catch (error) {
      console.error(error);
      document.body.innerHTML = '<main class="fatal-error"><h1>E-Money tidak dapat membuka penyimpanan</h1><p>' + escapeHtml(error.message) + '</p><p>Buka aplikasi melalui HTTPS dan pastikan penyimpanan browser diizinkan.</p></main>';
    }
  }
  init();
})();