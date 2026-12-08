(() => {
  "use strict";

  const DB_NAME = "e-money-personal";
  const DB_VERSION = 1;
  const STORE = "appState";
  const DEFAULT_DATA = {
    id: "main",
    accounts: [{ id: "acc_cash", name: "Tunai", type: "cash", openingBalance: 0, createdAt: new Date().toISOString() }],
    transactions: [],
    receivables: [],
    categories: {
      income: ["Gaji", "Investasi Pribadi", "Bisnis", "Penjualan", "Hadiah", "Lain-lain"],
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
      <div class="modal-actions" style="margin-top:18px"><button class="btn btn-secondary" data-close-modal>Tutup</button><button class="btn btn-secondary" data-edit-receivable="' + escapeHtml(item.id) + '">Edit data</button>${remaining > 0 ? '<button class="btn btn-primary" data-pay="' + escapeHtml(item.id) + '">＋ Tambah pembayaran</button>' : ""}</div>`);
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
    const action = withActions ? '<td><div class="row-actions">' + (["income", "expense"].includes(tx.type) ? '<button class="tiny-btn" data-edit-transaction="' + escapeHtml(tx.id) + '" data-edit-type="' + tx.type + '">Edit</button><button class="tiny-btn" data-delete-transaction="' + escapeHtml(tx.id) + '">Hapus</button>' : '<span title="Catatan ini terhubung ke piutang/transfer">—</span>') + '</div></td>' : "";
    return '<tr><td>' + formatDate(tx.date) + '</td><td><strong>' + escapeHtml(tx.description) + '</strong>' + (tx.note ? '<div style="font-size:9px;color:#a0aab1;margin-top:3px">' + escapeHtml(tx.note) + '</div>' : "") + '</td><td><span class="type-pill ' + typeClass + '">' + escapeHtml(tx.category || typeLabel(tx.type)) + '</span></td><td>' + escapeHtml(acc) + '</td><td class="align-right ' + amountClass + '">' + prefix + money(tx.amount) + '</td>' + action + '</tr>';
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
      return '<tr><td><strong>' + escapeHtml(item.borrower) + '</strong></td><td>' + formatDate(item.date) + '</td><td>' + formatDate(item.dueDate) + '</td><td class="align-right">' + money(item.principal) + '</td><td class="align-right"><strong>' + money(remaining) + '</strong></td><td><span class="status-pill ' + status + '">' + statusLabel(status) + '</span></td><td><div class="row-actions"><button class="tiny-btn" data-detail-receivable="' + escapeHtml(item.id) + '">Detail</button>' + (remaining > 0 ? '<button class="tiny-btn" data-pay="' + escapeHtml(item.id) + '">Bayar</button>' : "") + '</div></td></tr>';
    }).join("");
    $("#receivablesEmpty").classList.toggle("hidden", items.length > 0);
    $("#receivableRows").parentElement.parentElement.classList.toggle("hidden", items.length === 0);
  }

  function renderAccounts() {
    const typeNames = { cash: "Tunai", bank: "Bank", ewallet: "E-wallet", savings: "Tabungan", other: "Lainnya" };
    const symbols = { cash: "◉", bank: "▤", ewallet: "▣", savings: "◇", other: "▣" };
    $("#accountCards").innerHTML = data.accounts.length ? data.accounts.map(account =>
      '<article class="account-card"><div class="account-card-head"><span class="account-symbol">' + (symbols[account.type] || "▣") + '</span><span>' + (typeNames[account.type] || "Lainnya") + '</span></div><h3>' + escapeHtml(account.name) + '</h3><div class="account-balance">' + money(accountBalance(account.id)) + '</div><div class="account-sub">Saldo awal ' + money(account.openingBalance) + '</div></article>'
    ).join("") : '<div class="empty-state">Belum ada rekening.</div>';
    $("#accountTotals").innerHTML = data.accounts.map(account =>
      '<div class="account-line"><span>' + escapeHtml(account.name) + '</span><strong>' + money(accountBalance(account.id)) + '</strong></div>'
    ).join("") + '<div class="account-line"><strong>Total seluruh saldo</strong><strong>' + money(data.accounts.reduce((sum, account) => sum + accountBalance(account.id), 0)) + '</strong></div>';
  }

  function renderCategories() {
    $$(".category-tab").forEach(button => button.classList.toggle("active", button.dataset.categoryType === activeCategoryType));
    const categories = data.categories[activeCategoryType] || [];
    $("#categoryList").innerHTML = categories.map((category, index) =>
      '<div class="category-row"><span>' + escapeHtml(category) + '</span><button type="button" title="Hapus kategori" data-remove-category="' + index + '">×</button></div>'
    ).join("") || '<div class="empty-state compact">Belum ada kategori.</div>';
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
    const labels = { dashboard: "Dashboard", transactions: "Transaksi", receivables: "Piutang", accounts: "Rekening & Dompet", settings: "Pengaturan" };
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
    const backup = { app: "E-Money", schemaVersion: 1, exportedAt: new Date().toISOString(), data: { accounts: data.accounts, transactions: data.transactions, receivables: data.receivables, categories: data.categories } };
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
    document.addEventListener("click", async event => {
      const nav = event.target.closest("[data-page]");
      if (nav) return navigate(nav.dataset.page);
      const go = event.target.closest("[data-go]");
      if (go) return navigate(go.dataset.go);
      const open = event.target.closest("[data-open-transaction]");
      if (open) return transactionForm(open.dataset.openTransaction);
      const close = event.target.closest("[data-close-modal]");
      if (close) return closeModal();
      const editTx = event.target.closest("[data-edit-transaction]");
      if (editTx) return transactionForm(editTx.dataset.editType, editTx.dataset.editTransaction);
      const editReceivable = event.target.closest("[data-edit-receivable]");
      if (editReceivable) return receivableEditForm(editReceivable.dataset.editReceivable);
      const pay = event.target.closest("[data-pay]");
      if (pay) return paymentForm(pay.dataset.pay);
      const detail = event.target.closest("[data-detail-receivable]");
      if (detail) return receivableDetail(detail.dataset.detailReceivable);
      const removeTx = event.target.closest("[data-delete-transaction]");
      if (removeTx) return deleteTransaction(removeTx.dataset.deleteTransaction);
      const removeCat = event.target.closest("[data-remove-category]");
      if (removeCat) return removeCategory(Number(removeCat.dataset.removeCategory));
      const categoryTab = event.target.closest("[data-category-type]");
      if (categoryTab) { activeCategoryType = categoryTab.dataset.categoryType; return renderCategories(); }
    });

    $("#mobileMenu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
    $("#closeModal").addEventListener("click", closeModal);
    $("#modalBackdrop").addEventListener("click", event => { if (event.target === $("#modalBackdrop")) closeModal(); });
    $("#openTransfer").addEventListener("click", transferForm);
    $("#addReceivable").addEventListener("click", receivableForm);
    $("#addAccount").addEventListener("click", accountForm);
    $("#transactionMonth").value = currentMonth();
    $("#transactionMonth").addEventListener("change", renderTransactions);
    $("#transactionType").addEventListener("change", renderTransactions);
    $("#transactionSearch").addEventListener("input", renderTransactions);
    $("#receivableFilter").addEventListener("change", renderReceivables);
    $("#categoryForm").addEventListener("submit", async event => {
      event.preventDefault();
      const input = $("#newCategoryName");
      const name = input.value.trim();
      if (!name) return;
      if (data.categories[activeCategoryType].some(category => category.toLowerCase() === name.toLowerCase())) return toast("Kategori sudah ada.", true);
      data.categories[activeCategoryType].push(name);
      await persist(); input.value = ""; renderCategories(); toast("Kategori baru ditambahkan.");
    });
    $("#exportBackup").addEventListener("click", exportData);
    $("#importBackup").addEventListener("change", event => importData(event.target.files[0]));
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
      bindEvents();
      renderAll();
    } catch (error) {
      console.error(error);
      document.body.innerHTML = '<main style="max-width:560px;margin:12vh auto;padding:24px;font-family:sans-serif"><h1>E-Money tidak dapat membuka penyimpanan</h1><p>' + escapeHtml(error.message) + '</p><p>Buka aplikasi melalui alamat HTTPS atau localhost dan pastikan penyimpanan browser diizinkan.</p></main>';
    }
  }

  init();
})();