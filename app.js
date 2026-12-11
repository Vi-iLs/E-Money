(() => {
  "use strict";
  const APP_VERSION = 52;
  const DB_NAME = "e-money-personal", DB_VERSION = 1, STORE = "appState";
  const DEFAULT_DATA = {
    id: "main",
    accounts: [
      { id: "acc_invest", name: "Invest", type: "investment", createdAt: new Date().toISOString() }
    ],
    transactions: [], chatLog: [], viviEntries: [], livinEntries: [], ui: { selectedAccountId: "acc_invest" }
  };
  let db, data, chatOpen = false, chatGeneration = 0;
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
  const displayAccountName = account => account ? (account.id === "acc_invest" ? "IN" : String(account.name || "REKENING")) : "IN";
  const isViviSelected = () => data?.ui?.selectedAccountId === "special:vivi";
  const isLivinSelected = () => data?.ui?.selectedAccountId === "special:livin";
  const selectedAccount = () => (isViviSelected() || isLivinSelected()) ? null : (data.accounts.find(account => account.id === data.ui.selectedAccountId) || data.accounts[0]);
  const escapeRegExp = value => value.replace(/[|\\{}()[\]^$+*?.-]/g, "\\$&");

  function normalizeText(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();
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

  function resolveManagedAccount(label) {
    const wanted = normalizeText(label);
    const exact = (data.accounts || []).filter(account => normalizeText(account.name) === wanted);
    if (exact.length === 1) return { account: exact[0] };
    if (exact.length > 1) return { reason: "ambiguous" };
    const aliasMatches = (data.accounts || []).filter(account => accountAliases(account).includes(wanted));
    if (aliasMatches.length === 1) return { account: aliasMatches[0] };
    if (aliasMatches.length > 1) return { reason: "ambiguous" };
    return { reason: "missing" };
  }

  async function deleteManagedAccount(label) {
    const resolved = resolveManagedAccount(label);
    if (!resolved.account) {
      return resolved.reason === "ambiguous"
        ? "Nama rekening tersebut cocok dengan lebih dari satu rekening. Gunakan nama lengkap."
        : "Rekening " + label + " tidak ditemukan.";
    }
    const account = resolved.account;
    if (account.id === "acc_invest" || account.type === "investment") {
      return "Rekening IN adalah rekening utama dan tidak dapat dihapus.";
    }
    if (account.type !== "recorder") {
      return "Bagian khusus tidak dapat dihapus melalui perintah rekening.";
    }

    const attached = (data.transactions || []).filter(item => item.accountId === account.id);
    const confirmText = [
      "Hapus rekening " + account.name + "?",
      "",
      attached.length + " catatan pemasukan/pengeluaran pada rekening ini juga akan dihapus permanen.",
      "Catatan pada rekening lain serta data V dan L tidak akan berubah.",
      "",
      "Pastikan backup terbaru sudah disimpan sebelum melanjutkan."
    ].join("\n");
    if (!window.confirm(confirmText)) return "Penghapusan rekening " + account.name + " dibatalkan. Data tidak berubah.";

    const previousAccounts = data.accounts.slice();
    const previousTransactions = (data.transactions || []).slice();
    const previousOrder = [...getAccountTabOrder()];
    const previousSelected = data.ui.selectedAccountId;
    data.accounts = data.accounts.filter(item => item.id !== account.id);
    data.transactions = (data.transactions || []).filter(item => item.accountId !== account.id);
    data.ui.accountOrder = previousOrder.filter(id => id !== account.id);
    if (previousSelected === account.id) data.ui.selectedAccountId = "acc_invest";

    try {
      await persist();
      renderAll();
      toast("Rekening " + account.name + " dan " + attached.length + " catatannya dihapus.");
      return "Rekening " + account.name + " berhasil dihapus. " + attached.length + " catatan pada rekening itu ikut dihapus permanen. Rekening lain tetap aman.";
    } catch (error) {
      data.accounts = previousAccounts;
      data.transactions = previousTransactions;
      data.ui.accountOrder = previousOrder;
      data.ui.selectedAccountId = previousSelected;
      renderAll();
      return "Gagal menghapus rekening karena penyimpanan bermasalah. Data sudah dikembalikan seperti semula.";
    }
  }

  async function reorderManagedAccount(label, direction) {
    return await reorderAccountTab(label,direction);
  }

  async function handleAccountManagementCommand(raw) {
    const text = String(raw || "").trim();
    const deleteMatch = text.match(/^(?:hapus|delete)\s+(?:rekening|akun)\s+(.+)$/i);
    if (deleteMatch) return await deleteManagedAccount(deleteMatch[1].trim());

    const moveMatch = text.match(/^(?:(?:pindah|atur|ubah)\s+(?:posisi\s+)?rekening|urutkan\s+rekening)\s+(.+?)\s+ke\s+(atas|bawah|pertama|terakhir|awal|akhir|top|bottom|\d+)$/i);
    if (moveMatch) return await reorderManagedAccount(moveMatch[1].trim(), moveMatch[2].toLowerCase());

    const shortMoveMatch = text.match(/^(naikkan|turunkan)\s+rekening\s+(.+)$/i);
    if (shortMoveMatch) return await reorderManagedAccount(shortMoveMatch[2].trim(), shortMoveMatch[1].toLowerCase() === "naikkan" ? "naik" : "turun");
    return null;
  }
  function getAccountTabOrder(){
    const available = [
      ...(data.accounts || []).map(account => account.id),
      "special:vivi",
      "special:livin"
    ];
    const saved = Array.isArray(data.ui.accountOrder) ? data.ui.accountOrder : [];
    const order = saved.filter((id,index) => available.includes(id) && saved.indexOf(id) === index);
    available.forEach(id => { if(!order.includes(id)) order.push(id); });
    data.ui.accountOrder = order;
    return order;
  }

  function accountTabInfo(id){
    if(id === "special:vivi") return {id,name:"V",className:"account-tab-vivi"};
    if(id === "special:livin") return {id,name:"L",className:"account-tab-livin"};
    const account = (data.accounts || []).find(item => item.id === id);
    if(!account) return null;
    return {
      id,
      name:displayAccountName(account),
      className:account.id === "acc_invest" ? "account-tab-in" : "account-tab-extra"
    };
  }

  let activeAccountDrag = null;
  let suppressAccountClickUntil = 0;

  function startAccountTabDrag(event){
    const handle = event.target.closest("[data-drag-handle]");
    const tab = handle && handle.closest("[data-account]");
    if(!handle || !tab || event.button === 2) return;
    event.preventDefault();
    activeAccountDrag = {
      pointerId:event.pointerId,
      handle,
      tab,
      container:$("#accountTabs"),
      startX:event.clientX,
      startY:event.clientY,
      moved:false,
      previousOrder:[...getAccountTabOrder()]
    };
    try { handle.setPointerCapture(event.pointerId); } catch (_) {}
  }

  function moveAccountTabDrag(event){
    const drag = activeAccountDrag;
    if(!drag || event.pointerId !== drag.pointerId) return;
    const distance = Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY);
    if(!drag.moved && distance < 6) return;
    drag.moved = true;
    event.preventDefault();
    drag.tab.classList.add("is-dragging");
    const targetNode = document.elementFromPoint(event.clientX,event.clientY);
    const target = targetNode && targetNode.closest("[data-account]");
    drag.container.querySelectorAll(".drop-before,.drop-after").forEach(item=>{
      item.classList.remove("drop-before","drop-after");
    });
    if(!target || target === drag.tab || target.parentElement !== drag.container) return;
    const rect = target.getBoundingClientRect();
    const columns = getComputedStyle(drag.container).gridTemplateColumns.split(/\s+/).filter(Boolean).length;
    const horizontal = columns > 1;
    const after = horizontal
      ? event.clientX > rect.left + rect.width/2
      : event.clientY > rect.top + rect.height/2;
    target.classList.add(after ? "drop-after" : "drop-before");
    if(after){
      if(target.nextElementSibling !== drag.tab) drag.container.insertBefore(drag.tab,target.nextElementSibling);
    }else{
      if(drag.tab.nextElementSibling !== target) drag.container.insertBefore(drag.tab,target);
    }
  }

  async function finishAccountTabDrag(event, cancelled = false){
    const drag = activeAccountDrag;
    if(!drag || event.pointerId !== drag.pointerId) return;
    activeAccountDrag = null;
    drag.tab.classList.remove("is-dragging");
    drag.container.querySelectorAll(".drop-before,.drop-after").forEach(item=>{
      item.classList.remove("drop-before","drop-after");
    });
    if(!drag.moved) return;
    suppressAccountClickUntil = Date.now() + 500;
    if(cancelled){
      data.ui.accountOrder = drag.previousOrder;
      renderAccountTabs();
      return;
    }
    const nextOrder = [...drag.container.querySelectorAll("[data-account]")].map(item=>item.dataset.account);
    data.ui.accountOrder = nextOrder;
    try{
      await persist();
      renderAccountTabs();
      toast("Urutan rekening berhasil disimpan.");
    }catch(error){
      console.error("Gagal menyimpan urutan rekening:",error);
      data.ui.accountOrder = drag.previousOrder;
      renderAccountTabs();
      toast("Urutan gagal disimpan. Susunan sebelumnya dikembalikan.");
    }
  }

  async function reorderAccountTab(label,direction){
    const normalized = normalizeText(label);
    let id = ["v","vivi"].includes(normalized) ? "special:vivi"
      : ["l","livin"].includes(normalized) ? "special:livin" : null;
    if(!id){
      const resolved = resolveManagedAccount(label);
      if(!resolved.account){
        return resolved.reason === "ambiguous"
          ? "Nama tersebut cocok dengan lebih dari satu rekening. Gunakan nama lengkap."
          : "Rekening atau bagian " + label + " tidak ditemukan.";
      }
      id = resolved.account.id;
    }
    const previous = [...getAccountTabOrder()];
    const order = [...previous];
    const from = order.indexOf(id);
    if(from < 0) return "Bagian tersebut tidak ditemukan dalam daftar.";
    let to = from;
    if(["atas","top","pertama","awal"].includes(direction)) to = 0;
    else if(["bawah","bottom","terakhir","akhir"].includes(direction)) to = order.length-1;
    else if(direction === "naik") to = Math.max(0,from-1);
    else if(direction === "turun") to = Math.min(order.length-1,from+1);
    else if(/^\d+$/.test(String(direction))){
      const position=Number(direction);
      if(position<1 || position>order.length) return "Posisi harus antara 1 sampai "+order.length+".";
      to=position-1;
    }
    if(from===to) return "Posisi "+(accountTabInfo(id)?.name || label)+" sudah sesuai.";
    const [moved]=order.splice(from,1);
    order.splice(to,0,moved);
    data.ui.accountOrder=order;
    try{
      await persist();
      renderAccountTabs();
      return "Posisi "+(accountTabInfo(id)?.name || label)+" berhasil dipindahkan ke urutan "+(to+1)+" dari "+order.length+". Isi semua catatan tetap berada di rekening yang sama.";
    }catch(error){
      data.ui.accountOrder=previous;
      renderAccountTabs();
      return "Gagal menyimpan urutan. Susunan sebelumnya dikembalikan.";
    }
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
    return new Date(dateKey + "T" + parts.hour + ":" + parts.minute + ":" + parts.second +
      "." + String(now.getMilliseconds()).padStart(3, "0") + "+07:00").getTime();
  }
  function migrateToSimpleRecorder() {
    if (data.simpleRecorderModel === 1) return;
    const invest = (data.accounts || []).find(account =>
      account.id === "acc_invest" || account.type === "investment" || /invest/i.test(normalizeText(account.name))
    ) || { id: "acc_invest", name: "Invest", type: "investment", createdAt: new Date().toISOString() };
    invest.id = "acc_invest"; invest.name = "Invest"; invest.type = "investment";
    delete invest.openingBalance; delete invest.periodStartAt; delete invest.periodOpeningBalance; delete invest.periodNumber;
    data.accounts = [invest];
    data.transactions = (data.transactions || []).filter(tx =>
      tx.accountId === "acc_invest" &&
      (tx.type === "income" || tx.type === "expense") &&
      !/\bbca\b|\bbri\b/i.test(tx.description || "")
    ).map(tx => {
      delete tx.fromAccountId; delete tx.toAccountId; delete tx.delta;
      delete tx.category; delete tx.receivableId; delete tx.paymentId;
      return tx;
    });
    // The beta BCA/BRI histories, transfers, snapshots and synthetic balance resets are disposable.
    delete data.archivedData; delete data.bookkeeping; delete data.receivables; delete data.categories;
    data.chatLog = (data.chatLog || []).filter(item =>
      !/\bbca\b|\bbri\b|\bpiutang\b|\bpinjam|\bpeminjam|\bcicilan\b|\btransfer\b/i.test(item.text || "")
    );
    data.ui ||= {};
    if (!["acc_invest", "special:vivi", "special:livin"].includes(data.ui.selectedAccountId)) data.ui.selectedAccountId = "acc_invest";
    data.simpleRecorderModel = 1;
  }
  
  function recordDate(item) {
    if(item?.date&&/^\d{4}-\d{2}-\d{2}$/.test(item.date))return item.date;
    if(item?.createdAt){const stamp=new Date(item.createdAt);if(!Number.isNaN(stamp.getTime()))return jakartaDateKey(stamp);}
    return "";
  }
  function allRecordedDates() {
    return [...(data.transactions||[]).map(recordDate),...(data.viviEntries||[]).map(recordDate),
      ...(data.livinEntries||[]).map(recordDate)].filter(Boolean).sort();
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
  function groupEntriesByDate(entries, dateOf) {
    const groups = [];
    for (const item of entries || []) {
      const date = dateOf(item);
      let group = groups[groups.length - 1];
      if (!group || group.date !== date) {
        group = { date, items: [] };
        groups.push(group);
      }
      group.items.push(item);
    }
    return groups;
  }

  function renderAccountTabs() {
    const order = getAccountTabOrder();
    $("#accountTabs").innerHTML = order.map(id => {
      const item = accountTabInfo(id);
      if(!item) return "";
      const active = id === data.ui.selectedAccountId ? " active" : "";
      return '<button type="button" class="account-tab ' + item.className + active + '" data-account="' + escapeHtml(id) +
        '" title="' + escapeHtml(item.name) + '" aria-label="' + escapeHtml(item.name) + '">' +
        '<span class="account-tab-label">' + escapeHtml(item.name) + '</span>' +
        '<span class="account-drag-handle" data-drag-handle="true" aria-label="Geser untuk mengubah posisi ' + escapeHtml(item.name) +
        '" title="Geser untuk mengubah posisi">⠿</span></button>';
    }).join("");
  }

  function openAddAccountModal() {
    const modal = $("#accountModal");
    modal.hidden = false;
    $("#newAccountName").value = "";
    $("#newAccountName").focus();
  }

  function closeAddAccountModal() {
    $("#accountModal").hidden = true;
    $("#newAccountName").value = "";
  }

  async function saveNewAccount(event) {
    event.preventDefault();
    const name = String($("#newAccountName").value || "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 30) {
      window.alert("Nama rekening harus terdiri dari 2 sampai 30 karakter.");
      return;
    }
    const normalizedName = normalizeText(name);
    const reserved = ["in", "invest", "v", "vivi", "l", "livin"];
    const firstNamePart = normalizedName.split(" ")[0];
    if (reserved.includes(normalizedName) || reserved.includes(firstNamePart)) {
      window.alert("Nama tersebut sudah digunakan oleh bagian IN, V, atau L. Gunakan nama rekening lain.");
      return;
    }
    if ((data.accounts || []).some(account => normalizeText(account.name) === normalizedName)) {
      window.alert("Rekening dengan nama tersebut sudah ada.");
      return;
    }

    const account = {
      id: "acc_" + makeId(),
      name,
      type: "recorder",
      createdAt: new Date().toISOString()
    };
    data.accounts ||= [];
    const previousSelectedAccountId = data.ui.selectedAccountId;
    const previousOrder = [...getAccountTabOrder()];
    data.accounts.push(account);
    data.ui.accountOrder = [...previousOrder, account.id];
    data.ui.selectedAccountId = account.id;
    try {
      await persist();
      closeAddAccountModal();
      renderAll();
      toast("Rekening " + name + " berhasil ditambahkan.");
    } catch (error) {
      data.accounts = data.accounts.filter(item => item.id !== account.id);
      data.ui.accountOrder = previousOrder;
      data.ui.selectedAccountId = previousSelectedAccountId || "acc_invest";
      throw error;
    }
  }
  function signedMoney(value) {
    const number = Number(value || 0);
    return (number > 0 ? "+" : number < 0 ? "−" : "") + money(Math.abs(number));
  }
  function formatViviInput(value) {
    const units = Number(value || 0) / 1000;
    return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 }).format(units);
  }
  function setRangeFooter(labels,values){for(let i=0;i<3;i++){ $("#rangeSummaryLabel"+(i+1)).textContent=labels[i];const value=$("#rangeSummaryValue"+(i+1));value.textContent=values[i];value.classList.remove("positive","negative");}}
  function setAmountTone(element,value){
    if(!element)return;
    const amount=Number(value||0);
    element.classList.remove("positive","negative");
    if(amount>0)element.classList.add("positive");
    else if(amount<0)element.classList.add("negative");
  }
  function getInvestmentLedgerRows(account) {
    if (!account) return [];
    return (data.transactions || [])
      .filter(tx => tx.accountId === account.id && (tx.type === "income" || tx.type === "expense"))
      .map(tx => ({
        tx, date: recordDate(tx), side: tx.type, amount: Number(tx.amount || 0),
        label: tx.description || (tx.type === "income" ? "Pemasukan" : "Pengeluaran")
      }))
      .sort((a,b) => a.date.localeCompare(b.date) || (a.tx.createdAt || "").localeCompare(b.tx.createdAt || ""));
  }
    function renderSummary(){
    syncDateRangeInputs();const range=getDateRange(),rangeLabel=formatShortDate(range.from)+" – "+formatShortDate(range.to);
    const resetVivi=$("#resetVivi"),resetLivin=$("#resetLivin");
    $("#rangeSummaryFooter").classList.toggle("vivi-summary",isViviSelected());
    if(isLivinSelected()){
      const entries=filteredEntries(data.livinEntries),incoming=entries.filter(x=>Number(x.amount||0)>0).reduce((s,x)=>s+Number(x.amount||0),0);
      const outgoing=entries.filter(x=>Number(x.amount||0)<0).reduce((s,x)=>s+Math.abs(Number(x.amount||0)),0),net=incoming-outgoing;
      $("#selectedAccountName").textContent="L";$("#selectedAccountBalance").textContent=signedMoney(net);
      $("#selectedAccountBalance").classList.remove("vivi-multi-total");setAmountTone($("#selectedAccountBalance"),net);
      $("#selectedBalanceLabel").textContent="Hasil bersih rentang";$("#periodLabel").textContent=entries.length+" catatan · "+rangeLabel;
      resetVivi.hidden=true;resetLivin.hidden=false;resetLivin.disabled=!(data.livinEntries||[]).length;
      $("#rangeSummaryValue1").classList.remove("reminder-value");
      setRangeFooter(["MASUK","KELUAR","BERSIH"],[signedMoney(incoming),signedMoney(-outgoing),signedMoney(net)]);
      setAmountTone($("#rangeSummaryValue3"),net);return;
    }
    resetLivin.hidden=true;
    if(isViviSelected()){
      const entries=filteredEntries(data.viviEntries),input=entries.reduce((s,x)=>s+Number(x.inputAmount||0),0);
      const m=entries.reduce((s,x)=>s+Number(x.mandiriAmount||0),0),v=entries.reduce((s,x)=>s+Number(x.viviAmount||0),0);
      $("#selectedAccountName").textContent="V";$("#selectedAccountBalance").textContent="M "+signedMoney(m)+"\nV "+signedMoney(v);
      $("#selectedAccountBalance").classList.add("vivi-multi-total");setAmountTone($("#selectedAccountBalance"),0);
      $("#selectedBalanceLabel").textContent="Total hasil rentang";$("#periodLabel").textContent=entries.length+" hitungan · "+rangeLabel;
      resetVivi.hidden=false;resetVivi.disabled=!(data.viviEntries||[]).length;
      $("#rangeSummaryValue1").classList.add("reminder-value");
      setRangeFooter(["INPUT","MANDIRI","V"],[formatViviInput(input),signedMoney(m),signedMoney(v)]);
      setAmountTone($("#rangeSummaryValue2"),m);setAmountTone($("#rangeSummaryValue3"),v);return;
    }
    $("#rangeSummaryValue1").classList.remove("reminder-value");
    resetVivi.hidden=true;const account=selectedAccount();if(!account)return;
    const entries=getInvestmentLedgerRows(account).filter(x=>inSelectedDateRange(x.date));
    const incoming=entries.filter(x=>x.side==="income").reduce((sum,x)=>sum+x.amount,0);
    const outgoing=entries.filter(x=>x.side==="expense").reduce((sum,x)=>sum+x.amount,0);
    const net=incoming-outgoing;
    const accountLabel=displayAccountName(account);
    $("#selectedAccountName").textContent=accountLabel;
    $("#selectedAccountBalance").textContent=signedMoney(net);
    $("#selectedAccountBalance").classList.remove("vivi-multi-total");setAmountTone($("#selectedAccountBalance"),net);
    $("#selectedBalanceLabel").textContent="Selisih rentang";
    $("#periodLabel").textContent=entries.length+" catatan "+accountLabel+" · "+rangeLabel;
    setRangeFooter(["MASUK","KELUAR","SELISIH"],[signedMoney(incoming),signedMoney(-outgoing),signedMoney(net)]);
    setAmountTone($("#rangeSummaryValue3"),net);
  }
  function renderLivinLedger(){
    const entries=filteredEntries(data.livinEntries).reverse();
    const groups=groupEntriesByDate(entries,recordDate);
    $("#ledgerTable").classList.add("livin-table");
    $("#ledgerTable").classList.remove("vivi-table");
    $("#ledgerHead").innerHTML='<tr><th scope="col">TANGGAL</th><th scope="col">NOMINAL</th></tr>';
    $("#ledgerCount").textContent=entries.length+" catatan dalam rentang · "+groups.length+" hari";
    $("#ledgerRows").innerHTML=entries.length?groups.map(group=>{
      const dailyTotal=group.items.reduce((sum,item)=>sum+Number(item.amount||0),0);
      const totalClass=dailyTotal>0?"positive":dailyTotal<0?"negative":"";
      const rows=group.items.map((item,index)=>{
        const dateCell=index===0?'<td class="ledger-date-cell" rowspan="'+group.items.length+'"><div class="ledger-date-summary"><span>'+formatShortDate(group.date)+'</span><b class="'+totalClass+'">'+signedMoney(dailyTotal)+'</b></div></td>':"";
        const amount=Number(item.amount||0);
        const amountClass=amount>0?"income-cell":amount<0?"expense-cell":"";
        return '<tr>'+dateCell+
          '<td class="amount-cell '+amountClass+'"><b>'+signedMoney(amount)+'</b></td></tr>';
      }).join("");
      return rows;
    }).join("") :
      '<tr><td colspan="2" class="empty-row">Tidak ada catatan L pada rentang tanggal ini.</td></tr>';
  }
  function renderViviLedger(){
    const rows=[...(data.viviEntries||[])]
      .filter(item=>inSelectedDateRange(recordDate(item)))
      .sort((a,b)=>recordDate(b).localeCompare(recordDate(a))||(b.createdAt||"").localeCompare(a.createdAt||""))
      .map(item=>({item}));
    const groups=groupEntriesByDate(rows,row=>recordDate(row.item));
    $("#ledgerTable").classList.remove("livin-table");
    $("#ledgerTable").classList.add("vivi-table");
    $("#ledgerHead").innerHTML='<tr><th scope="col">TANGGAL</th><th scope="col">MANDIRI</th><th scope="col">V</th></tr>';
    $("#ledgerCount").textContent=rows.length+" hitungan dalam rentang · "+groups.length+" hari";
    $("#ledgerRows").innerHTML=rows.length?groups.map(group=>{
      const inputReminder=group.items.map(row=>formatViviInput(row.item.inputAmount)).join(" · ");
      const totalMandiri=group.items.reduce((sum,row)=>sum+Number(row.item.mandiriAmount||0),0);
      const totalVivi=group.items.reduce((sum,row)=>sum+Number(row.item.viviAmount||0),0);
      const totalResult=totalMandiri+totalVivi;
      const totalResultClass=totalResult>0?"positive":totalResult<0?"negative":"";
      return group.items.map((row,index)=>{
        const item=row.item;
        const dateCell=index===0?'<td class="ledger-date-cell" rowspan="'+group.items.length+'"><div class="ledger-date-summary"><small class="ledger-date-input">'+escapeHtml(inputReminder)+'</small><span>'+formatShortDate(group.date)+'</span><b class="ledger-date-total '+totalResultClass+'">'+signedMoney(totalResult)+'</b></div></td>':"";
        const mandiriAmount=Number(item.mandiriAmount||0),viviAmount=Number(item.viviAmount||0);
        const mandiriClass=mandiriAmount>0?"income-cell":mandiriAmount<0?"expense-cell":"";
        const viviClass=viviAmount>0?"income-cell":viviAmount<0?"expense-cell":"";
        return '<tr>'+dateCell+
          '<td><div class="flow-cell '+mandiriClass+'"><b>'+signedMoney(mandiriAmount)+'</b></div></td>'+
          '<td><div class="flow-cell '+viviClass+'"><b>'+signedMoney(viviAmount)+'</b></div></td></tr>';
      }).join("");
    }).join(""):'<tr><td colspan="3" class="empty-row">Tidak ada data V pada rentang tanggal ini.</td></tr>';
  }
  function renderLedger(){
    if(isLivinSelected()){renderLivinLedger();return;}
    if(isViviSelected()){renderViviLedger();return;}
    $("#ledgerTable").classList.remove("livin-table","vivi-table");
    const account=selectedAccount();
    if(!account){$("#ledgerRows").innerHTML='<tr><td class="empty-row">Pilih bagian pencatatan.</td></tr>';return;}
    const entries=getInvestmentLedgerRows(account).filter(item=>inSelectedDateRange(item.date)).reverse();
    const groups=groupEntriesByDate(entries,item=>item.date);
    $("#ledgerHead").innerHTML='<tr><th scope="col">TANGGAL</th><th scope="col">JENIS / KETERANGAN</th><th scope="col">NOMINAL</th></tr>';
    $("#ledgerCount").textContent=entries.length+" catatan dalam rentang · "+groups.length+" hari";
    $("#ledgerRows").innerHTML=entries.length?groups.map(group=>{
      const dailyNet=group.items.reduce((sum,item)=>sum+(item.side==="income"?item.amount:-item.amount),0);
      const totalClass=dailyNet>0?"positive":dailyNet<0?"negative":"";
      return group.items.map((item,index)=>{
        const tx=item.tx,id=String(tx.id||"").slice(0,8);
        const incoming=item.side==="income",amountClass=incoming?"income-cell":"expense-cell";
        const dateCell=index===0?'<td class="ledger-date-cell" rowspan="'+group.items.length+'"><div class="ledger-date-summary"><span>'+formatShortDate(group.date)+'</span><b class="'+totalClass+'">'+signedMoney(dailyNet)+'</b></div></td>':"";
        return '<tr>'+dateCell+
          '<td><div class="flow-cell"><strong class="'+amountClass+'">'+escapeHtml(item.label)+'</strong></div></td>'+
          '<td class="amount-cell '+amountClass+'"><b>'+(incoming?"+":"−")+money(item.amount)+'</b><small>ID '+escapeHtml(id)+'</small></td></tr>';
      }).join("");
    }).join(""):'<tr><td colspan="3" class="empty-row">Tidak ada catatan pada rekening ' + escapeHtml(displayAccountName(account)) + ' dalam rentang ini.</td></tr>';
  }
    function renderChat() {
    const stored = data.chatLog || [];
    const messages = stored.length ? stored : [{
      role: "assistant",
      text: "Pencatatan IN, rekening tambahan, V, dan L. Pilih rentang tanggal untuk membaca catatan. Contoh: 01/12 IN +220, 01/12 BCA +220, 01/12 V +340, atau 01/12 L +200-500."
    }];
    $("#chatMessages").innerHTML = messages.map(item =>
      '<div class="chat-row ' + (item.role === "user" ? "user" : "assistant") + '"><div class="chat-bubble">' +
      escapeHtml(item.text).replace(/\n/g, "<br>") + '<small>' +
      (item.at ? new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(item.at)) : "SIAP") +
      '</small></div></div>'
    ).join("");
    $("#chatMessages").scrollTop = $("#chatMessages").scrollHeight;
  }
  function setChatOpen(open) {
    chatOpen = Boolean(open);
    const panel = $("#chatPanel"), launcher = $("#chatLauncher");
    panel.hidden = !chatOpen;
    panel.classList.toggle("is-open", chatOpen);
    panel.setAttribute("aria-hidden", String(!chatOpen));
    launcher.hidden = chatOpen;
    launcher.setAttribute("aria-expanded", String(chatOpen));
    if (chatOpen) {
      renderChat();
      syncVisibleViewport();
    }
  }
  async function closeChat() {
    if (!chatOpen) return;
    chatGeneration++;
    $("#chatInput").blur();
    $("#chatInput").value = "";
    data.chatLog = [];
    data.chatFlow = null;
    setChatOpen(false);
    renderChat();
    await persist();
    toast("Riwayat chatbot dihapus. Semua catatan rekening, V, dan L tetap tersimpan.");
  }
  function saveChatMessage(role, text) {
    data.chatLog ||= [];
    data.chatLog.push({ role, text: String(text), at: new Date().toISOString() });
    if (data.chatLog.length > 100) data.chatLog = data.chatLog.slice(-100);
  }
  function renderAll() { renderAccountTabs(); renderSummary(); renderLedger(); renderChat(); }
  function buildHelpText() {
    return [
      "Bagian pencatatan: IN, rekening tambahan, V, dan L.",
      "Cek versi aplikasi: ketik versi, cek versi, atau tanya versi.",
      "Tambah rekening melalui tombol Tambah Rekening. Setelah dipilih, gunakan nama rekening +220 atau cukup +220.",
      "Hapus rekening tambahan: hapus rekening BCA. Aplikasi meminta konfirmasi dan menghapus catatan rekening itu juga.",
      "Atur urutan: tekan dan geser ikon ⠿ pada rekening ke posisi yang diinginkan. Berlaku untuk IN, rekening tambahan, V, dan L.",
      "Mengubah posisi hanya mengubah letak tombol; semua catatan tetap berada pada rekening yang sama. Tidak ada bagian yang dikunci posisinya.",
      "IN +220 — catat pemasukan Rp220.000.",
      "IN -50 — catat pengeluaran Rp50.000.",
      "+220-50+100 saat bagian IN dipilih — simpan tiga catatan.",
      "V +340 — hitung dan simpan hasil Mandiri serta V.",
      "L +200-500+100 — simpan setiap angka sebagai catatan terpisah.",
      "Tanggal lampau: 01/12 IN +220, 01/12 V +340, atau 01/12 L +200-500.",
      "Format tanggal di awal pesan: DD/MM atau DD/MM/YYYY.",
      "Filter DARI dan SAMPAI berlaku untuk IN, V, dan L.",
      "Koreksi IN: koreksi transaksi terakhir nominal 250 atau keterangan Belanja.",
      "Ubah tanggal IN: koreksi transaksi [ID] tanggal 2026-12-01.",
      "Hapus catatan terbaru dari IN, V, atau L: hapus. Bot memilih yang paling baru dibuat.",
      "Edit catatan pada bagian yang sedang dipilih: ketik edit, lalu ikuti pertanyaan tanggal, pilihan catatan, dan perubahan tanggal atau nominal.",
      "Edit rekening tertentu: edit rekening BCA. Bisa juga ketik edit BCA setelah nama rekening dibuat.",
      "Edit semua catatan: edit semua. Batalkan proses edit: batal.",
      "Nominal 220 berarti Rp220.000. Format 220.000 juga berarti Rp220.000.",
      "Koreksi catatan: E 04/12 +1850/+1850000. Nominal pada perintah E dibaca persis sebagai rupiah. Berlaku untuk IN, V, dan L."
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
  function collectUniversalEntries(scopeAccountId = null){
    const entries=[];
    const allScopes = !scopeAccountId || scopeAccountId === "all";
    const includeTransactions = allScopes || !String(scopeAccountId).startsWith("special:");
    if(includeTransactions){
      (data.transactions||[]).forEach(item=>{
        if(item&&["income","expense"].includes(item.type) &&
          (allScopes || item.accountId === scopeAccountId)) entries.push({kind:"IN",item});
      });
    }
    if(allScopes || scopeAccountId === "special:vivi"){
      (data.viviEntries||[]).forEach(item=>{
        if(item&&item.id)entries.push({kind:"V",item});
      });
    }
    if(allScopes || scopeAccountId === "special:livin"){
      (data.livinEntries||[]).forEach(item=>{
        if(item&&item.id)entries.push({kind:"L",item});
      });
    }
    const timeOf=entry=>{
      const created=Date.parse(entry.item.createdAt||"");
      if(Number.isFinite(created))return created;
      const date=recordDate(entry.item);
      const fallback=Date.parse(date+"T00:00:00+07:00");
      return Number.isFinite(fallback)?fallback:0;
    };
    return entries.sort((a,b)=>timeOf(b)-timeOf(a)||
      recordDate(b.item).localeCompare(recordDate(a.item))||
      String(b.item.id).localeCompare(String(a.item.id)));
  }
  function findUniversalEntry(kind,id){
    const list=kind==="IN"?(data.transactions||[]):kind==="V"?(data.viviEntries||[]):(data.livinEntries||[]);
    return list.find(item=>String(item.id)===String(id))||null;
  }
  function describeUniversalEntry(entry){
    const item=entry.item,date=formatDate(recordDate(item));
    if(entry.kind==="IN"){
      const label=item.description|| (item.type==="income"?"Pemasukan":"Pengeluaran");
      const account=data.accounts.find(account=>account.id===item.accountId);
      return displayAccountName(account)+" · "+label+" · "+signedMoney(signedStoredAmount(item))+" · "+date;
    }
    if(entry.kind==="V"){
      return "V · Input "+formatViviInput(item.inputAmount)+" · "+date;
    }
    return "L · "+signedMoney(item.amount)+" · "+date;
  }
  async function deleteUniversalEntry(raw){
    const command=normalizeText(raw);
    const explicit=command.match(/^(?:hapus|delete|batalkan)\s+(?:transaksi|entry|catatan)\s+(.+)$/);
    let target=null;
    if(explicit&& !/^(?:terakhir|last)$/.test(explicit[1].trim())){
      const key=explicit[1].trim();
      const matches=collectUniversalEntries().filter(entry=>
        String(entry.item.id)===key||String(entry.item.id).startsWith(key)
      );
      if(matches.length>1)return "ID tersebut cocok dengan lebih dari satu catatan. Gunakan ID yang lebih lengkap.";
      target=matches[0]||null;
      if(!target)return "Catatan dengan ID tersebut tidak ditemukan.";
    }else{
      target=collectUniversalEntries()[0]||null;
      if(!target)return "Belum ada catatan IN, V, atau L yang bisa dihapus.";
    }
    const description=describeUniversalEntry(target);
    if(target.kind==="IN")data.transactions=data.transactions.filter(item=>item.id!==target.item.id);
    else if(target.kind==="V")data.viviEntries=data.viviEntries.filter(item=>item.id!==target.item.id);
    else data.livinEntries=data.livinEntries.filter(item=>item.id!==target.item.id);
    data.chatFlow=null;
    await persist();
    renderAll();
    return "Satu catatan terakhir berhasil dihapus:\n"+description;
  }
  function parseUniversalEditDate(value){
    const raw=String(value||"").trim();
    let year,month,day;
    let match=raw.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
    if(match){
      day=Number(match[1]);month=Number(match[2]);year=match[3]?Number(match[3]):Number(today().slice(0,4));
    }else{
      match=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if(!match)return null;
      year=Number(match[1]);month=Number(match[2]);day=Number(match[3]);
    }
    const check=new Date(Date.UTC(year,month-1,day));
    if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day)return null;
    return year+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");
  }
  function editScopeLabel(scopeAccountId){
    if(scopeAccountId === "all") return "semua bagian (IN, rekening tambahan, V, dan L)";
    if(scopeAccountId === "special:vivi") return "V";
    if(scopeAccountId === "special:livin") return "L";
    const account=data.accounts.find(item=>item.id===scopeAccountId);
    return account ? displayAccountName(account) : "rekening yang dipilih";
  }
  async function beginUniversalEdit(scopeAccountId = data.ui.selectedAccountId){
    data.chatFlow={mode:"edit",step:"date",scopeAccountId};
    await persist();
    return "Mode edit: "+editScopeLabel(scopeAccountId)+".\nTanggal berapa catatan yang ingin diedit? Gunakan DD/MM atau DD/MM/YYYY.\nContoh: 04/12/2026.\nKetik batal untuk membatalkan.";
  }
  async function continueUniversalEdit(raw){
    const flow=data.chatFlow;
    if(!flow||flow.mode!=="edit")return null;
    const answer=String(raw||"").trim();
    const normalized=normalizeText(answer);
    if(/^(batal|cancel|cukup)$/.test(normalized)){
      data.chatFlow=null;
      await persist();
      return "Proses edit dibatalkan. Tidak ada catatan yang diubah.";
    }
    if(flow.step==="date"){
      const date=parseUniversalEditDate(answer);
      if(!date)return "Format tanggal belum valid. Masukkan DD/MM atau DD/MM/YYYY, contoh 04/12/2026.";
      const candidates=collectUniversalEntries(flow.scopeAccountId).filter(entry=>recordDate(entry.item)===date);
      if(!candidates.length){
        return "Tidak ditemukan catatan pada "+editScopeLabel(flow.scopeAccountId)+" tanggal "+formatDate(date)+". Periksa tanggal atau rekening yang dipilih, lalu coba lagi. Ketik batal untuk membatalkan.";
      }
      flow.date=date;
      flow.candidates=candidates.map(entry=>({kind:entry.kind,id:String(entry.item.id)}));
      if(candidates.length>1){
        flow.step="entry";
        await persist();
        return "Saya menemukan "+candidates.length+" catatan pada "+formatDate(date)+":\n"+
          candidates.map((entry,index)=>(index+1)+". "+describeUniversalEntry(entry)).join("\n")+
          "\nPilih nomor catatan yang ingin diedit.";
      }
      flow.target=flow.candidates[0];
      flow.step="field";
      await persist();
      return "Saya menemukan satu catatan:\n"+describeUniversalEntry(candidates[0])+
        "\nMau mengubah tanggal atau nominal? Ketik tanggal atau nominal.";
    }
    if(flow.step==="entry"){
      const choice=Number(answer);
      if(!Number.isInteger(choice)||choice<1||choice>flow.candidates.length){
        return "Pilihan belum cocok. Ketik nomor 1 sampai "+flow.candidates.length+".";
      }
      flow.target=flow.candidates[choice-1];
      flow.step="field";
      const target=findUniversalEntry(flow.target.kind,flow.target.id);
      if(!target){data.chatFlow=null;await persist();return "Catatan tersebut sudah tidak ditemukan. Mulai lagi dengan mengetik edit.";}
      await persist();
      return "Catatan dipilih:\n"+describeUniversalEntry({kind:flow.target.kind,item:target})+
        "\nMau mengubah tanggal atau nominal? Ketik tanggal atau nominal.";
    }
    if(flow.step==="field"){
      if(/^(tanggal|date|ubah tanggal)$/.test(normalized)){
        flow.field="date";
        flow.step="value";
        await persist();
        return "Tanggal baru ingin diubah menjadi tanggal berapa? Gunakan DD/MM atau DD/MM/YYYY.";
      }
      if(/^(nominal|jumlah|angka|uang|ubah nominal)$/.test(normalized)){
        flow.field="amount";
        flow.step="value";
        await persist();
        const target=flow.target&&findUniversalEntry(flow.target.kind,flow.target.id);
        return target&&flow.target.kind==="V"
          ?"Masukkan input V yang baru, misalnya 340. Nilai ini hanya input hitungan, bukan Rupiah aktual."
          :"Masukkan nominal baru. Gunakan tanda + untuk masuk dan - untuk keluar. Contoh: +250 atau -50.";
      }
      return "Pilih salah satu: ketik tanggal untuk memindahkan tanggal catatan, atau nominal untuk mengganti nilainya.";
    }
    if(flow.step==="value"){
      const target=flow.target&&findUniversalEntry(flow.target.kind,flow.target.id);
      if(!target){data.chatFlow=null;await persist();return "Catatan yang akan diedit sudah tidak ditemukan. Tidak ada perubahan dilakukan.";}
      const kind=flow.target.kind;
      const oldDescription=describeUniversalEntry({kind,item:target});
      if(flow.field==="date"){
        const date=parseUniversalEditDate(answer);
        if(!date)return "Tanggal baru belum valid. Masukkan DD/MM atau DD/MM/YYYY, contoh 05/12/2026.";
        target.date=date;
        target.updatedAt=new Date().toISOString();
        data.chatFlow=null;
        await persist();
        renderAll();
        return "Tanggal catatan berhasil diubah.\nSebelumnya: "+oldDescription+"\nSekarang: "+describeUniversalEntry({kind,item:target});
      }
      const amount=parseCommandAmount(answer);
      if(amount===null||amount===0)return "Nominal belum valid. Masukkan angka bertanda, contoh +250 atau -50.";
      if(kind==="V"){
        if(amount<=0)return "Input V harus positif. Masukkan angka seperti 340. Tidak ada perubahan dilakukan.";
        const calculated=calculateViviAmounts(amount);
        target.inputAmount=amount;
        target.mandiriAmount=calculated.mandiriAmount;
        target.viviAmount=calculated.viviAmount;
        target.multiplied=calculated.multiplied;
      }else if(kind==="L"){
        target.amount=amount;
      }else{
        target.type=amount<0?"expense":"income";
        target.amount=Math.abs(amount);
      }
      target.updatedAt=new Date().toISOString();
      data.chatFlow=null;
      await persist();
      renderAll();
      return "Nominal berhasil diubah.\nSebelumnya: "+oldDescription+"\nSekarang: "+describeUniversalEntry({kind,item:target});
    }
    data.chatFlow=null;
    await persist();
    return "Proses edit direset. Ketik edit untuk memulai lagi.";
  }


  async function checkLatestAppVersion() {
    const localVersion = APP_VERSION;
    const url = "https://raw.githubusercontent.com/Vi-iLs/E-Money/main/version.json?check=" + Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, {
        method: "GET",
        cache: "no-store",
        mode: "cors",
        headers: { "Accept": "application/json" },
        signal: controller.signal
      });
      if (!response.ok) throw new Error("GitHub membalas HTTP " + response.status + ".");
      const latest = await response.json();
      const latestVersion = Number(latest && latest.version);
      if (!latest || latest.app !== "E-Money" || !Number.isInteger(latestVersion) || latestVersion < 1) {
        throw new Error("Informasi versi terbaru dari GitHub tidak valid.");
      }

      const localLabel = "v" + localVersion;
      const latestLabel = latest.label || ("v" + latestVersion);
      if (latestVersion > localVersion) {
        return [
          "Versi aplikasi yang sedang digunakan: " + localLabel + ".",
          "Versi terbaru di GitHub: " + latestLabel + ".",
          "Status: PEMBARUAN TERSEDIA.",
          "Tekan tombol Force Refresh untuk mengambil versi terbaru. Data rekening dan transaksi tetap tersimpan."
        ].join("\\n");
      }
      if (latestVersion === localVersion) {
        return [
          "Versi aplikasi yang sedang digunakan: " + localLabel + ".",
          "Versi terbaru di GitHub: " + latestLabel + ".",
          "Status: APLIKASI SUDAH TERBARU."
        ].join("\\n");
      }
      return [
        "Versi aplikasi yang sedang digunakan: " + localLabel + ".",
        "Versi metadata GitHub: " + latestLabel + ".",
        "Status: VERSI LOKAL LEBIH BARU DARI INFORMASI GITHUB.",
        "Periksa kembali setelah repository dan hosting selesai diperbarui."
      ].join("\\n");
    } catch (error) {
      const reason = error && error.name === "AbortError" ? "Pemeriksaan melewati batas waktu." : (error && error.message ? error.message : "Koneksi tidak tersedia.");
      return [
        "Versi aplikasi yang sedang digunakan: v" + localVersion + ".",
        "Status versi terbaru: BELUM BISA DIPERIKSA.",
        reason,
        "Periksa koneksi internet lalu ketik 'versi' kembali."
      ].join("\\n");
    } finally {
      clearTimeout(timeout);
    }
  }

  async function runChatCommand(rawInput) {
    let raw = String(rawInput || "").trim();
    if (!raw) return "Tulis perintah terlebih dahulu.";
    const normalizedCommand=normalizeText(raw);
    if (/^(?:versi|cek versi|tanya versi|versi aplikasi|cek versi aplikasi|cek pembaruan|cek update|apakah versi terbaru)$/.test(normalizedCommand)) {
      return await checkLatestAppVersion();
    }
    const accountManagementResult = await handleAccountManagementCommand(raw);
    if (accountManagementResult !== null) return accountManagementResult;
    if (/^(batal|cancel|cukup)$/.test(normalizedCommand) && data.chatFlow?.mode==="edit") {
      return await continueUniversalEdit(raw);
    }
    if (/^(?:hapus|delete|batalkan)(?:\s+(?:(?:entry|catatan|transaksi)\s+)?(?:terakhir|last))?$/.test(normalizedCommand) ||
        /^(?:hapus|delete|batalkan)\s+(?:entry|catatan|transaksi)\s+.+$/.test(normalizedCommand)) {
      return await deleteUniversalEntry(raw);
    }
    const explicitEditAccount = raw.match(/^(?:edit|ubah|koreksi)\s+(?:rekening|akun)\s+(.+)$/i);
    const shorthandEditAccount = raw.match(/^edit\s+(?!transaksi\b)(.+)$/i);
    const editAccountMatch = explicitEditAccount || shorthandEditAccount;
    if(editAccountMatch){
      const label=editAccountMatch[1].trim();
      const normalizedLabel=normalizeText(label);
      if(normalizedLabel==="semua" || normalizedLabel==="seluruhnya") return await beginUniversalEdit("all");
      if(["v","vivi"].includes(normalizedLabel)) return await beginUniversalEdit("special:vivi");
      if(["l","livin"].includes(normalizedLabel)) return await beginUniversalEdit("special:livin");
      const resolved=resolveManagedAccount(label);
      if(resolved.account) return await beginUniversalEdit(resolved.account.id);
      if(explicitEditAccount) return "Rekening " + label + " tidak ditemukan. Periksa nama rekening atau gunakan edit untuk bagian yang sedang dipilih.";
    }
    if (/^(edit|ubah|koreksi)$/.test(normalizedCommand)) return await beginUniversalEdit();
    if (data.chatFlow?.mode==="edit") return await continueUniversalEdit(raw);
  function parseExactRupiahToken(token) {
    const raw = String(token || "").trim();
    const match = raw.match(/^([+-]?)(\d+(?:[.,]\d{3})*)$/);
    if (!match) return null;
    const value = Number(match[2].replace(/[.,]/g, ""));
    if (!Number.isSafeInteger(value)) return null;
    return (match[1] === "-" ? -1 : 1) * value;
  }
  function signedStoredAmount(tx) {
    return tx.type === "expense" ? -Math.abs(Number(tx.amount || 0)) : Math.abs(Number(tx.amount || 0));
  }
  async function correctEntryByCommand(raw) {
    const match = String(raw).match(/^E\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s+([+-]?\d[\d.,]*)\s*\/\s*([+-]?\d[\d.,]*)$/i);
    if (!match) return null;
    const day = Number(match[1]), month = Number(match[2]);
    const year = match[3] ? Number(match[3]) : Number(today().slice(0, 4));
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
      return "Tanggal koreksi tidak valid. Gunakan E DD/MM +lama/+baru.";
    }
    const oldAmount = parseExactRupiahToken(match[4]);
    const newAmount = parseExactRupiahToken(match[5]);
    if (oldAmount === null || newAmount === null || oldAmount === 0 || newAmount === 0) {
      return "Nominal koreksi tidak valid. Gunakan angka rupiah utuh, contoh E 04/12 +1850/+1850000.";
    }
    const date = year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    const candidates = [];
    (data.transactions || []).forEach(item => {
      if (item.date === date && signedStoredAmount(item) === oldAmount) candidates.push({kind:"IN",item});
    });
    (data.livinEntries || []).forEach(item => {
      if (item.date === date && Number(item.amount || 0) === oldAmount) candidates.push({kind:"L",item});
    });
    (data.viviEntries || []).forEach(item => {
      if (item.date === date && Number(item.inputAmount || 0) === oldAmount) candidates.push({kind:"V",item});
    });
    if (!candidates.length) {
      return "Catatan tanggal " + formatDate(date) + " dengan nominal " + money(oldAmount) + " tidak ditemukan. Nominal perintah E dibaca persis sebagai rupiah.";
    }
    if (candidates.length > 1) {
      return "Ditemukan " + candidates.length + " catatan dengan tanggal dan nominal sama. Koreksi dibatalkan agar tidak mengubah catatan yang salah.";
    }
    const target = candidates[0];
    if (target.kind === "IN") {
      target.item.type = newAmount < 0 ? "expense" : "income";
      target.item.amount = Math.abs(newAmount);
    } else if (target.kind === "L") {
      target.item.amount = newAmount;
    } else {
      if (newAmount <= 0) return "Nominal V harus positif. Koreksi dibatalkan.";
      const calculated = calculateViviAmounts(newAmount);
      target.item.inputAmount = newAmount;
      target.item.mandiriAmount = calculated.mandiriAmount;
      target.item.viviAmount = calculated.viviAmount;
      target.item.multiplied = calculated.multiplied;
    }
    target.item.updatedAt = new Date().toISOString();
    await persist();
    renderAll();
    return "Berhasil mengoreksi " + target.kind + " tanggal " + formatDate(date) + ": " + money(oldAmount) + " menjadi " + money(newAmount) + ".";
  }

    const correctionResult = await correctEntryByCommand(raw);
    if (correctionResult !== null) return correctionResult;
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
    const sequence = parseSignedAmountSequence(raw);
    const sequenceLabel = stripSignedAmountSequence(raw, sequence);
    const explicitVivi = /^(?:vivi|v)$/i.test(sequenceLabel);
    const explicitLivin = /^(?:livin|l)$/i.test(sequenceLabel);
    const explicitIN = /^(?:in|invest)$/i.test(sequenceLabel);
    if (sequence.length && (explicitLivin || (!sequenceLabel && !explicitVivi && !explicitIN && isLivinSelected()))) {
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
    if (sequence.length && (explicitVivi || (!sequenceLabel && !explicitLivin && !explicitIN && isViviSelected()))) {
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
    const incoming = sequence.filter(item => item.amount > 0).reduce((sum,item) => sum + item.amount,0);
    const outgoing = sequence.filter(item => item.amount < 0).reduce((sum,item) => sum + Math.abs(item.amount),0);
    const accountLabel = displayAccountName(account);
    return createdTransactions.length + " catatan " + accountLabel + " disimpan. Masuk: " + signedMoney(incoming) +
      " · Keluar: " + signedMoney(-outgoing) + " · Selisih: " + signedMoney(incoming - outgoing) + "." + dateNote;

  }

  async function submitChat(raw) {
    const message = String(raw || "").trim();
    if (!message) return;
    const generation = chatGeneration;
    $("#chatInput").value = "";
    saveChatMessage("user", message);
    renderChat();
    await persist();
    try {
      const response = await runChatCommand(message);
      if (generation === chatGeneration && chatOpen) saveChatMessage("assistant", response);
    } catch (error) {
      console.error(error);
      if (generation === chatGeneration && chatOpen) saveChatMessage("assistant", "Perintah gagal diproses. Periksa format lalu coba kembali.");
    }
    await persist();
    renderAll();
    if (generation === chatGeneration && chatOpen) {
      $("#chatInput").focus({ preventScroll: true });
      syncVisibleViewport();
    }
  }

  function exportData() {
    const backup = {
      app: "E-Money",
      schemaVersion: 5,
      exportedAt: new Date().toISOString(),
      data: { ...data, id: "main" }
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = "e-money-backup-" + today() + ".json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function writeRestoredSnapshot(snapshot) {
    return new Promise((resolve, reject) => {
      let transaction;
      try {
        transaction = db.transaction(STORE, "readwrite");
        transaction.objectStore(STORE).put({ ...snapshot, id: "main" });
      } catch (error) {
        reject(error);
        return;
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Gagal menyimpan data pemulihan."));
      transaction.onabort = () => reject(transaction.error || new Error("Pemulihan dibatalkan oleh penyimpanan."));
    });
  }

  function prepareBackupSnapshot(backup) {
    if (!backup || backup.app !== "E-Money" || !backup.data || typeof backup.data !== "object" || Array.isArray(backup.data)) {
      throw new Error("File bukan backup E-Money yang dikenali.");
    }
    const version = Number(backup.schemaVersion || 0);
    if (version && (!Number.isInteger(version) || version < 1 || version > 5)) {
      throw new Error("Versi backup tidak didukung oleh aplikasi ini.");
    }

    const source = backup.data;
    if (!Array.isArray(source.accounts) || !Array.isArray(source.transactions)) {
      throw new Error("Struktur backup tidak lengkap: data akun atau transaksi tidak ditemukan.");
    }
    for (const field of ["viviEntries", "livinEntries", "chatLog"]) {
      if (source[field] !== undefined && !Array.isArray(source[field])) {
        throw new Error("Bagian " + field + " pada backup tidak valid.");
      }
    }
    if (source.ui !== undefined && (!source.ui || typeof source.ui !== "object" || Array.isArray(source.ui))) {
      throw new Error("Pengaturan tampilan pada backup tidak valid.");
    }
    if (source.accounts.some(item => !item || typeof item !== "object" || typeof item.id !== "string")) {
      throw new Error("Ada data akun yang tidak valid pada backup.");
    }
    if (source.transactions.some(item => !item || typeof item !== "object")) {
      throw new Error("Ada data transaksi yang tidak valid pada backup.");
    }

    return {
      ...source,
      id: "main",
      accounts: source.accounts,
      transactions: source.transactions,
      viviEntries: Array.isArray(source.viviEntries) ? source.viviEntries : [],
      livinEntries: Array.isArray(source.livinEntries) ? source.livinEntries : [],
      chatLog: Array.isArray(source.chatLog) ? source.chatLog : [],
      ui: source.ui ? { ...source.ui } : { selectedAccountId: source.accounts[0]?.id || "acc_invest" }
    };
  }

  async function restoreBackupFile(file) {
    if (!file || !/\.json$/i.test(file.name || "")) {
      throw new Error("Pilih file backup E-Money dengan ekstensi .json.");
    }
    const raw = await file.text();
    if (!raw.trim()) throw new Error("File backup kosong.");

    let backup;
    try {
      backup = JSON.parse(raw);
    } catch {
      throw new Error("Isi file bukan JSON yang valid.");
    }

    const snapshot = prepareBackupSnapshot(backup);
    const exportedAt = backup.exportedAt ? new Date(backup.exportedAt) : null;
    const exportLabel = exportedAt && !Number.isNaN(exportedAt.getTime())
      ? exportedAt.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
      : "tanggal tidak tercatat";
    const currentCounts = {
      in: (data.transactions || []).length,
      v: (data.viviEntries || []).length,
      l: (data.livinEntries || []).length
    };
    const restoreCounts = {
      in: snapshot.transactions.length,
      v: snapshot.viviEntries.length,
      l: snapshot.livinEntries.length
    };
    const message = [
      "Pulihkan data dari backup ini?",
      "",
      "Backup: " + exportLabel,
      "Isi backup: IN " + restoreCounts.in + " · V " + restoreCounts.v + " · L " + restoreCounts.l,
      "Data perangkat sekarang: IN " + currentCounts.in + " · V " + currentCounts.v + " · L " + currentCounts.l,
      "",
      "Semua data lokal sekarang akan DIGANTI dengan isi backup. Proses hanya dilanjutkan setelah Anda menyetujui."
    ].join("\n");
    if (!window.confirm(message)) return false;

    await writeRestoredSnapshot(snapshot);
    data = snapshot;
    chatGeneration++;
    renderAll();
    toast("Backup berhasil dipulihkan. Data IN, V, dan L sudah dimuat.");
    return true;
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
  function waitForWorkerActivation(worker) {
    return new Promise((resolve, reject) => {
      if (worker.state === "activated") return resolve();
      if (worker.state === "redundant") return reject(new Error("Service Worker baru gagal diaktifkan."));
      const checkState = () => {
        if (worker.state === "activated") {
          worker.removeEventListener("statechange", checkState);
          resolve();
        } else if (worker.state === "redundant") {
          worker.removeEventListener("statechange", checkState);
          reject(new Error("Service Worker baru gagal diaktifkan."));
        }
      };
      worker.addEventListener("statechange", checkState);
    });
  }

  function waitForWorkerControl(worker) {
    if (navigator.serviceWorker.controller === worker) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer);
        navigator.serviceWorker.removeEventListener("controllerchange", checkControl);
        if (navigator.serviceWorker.controller === worker) resolve();
        else reject(new Error("Service Worker terbaru belum mengambil alih halaman."));
      };
      const checkControl = () => {
        if (navigator.serviceWorker.controller === worker) finish();
      };
      const timer = setTimeout(finish, 10000);
      navigator.serviceWorker.addEventListener("controllerchange", checkControl);
      checkControl();
    });
  }

  function refreshCacheThroughWorker(worker) {
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => {
        channel.port1.close();
        reject(new Error("Tidak ada jawaban dari Service Worker saat mengambil file terbaru."));
      }, 30000);
      channel.port1.onmessage = event => {
        clearTimeout(timer);
        channel.port1.close();
        if (event.data && event.data.ok) resolve();
        else reject(new Error((event.data && event.data.error) || "File terbaru gagal diambil."));
      };
      try {
        worker.postMessage({ type: "FORCE_REFRESH" }, [channel.port2]);
      } catch (error) {
        clearTimeout(timer);
        channel.port1.close();
        reject(error);
      }
    });
  }

  async function forceRefreshApp() {
    const button=$("#forceRefresh");
    if(button.disabled)return;
    if(!window.confirm("Ambil versi aplikasi terbaru dari GitHub Pages? Data IN, V, L, seluruh rekening, dan riwayat tetap disimpan. Proses ini tidak menghapus database atau catatan Anda."))return;
    button.disabled=true;
    try {
      if(!("serviceWorker" in navigator)) throw new Error("Browser ini tidak mendukung Service Worker.");
      let registration = await navigator.serviceWorker.getRegistration();
      if(!registration) registration = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });

      const previousActive = registration.active;
      await registration.update();

      const installingWorker = registration.installing || registration.waiting;
      if(installingWorker) await waitForWorkerActivation(installingWorker);

      const activeWorker = registration.active;
      if(!activeWorker || activeWorker.state !== "activated") throw new Error("Service Worker terbaru belum aktif.");

      // Jika worker berubah, file sudah diambil saat proses instalasi.
      // Jika tidak berubah, minta worker aktif mengambil ulang seluruh aset.
      if(activeWorker === previousActive) await refreshCacheThroughWorker(activeWorker);

      await waitForWorkerControl(activeWorker);
      window.location.reload();
    }catch(error){
      console.error("Force refresh gagal:", error);
      button.disabled=false;
      toast("Versi terbaru belum berhasil diambil. Data tetap aman; coba lagi saat koneksi stabil.");
    }
  }

  function bindEvents() {
    $("#forceRefresh").addEventListener("click", forceRefreshApp);
    $("#addAccountButton").addEventListener("click", openAddAccountModal);
    $("#newAccountForm").addEventListener("submit", event => {
      saveNewAccount(event).catch(error => {
        console.error(error);
        window.alert("Rekening gagal disimpan. Data sebelumnya tetap aman.");
      });
    });
    $("#cancelAddAccount").addEventListener("click", closeAddAccountModal);
    $("#closeAddAccount").addEventListener("click", closeAddAccountModal);
    $("#accountModal").addEventListener("click", event => {
      if (event.target === $("#accountModal")) closeAddAccountModal();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !$("#accountModal").hidden) closeAddAccountModal();
    });
    const accountTabs = $("#accountTabs");
    accountTabs.addEventListener("pointerdown", startAccountTabDrag);
    document.addEventListener("pointermove", moveAccountTabDrag, {passive:false});
    document.addEventListener("pointerup", event => { finishAccountTabDrag(event,false); });
    document.addEventListener("pointercancel", event => { finishAccountTabDrag(event,true); });
    document.addEventListener("click", event => {
      const account = event.target.closest("[data-account]");
      if (!account) return;
      if(Date.now() < suppressAccountClickUntil){
        event.preventDefault();
        event.stopPropagation();
        return;
      }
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
    $("#chatLauncher").addEventListener("click", () => setChatOpen(true));
    $("#chatClose").addEventListener("click", closeChat);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && chatOpen) closeChat();
    });
    $("#exportBackup").addEventListener("click", () => { exportData(); toast("Backup JSON dibuat. Simpan file di tempat aman."); });
    $("#restoreBackup").addEventListener("click", () => $("#restoreBackupFile").click());
    $("#restoreBackupFile").addEventListener("change", async event => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        await restoreBackupFile(file);
      } catch (error) {
        console.error(error);
        window.alert("Backup tidak dapat dipulihkan: " + error.message + "\\nData pada perangkat ini tetap tidak diubah.");
      } finally {
        event.target.value = "";
      }
    });
    $("#chatInput").addEventListener("focus", syncVisibleViewport);
    $("#chatInput").addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); $("#chatForm").requestSubmit(); }
    });
  }
  function syncVisibleViewport() {
    const viewport = window.visualViewport;
    const height = viewport ? viewport.height : window.innerHeight;
    const offsetTop = viewport ? viewport.offsetTop : 0;
    const layoutHeight = window.innerHeight || height;
    const keyboardGap = Math.max(0, layoutHeight - (offsetTop + height));
    document.documentElement.style.setProperty("--chat-vv-height", Math.round(height) + "px");
    document.documentElement.style.setProperty("--chat-keyboard-gap", Math.round(keyboardGap) + "px");
  }
  async function init() {
    syncVisibleViewport();
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", syncVisibleViewport);
      window.visualViewport.addEventListener("scroll", syncVisibleViewport);
    }
    window.addEventListener("resize", syncVisibleViewport);
    $("#todayLabel").textContent = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date());
    try {
      if (!("indexedDB" in window)) throw new Error("Browser ini tidak mendukung penyimpanan lokal.");
      await openDatabase();
      data = await readState();
      if (!data) data = structuredClone(DEFAULT_DATA);
      data.accounts ||= structuredClone(DEFAULT_DATA.accounts);
      data.transactions ||= [];
      data.chatLog ||= [];
      data.viviEntries ||= [];
      data.livinEntries ||= [];
      data.ui ||= { selectedAccountId: "acc_invest" };
      migrateToSimpleRecorder();
      getAccountTabOrder();
      getDateRange();
      await persist();
      bindEvents();
      renderAll();
    } catch (error) {
      console.error(error);
      document.body.innerHTML = '<main class="fatal-error"><h1>E-Money tidak dapat membuka penyimpanan</h1><p>' + escapeHtml(error.message) + '</p><p>Buka aplikasi melalui HTTPS dan pastikan penyimpanan browser diizinkan.</p></main>';
    }
  }
  init();
})();