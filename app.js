(() => {
  "use strict";
  const DB_NAME = "e-money-personal", DB_VERSION = 1, STORE = "appState";
  const DEFAULT_DATA = {
    id: "main",
    accounts: [
      { id: "acc_invest", name: "Invest", type: "investment", openingBalance: 0, createdAt: new Date().toISOString(), periodStartAt: new Date().toISOString(), periodOpeningBalance: 0, periodNumber: 1 }
    ],
    transactions: [], chatLog: [], viviEntries: [], livinEntries: [], ui: { selectedAccountId: "acc_invest" },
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
    if (!account) return "Rekaman lama";
    if (account.id === "acc_bca" || normalizeText(account.name) === "bca pribadi") return "BCA";
    if (account.id === "acc_bri" || normalizeText(account.name) === "bri") return "BRI";
    if (account.type === "investment" || /invest/i.test(account.name)) return "IN";
    return account.name;
  };
  const accountName = id => displayAccountName(
    data.accounts.find(account => account.id === id) ||
    data.archivedData?.accounts?.find(account => account.id === id)
  );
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
  function cleanLegacyBorrowingData() {
    data.bookkeeping ||= { lastCheckedAt: new Date().toISOString(), snapshots: [] };
    data.bookkeeping.snapshots ||= [];
    if (data.bookkeeping.legacyBorrowingCleanupV2) return;
    const keepTransaction = tx => !["loan","loan_payment"].includes(tx.type) && !tx.receivableId && !tx.paymentId;
    data.transactions = (data.transactions || []).filter(keepTransaction);
    data.transactions.forEach(tx => { delete tx.category; delete tx.receivableId; delete tx.paymentId; });
    delete data.receivables; delete data.categories; delete data.bookkeeping.totalOutstandingReceivables;
    data.chatLog = (data.chatLog || []).filter(item => !/piutang|pinjam|peminjam|cicilan|pembayaran piutang|kategori|category/i.test(item.text || ""));
    data.bookkeeping.snapshots.forEach(snapshot => {
      delete snapshot.totalOutstandingReceivables;
      (snapshot.investmentReports || []).forEach(report => {
        report.transactions = (report.transactions || []).filter(keepTransaction);
        report.transactions.forEach(tx => { delete tx.category; delete tx.receivableId; delete tx.paymentId; });
      });
    });
    data.bookkeeping.legacyBorrowingCleanupV2 = true;
  }

  function migrateToRecordingOnly() {
    data.archivedData ||= {};
    data.archivedData.accounts ||= [];
    data.archivedData.transactions ||= [];
    data.archivedData.chatLog ||= [];
    if (data.recordingOnlyModel === 1) return;
    const previousAccounts = data.accounts || [];
    const investmentAccounts = previousAccounts.filter(account => account.type === "investment" || /invest/i.test(normalizeText(account.name)));
    const primary = investmentAccounts.find(account => account.id === "acc_invest") || investmentAccounts[0] || {
      id:"acc_invest",name:"Invest",type:"investment",openingBalance:0,createdAt:new Date().toISOString(),
      periodStartAt:new Date().toISOString(),periodOpeningBalance:0,periodNumber:1
    };
    const mergeById = (target,incoming) => {
      const ids = new Set(target.map(item=>item.id));
      incoming.forEach(item=>{if(!ids.has(item.id)){target.push(item);ids.add(item.id);}});
    };
    mergeById(data.archivedData.accounts,previousAccounts.filter(account=>account.id!==primary.id));
    const keptTransactions=[],archivedTransactions=[];
    (data.transactions||[]).forEach(tx=>{
      const belongsToIN=tx.accountId===primary.id||tx.fromAccountId===primary.id||tx.toAccountId===primary.id;
      (belongsToIN?keptTransactions:archivedTransactions).push(tx);
    });
    mergeById(data.archivedData.transactions,archivedTransactions);
    data.accounts=[primary];data.transactions=keptTransactions;
    if((data.chatLog||[]).length){data.archivedData.chatLog.push(...data.chatLog);data.chatLog=[];}
    data.ui||={};
    if(!["special:vivi","special:livin",primary.id].includes(data.ui.selectedAccountId))data.ui.selectedAccountId=primary.id;
    if(!data.ui.selectedAccountId)data.ui.selectedAccountId=primary.id;
    data.recordingOnlyModel=1;
  }
  function recordDate(item) {
    if(item?.date&&/^\d{4}-\d{2}-\d{2}$/.test(item.date))return item.date;
    if(item?.createdAt){const stamp=new Date(item.createdAt);if(!Number.isNaN(stamp.getTime()))return jakartaDateKey(stamp);}
    return "";
  }
  function allRecordedDates() {
    return [...(data.transactions||[]).map(recordDate),...(data.viviEntries||[]).map(recordDate),
      ...(data.livinEntries||[]).map(recordDate),...(data.bookkeeping?.snapshots||[]).map(recordDate)].filter(Boolean).sort();
  }
  function defaultRangeFromDate(){const dates=allRecordedDates();return dates[0]||today().slice(0,7)+"-01";}
  function defaultRangeToDate(){const dates=allRecordedDates();return dates.length&&dates[dates.length-1]>today()?dates[dates.length-1]:today();}
  function getDateRange(){
    data.ui||={};data.ui.rangeDateFrom||=defaultRangeFromDate();data.ui.rangeDateTo||=defaultRangeToDate();
    if(data.ui.rangeDateFrom>data.ui.rangeDateTo){const swap=data.ui.rangeDateFrom;data.ui.rangeDateFrom=data.ui.rangeDateTo;data.ui.rangeDateTo=swap;}
    return {from:data.ui.rangeDateFrom,to:data.ui.rangeDateTo};
  }
  function syncDateRangeInputs(){
    const range=getDateRange(),from=$("#rangeDateFrom"),to=$("#rangeDateTo");
    if(from&&from.value!==range.from)from.value=range.from;
    if(to&&to.value!==range.to)to.value=range.to;
  }
  function inSelectedDateRange(date){const range=getDateRange();return !!date&&date>=range.from&&date<=range.to;}
  function filteredEntries(entries){
    return (entries||[]).filter(item=>inSelectedDateRange(recordDate(item)))
      .sort((a,b)=>recordDate(a).localeCompare(recordDate(b))||(a.createdAt||"").localeCompare(b.createdAt||""));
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
  function renderInvestHistory() {
    const range=getDateRange();
    const rows=[...(data.bookkeeping?.snapshots||[])].filter(snapshot=>recordDate(snapshot)>=range.from&&recordDate(snapshot)<=range.to)
      .sort((a,b)=>(b.scheduledFor||"").localeCompare(a.scheduledFor||""))
      .flatMap(snapshot=>(snapshot.investmentReports||[]).filter(report=>!data.accounts[0]||report.accountId===data.accounts[0].id).map(report=>({snapshot,report})));
    $("#investArchiveSummary").innerHTML=rows.length?rows.map(({snapshot,report})=>{
      const incoming=Number(report.totalIn??(report.income||0)+(report.transferIn||0));
      const outgoing=Number(report.totalOut??(report.expense||0)+(report.transferOut||0));
      const label=snapshot.kind==="migration"?"Saldo sebelum reset":"Tutup "+formatDate(snapshot.date);
      return '<article class="history-item"><div class="history-item-head"><strong>'+escapeHtml(label)+'</strong><small>'+
        formatDate(snapshot.date)+' · '+formatTime(snapshot.scheduledFor||snapshot.createdAt)+'</small></div>'+
        '<div class="history-values"><span>Masuk <b>'+signedMoney(incoming)+'</b></span><span>Keluar <b>'+signedMoney(-outgoing)+'</b></span>'+
        '<span>Sisa <b>'+signedMoney(report.closingBalance)+'</b></span></div></article>';
    }).join(""):'<p class="history-empty">Belum ada arsip IN pada rentang tanggal ini.</p>';
  }
  function setRangeFooter(labels,values){for(let i=0;i<3;i++){ $("#rangeSummaryLabel"+(i+1)).textContent=labels[i];$("#rangeSummaryValue"+(i+1)).textContent=values[i];}}
  function getInvestmentLedgerRows(account){
    if(!account)return [];
    const entries=[];
    data.transactions.forEach(tx=>{
      const date=recordDate(tx);
      if(tx.type==="income"&&tx.accountId===account.id)entries.push({tx,date,side:"income",movement:Number(tx.amount||0),amount:Number(tx.amount||0),label:tx.description||"Pemasukan"});
      else if(tx.type==="expense"&&tx.accountId===account.id)entries.push({tx,date,side:"expense",movement:-Number(tx.amount||0),amount:Number(tx.amount||0),label:tx.description||"Pengeluaran"});
      else if(tx.type==="transfer"&&tx.fromAccountId===account.id)entries.push({tx,date,side:"expense",movement:-Number(tx.amount||0),amount:Number(tx.amount||0),label:"Transfer ke "+accountName(tx.toAccountId)});
      else if(tx.type==="transfer"&&tx.toAccountId===account.id)entries.push({tx,date,side:"income",movement:Number(tx.amount||0),amount:Number(tx.amount||0),label:"Transfer dari "+accountName(tx.fromAccountId)});
      else if(tx.type==="investment_reset"&&tx.accountId===account.id){const delta=Number(tx.delta||0);entries.push({tx,date,side:delta<0?"expense":"income",movement:delta,amount:Math.abs(delta),label:"Penutupan periode · reset ke 0"});}
    });
    entries.sort((a,b)=>a.date.localeCompare(b.date)||(a.tx.createdAt||"").localeCompare(b.tx.createdAt||""));
    let running=Number(account.openingBalance||0);return entries.map(item=>{running+=item.movement;return {...item,balance:running};});
  }
  function renderSummary(){
    syncDateRangeInputs();const range=getDateRange(),rangeLabel=formatShortDate(range.from)+" – "+formatShortDate(range.to);
    const resetVivi=$("#resetVivi"),resetLivin=$("#resetLivin");
    if(isLivinSelected()){
      const entries=filteredEntries(data.livinEntries),incoming=entries.filter(x=>Number(x.amount||0)>0).reduce((s,x)=>s+Number(x.amount||0),0);
      const outgoing=entries.filter(x=>Number(x.amount||0)<0).reduce((s,x)=>s+Math.abs(Number(x.amount||0)),0),net=incoming-outgoing;
      $("#selectedAccountName").textContent="L";$("#selectedAccountBalance").textContent=signedMoney(net);
      $("#selectedBalanceLabel").textContent="Hasil bersih rentang";$("#periodLabel").textContent=entries.length+" catatan · "+rangeLabel;
      resetVivi.hidden=true;resetLivin.hidden=false;resetLivin.disabled=!(data.livinEntries||[]).length;
      setRangeFooter(["MASUK","KELUAR","BERSIH"],[signedMoney(incoming),signedMoney(-outgoing),signedMoney(net)]);return;
    }
    resetLivin.hidden=true;
    if(isViviSelected()){
      const entries=filteredEntries(data.viviEntries),input=entries.reduce((s,x)=>s+Number(x.inputAmount||0),0);
      const m=entries.reduce((s,x)=>s+Number(x.mandiriAmount||0),0),v=entries.reduce((s,x)=>s+Number(x.viviAmount||0),0);
      $("#selectedAccountName").textContent="V";$("#selectedAccountBalance").textContent="M "+signedMoney(m)+" · V "+signedMoney(v);
      $("#selectedBalanceLabel").textContent="Total hasil rentang";$("#periodLabel").textContent=entries.length+" hitungan · "+rangeLabel;
      resetVivi.hidden=false;resetVivi.disabled=!(data.viviEntries||[]).length;
      setRangeFooter(["INPUT","MANDIRI","V"],[signedMoney(input),signedMoney(m),signedMoney(v)]);return;
    }
    resetVivi.hidden=true;const account=selectedAccount();if(!account)return;
    const entries=getInvestmentLedgerRows(account).filter(x=>inSelectedDateRange(x.date));
    const incoming=entries.filter(x=>x.side==="income").reduce((s,x)=>s+x.amount,0),outgoing=entries.filter(x=>x.side==="expense").reduce((s,x)=>s+x.amount,0),net=incoming-outgoing;
    $("#selectedAccountName").textContent="IN";$("#selectedAccountBalance").textContent=signedMoney(net);
    $("#selectedBalanceLabel").textContent="Hasil bersih rentang";$("#periodLabel").textContent=entries.length+" transaksi · "+rangeLabel;
    setRangeFooter(["MASUK","KELUAR","BERSIH"],[signedMoney(incoming),signedMoney(-outgoing),signedMoney(net)]);
  }
  function renderLivinLedger(){
    const entries=filteredEntries(data.livinEntries);$("#ledgerTable").classList.add("livin-table");
    $("#ledgerHead").innerHTML='<tr><th scope="col">TANGGAL / JAM</th><th scope="col">CATATAN</th></tr>';
    $("#ledgerCount").textContent=entries.length+" catatan dalam rentang";
    $("#ledgerRows").innerHTML=entries.length?'<tr><td colspan="2"><div class="livin-entry-grid">'+entries.map(item=>
      '<article class="livin-entry '+(Number(item.amount||0)>=0?"is-positive":"is-negative")+'"><small>'+formatShortDate(recordDate(item))+' · '+formatTime(item.createdAt)+
      '</small><strong>'+signedMoney(item.amount)+'</strong></article>').join("")+'</div></td></tr>':
      '<tr><td colspan="2" class="empty-row">Tidak ada catatan L pada rentang tanggal ini.</td></tr>';
  }
  function renderViviLedger(){
    const all=[...(data.viviEntries||[])].sort((a,b)=>recordDate(a).localeCompare(recordDate(b))||(a.createdAt||"").localeCompare(b.createdAt||""));
    let m=0,v=0;const rows=all.map(item=>{m+=Number(item.mandiriAmount||0);v+=Number(item.viviAmount||0);return {item,m,v};})
      .filter(x=>inSelectedDateRange(recordDate(x.item))).reverse();
    $("#ledgerTable").classList.remove("livin-table");
    $("#ledgerHead").innerHTML='<tr><th scope="col">INPUT</th><th scope="col">MANDIRI</th><th scope="col">V</th></tr>';
    $("#ledgerCount").textContent=rows.length+" hitungan dalam rentang";
    $("#ledgerRows").innerHTML=rows.length?rows.map(({item,m,v})=>{
      const stamp=formatShortDate(recordDate(item))+" · "+formatTime(item.createdAt);
      return '<tr><td><div class="flow-cell"><small>'+stamp+'</small><strong>Input</strong><b>'+signedMoney(item.inputAmount)+'</b></div></td>'+
        '<td><div class="flow-cell income-cell"><b>'+signedMoney(item.mandiriAmount)+'</b><small>Total: '+money(m)+'</small></div></td>'+
        '<td><div class="flow-cell income-cell"><b>'+signedMoney(item.viviAmount)+'</b><small>Total: '+money(v)+'</small></div></td></tr>';
    }).join(""):'<tr><td colspan="3" class="empty-row">Tidak ada data V pada rentang tanggal ini.</td></tr>';
  }
  function renderLedger(){
    if(isLivinSelected()){renderLivinLedger();return;}if(isViviSelected()){renderViviLedger();return;}
    $("#ledgerTable").classList.remove("livin-table");const account=selectedAccount();
    if(!account){$("#ledgerRows").innerHTML='<tr><td class="empty-row">Pilih bagian pencatatan.</td></tr>';return;}
    const entries=getInvestmentLedgerRows(account).filter(x=>inSelectedDateRange(x.date)).reverse();
    $("#ledgerHead").innerHTML='<tr><th scope="col">PEMASUKAN</th><th scope="col">PENGELUARAN</th><th scope="col">SALDO BERJALAN</th></tr>';
    $("#ledgerCount").textContent=entries.length+" transaksi dalam rentang";
    $("#ledgerRows").innerHTML=entries.length?entries.map(item=>{
      const tx=item.tx,stamp=formatShortDate(item.date)+" · "+formatTime(tx.createdAt),id=String(tx.id||"").slice(0,8);
      const inc=item.side==="income"?'<div class="flow-cell income-cell"><small>'+stamp+'</small><strong>'+escapeHtml(item.label)+'</strong><b>+'+money(item.amount)+'</b></div>':'<span class="cell-dash">—</span>';
      const exp=item.side==="expense"?'<div class="flow-cell expense-cell"><small>'+stamp+'</small><strong>'+escapeHtml(item.label)+'</strong><b>−'+money(item.amount)+'</b></div>':'<span class="cell-dash">—</span>';
      return '<tr><td>'+inc+'</td><td>'+exp+'</td><td class="balance-cell"><strong>'+money(item.balance)+'</strong><small>ID '+escapeHtml(id)+'</small></td></tr>';
    }).join(""):'<tr><td colspan="3" class="empty-row">Tidak ada transaksi IN pada rentang tanggal ini.</td></tr>';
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
  function renderAll() { renderAccountTabs(); renderInvestHistory(); renderSummary(); renderLedger(); renderChat(); renderScheduleStatus(); }
  function buildHelpText() {
    return [
      "Bagian pencatatan: IN, V, dan L.",
      "IN +220 atau +220 saat tab IN dipilih — catat pemasukan Rp220.000.",
      "IN -50 — catat pengeluaran Rp50.000.",
      "V +340 — hitung dan simpan hasil Mandiri serta V.",
      "L +200-500+100 — simpan setiap angka sebagai catatan terpisah.",
      "Tanggal lampau: 01/12 IN +220, 01/12 V +340, atau 01/12 L +200-500.",
      "Format tanggal di awal pesan: DD/MM atau DD/MM/YYYY.",
      "Filter DARI dan SAMPAI berlaku untuk IN, V, L, dan arsip IN.",
      "Koreksi IN: koreksi transaksi terakhir nominal 250 atau keterangan Belanja.",
      "Ubah tanggal IN: koreksi transaksi [ID] tanggal 2026-12-01.",
      "Hapus IN: hapus transaksi terakhir.",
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
      const parts = tail.match(/^(.+?)\s+(nominal|keterangan)\s*(.*)$/);
      if (!parts) return "Format: koreksi transaksi terakhir nominal 250 atau keterangan Belanja.";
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
    const sequence = parseSignedAmountSequence(raw);
    const sequenceLabel = stripSignedAmountSequence(raw, sequence);
    const explicitVivi = /^(?:vivi|v)$/i.test(sequenceLabel);
    const explicitLivin = /^(?:livin|l)$/i.test(sequenceLabel);
    const explicitIN = /^(?:in|invest)$/i.test(sequenceLabel);
    if (sequence.length && (explicitLivin || (!explicitVivi && !explicitIN && isLivinSelected()))) {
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
    if (sequence.length && (explicitVivi || (!explicitLivin && !explicitIN && isViviSelected()))) {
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
        "\n" + created.length + " hitungan disimpan di catatan V. Data IN tidak berubah." + dateNote;
    }
    if (!sequence.length) return "Perintah belum dikenali. Gunakan contoh bc +200-100 atau ketik bantuan.";
    const descriptionText = stripSignedAmountSequence(raw, sequence);
    if (/\b(bca|bri|bc|br)\b/i.test(descriptionText)) return "Bagian BCA dan BRI sudah tidak aktif. Gunakan IN, V, atau L.";
    const mentions = findAccountMentions(descriptionText);
    const account = mentions.length ? mentions[0].account : selectedAccount();
    if (!account) return "Pilih rekening terlebih dahulu.";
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
      accounts: data.accounts, transactions: data.transactions, viviEntries: data.viviEntries || [], livinEntries: data.livinEntries || [], archivedData: data.archivedData || {}, chatLog: data.chatLog || [], ui: data.ui || {}, bookkeeping: data.bookkeeping || { snapshots: [] }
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
      if (!window.confirm("Reset semua catatan V? Data IN dan L tidak berubah.")) return;
      data.viviEntries = [];
      await persist();
      renderAll();
      toast("Catatan V sudah direset. Data IN tidak berubah.");
    });
    $("#resetLivin").addEventListener("click", async () => {
      if (!(data.livinEntries || []).length) return;
      if (!window.confirm("Reset semua catatan L? Data IN dan V tidak berubah.")) return;
      data.livinEntries = [];
      await persist();
      renderAll();
      toast("Semua catatan L sudah direset.");
    });
    $("#rangeDateFrom").addEventListener("change", async event => {
      data.ui.rangeDateFrom = event.target.value || defaultRangeFromDate();
      if (data.ui.rangeDateTo < data.ui.rangeDateFrom) data.ui.rangeDateTo = data.ui.rangeDateFrom;
      await persist(); renderAll();
    });
    $("#rangeDateTo").addEventListener("change", async event => {
      data.ui.rangeDateTo = event.target.value || defaultRangeToDate();
      if (data.ui.rangeDateFrom > data.ui.rangeDateTo) data.ui.rangeDateFrom = data.ui.rangeDateTo;
      await persist(); renderAll();
    });
        $("#chatForm").addEventListener("submit", event => { event.preventDefault(); submitChat($("#chatInput").value); });
    $("#clearChat").addEventListener("click", async () => {
      data.chatLog = [];
      saveChatMessage("assistant", "Riwayat input dibersihkan. Catatan IN, V, dan L tetap tersimpan.");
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
      data.ui ||= { selectedAccountId: "acc_invest" };
      data.bookkeeping ||= { lastCheckedAt: new Date().toISOString(), snapshots: [] };
      data.bookkeeping.snapshots ||= [];
      cleanLegacyBorrowingData();
      migrateToRecordingOnly();
      getDateRange();
      await persist();
      await processBookkeepingSchedule();
      await initializeInvestmentResetModel();
      await persist();
      bindEvents();
      renderAll();
      if (!data.chatLog.length) {
        saveChatMessage("assistant", "Pilih IN, V, atau L. Atur rentang tanggal untuk melihat catatan. Awali perintah dengan tanggal seperti 01/12 V +340 untuk mencatat tanggal lampau.");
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