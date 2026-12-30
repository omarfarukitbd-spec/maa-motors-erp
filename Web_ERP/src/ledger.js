// --- Ledger Module (Modular Architecture) ---
import { CustomerDAO, TransactionDAO } from './dao.js';
import { updateLiveWords, promptSecurityPin, handleError, parseAmount, showToast, safeRound, toDBDate } from './utils.js';
import { getCustomerCache, initCustomerCache } from './customer/index.js';
import { filterCustomerCombobox } from './shared/components/customer-combobox.js';
import { reconcileSingleCustomerBalance } from './admin/balance-recon-heal.js';
import Swal from 'sweetalert2';

import { renderLedger as renderLedgerUI } from './ledger/ledger-ui.js';
import { renderRows as renderRowsUI, updateLedgerLiveText as updateLiveTextUI } from './ledger/ledger-render-rows.js';
import { saveTransaction as saveTransactionAction, editTransaction as editTransactionAction, deleteTransaction as deleteTransactionAction, promptLinkMemoToLess } from './ledger/ledger-actions.js';
import { sendTxnSMS as sendTxnSMSAction, sendTxnWhatsApp as sendTxnWhatsAppAction, choosePrintType as choosePrintTypeAction, executePrint as executePrintAction } from './ledger/ledger-messaging.js';
import { initLedgerHotkeys } from './ledger/ledger-hotkeys.js';

let editingRef = { id: null, oldBill: 0, oldPaid: 0 };
let recentTxnsListener = null, currentLedgerTxns = [], currentLedgerTxnsMap = {};
let lastVisibleDoc = null, pageStack = [], balanceStack = [], currentPage = 1;
let customerSortedTxns = [], cachedCustomerId = null;
const pageSize = 20;

const stateRefs = { currentLedgerTxns, currentLedgerTxnsMap };

export async function loadRecentTransactions(filterVoucher = null, filterCustomer = null, direction = 'reset') {
    if(recentTxnsListener) recentTxnsListener();
    const tbody = document.getElementById('ledger-list');
    const mobileContainer = document.getElementById('ledger-list-mobile');
    const dashTbody = document.getElementById('recent-txn-list');
    const paginationEl = document.getElementById('ledger-pagination');

    if (direction === 'reset') {
        lastVisibleDoc = null;
        pageStack = [];
        balanceStack = [];
        currentPage = 1;
        customerSortedTxns = [];
        cachedCustomerId = null;
    }

    if (filterCustomer === null && !filterVoucher) {
        const custSelect = document.getElementById('ledger-customer-select');
        if (custSelect && custSelect.value) {
            filterCustomer = custSelect.value;
        }
    }

    if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="text-center py-12"><i class="fa-solid fa-spinner fa-spin mr-3 text-blue-500 text-xl"></i> লোডিং...</td></tr>';
    if (mobileContainer) mobileContainer.innerHTML = '<div class="text-center py-10 text-slate-500 font-bold italic">লোডিং...</div>';

    try {
        let results;
        let startBalance = null;

        if (filterVoucher) {
            const txns = await TransactionDAO.getByVoucher(filterVoucher);
            results = { data: txns, lastDoc: null, count: txns.length };
            if (paginationEl) paginationEl.classList.add('hidden');
        } else if (filterCustomer) {
            // Chronological Date-Sorted Pagination for Selected Customer (fixes backdated entries appearing on wrong page)
            if (direction === 'reset' || cachedCustomerId !== filterCustomer || customerSortedTxns.length === 0) {
                try {
                    const reconRes = await reconcileSingleCustomerBalance(filterCustomer);
                    if (reconRes && reconRes.healed) updateLedgerLiveText();
                } catch (reconErr) { console.error("Ledger JIT Recon Error:", reconErr); }

                const allCustTxns = await TransactionDAO.getByCustomer(filterCustomer);
                allCustTxns.sort((a, b) => {
                    const dA = toDBDate(a.date || (a.createdAt?.toDate ? a.createdAt.toDate() : a.createdAt)) || '';
                    const dB = toDBDate(b.date || (b.createdAt?.toDate ? b.createdAt.toDate() : b.createdAt)) || '';
                    if (dA !== dB) return dB.localeCompare(dA);
                    const isOpenA = String(a.voucherNo || '').trim().toUpperCase() === 'OPENING';
                    const isOpenB = String(b.voucherNo || '').trim().toUpperCase() === 'OPENING';
                    if (isOpenA !== isOpenB) return isOpenA ? 1 : -1;
                    const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
                    const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
                    return tB - tA;
                });

                const currentCustomer = (getCustomerCache() || []).find(c => c.id === filterCustomer);
                let running = safeRound(Number(currentCustomer?.totalDue || 0));
                allCustTxns.forEach(item => {
                    item._runningBalance = running;
                    running = safeRound(running - ((Number(item.bill) || 0) - (Number(item.paid) || 0)));
                });

                customerSortedTxns = allCustTxns;
                cachedCustomerId = filterCustomer;
            }

            const startIdx = Math.max(0, (currentPage - 1) * pageSize);
            const pageData = customerSortedTxns.slice(startIdx, startIdx + pageSize);
            results = { data: pageData, lastDoc: null, count: pageData.length };
            startBalance = pageData.length > 0 ? pageData[0]._runningBalance : 0;

            if (paginationEl) {
                paginationEl.classList.remove('hidden');
                const pageDisplay = document.getElementById('current-page-display');
                if (pageDisplay) pageDisplay.innerText = currentPage;
                const prevBtn = document.getElementById('prev-page'); const nextBtn = document.getElementById('next-page');
                if (prevBtn) prevBtn.disabled = currentPage <= 1;
                if (nextBtn) nextBtn.disabled = (startIdx + pageSize) >= customerSortedTxns.length;
            }
        } else {
            const filters = [];
            if (dashTbody && !tbody) return TransactionDAO.listenRecent(5, transactions => renderRows(transactions, dashTbody));

            let cursor = (direction === 'next') ? lastVisibleDoc : (direction === 'prev' ? (pageStack.length > 1 ? pageStack[pageStack.length - 2] : null) : null);
            results = await TransactionDAO.getByPage(pageSize, cursor, 'createdAt', 'desc', filters);

            lastVisibleDoc = results.lastDoc;
            if (direction === 'next') { if (cursor) pageStack.push(cursor); } else if (direction === 'prev') { pageStack.pop(); }

            if (paginationEl) {
                paginationEl.classList.remove('hidden');
                const pageDisplay = document.getElementById('current-page-display');
                if (pageDisplay) pageDisplay.innerText = currentPage;
                const prevBtn = document.getElementById('prev-page'); const nextBtn = document.getElementById('next-page');
                if (prevBtn) prevBtn.disabled = currentPage === 1;
                if (nextBtn) nextBtn.disabled = results.count < pageSize;
            }
        }

        const activeTbody = document.getElementById('ledger-list') || document.getElementById('recent-txn-list');
        if (!activeTbody) return;
        const renderRes = renderRows(results.data, activeTbody, startBalance);
        if (filterCustomer && renderRes && renderRes.finalRunning !== undefined) {
            balanceStack[currentPage] = renderRes.finalRunning;
        }
    } catch (err) {
        handleError(err, 'লেনদেন লোড করতে সমস্যা হয়েছে');
        if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="text-center py-12 text-red-400">ডাটা লোড করতে সমস্যা হয়েছে</td></tr>';
    }
}

export function filterLedgerByCustomer(custId) {
    lastVisibleDoc = null; pageStack = []; balanceStack = []; currentPage = 1;
    customerSortedTxns = []; cachedCustomerId = null;
    const phoneInput = document.getElementById('ledger-cust-phone');
    const addressInput = document.getElementById('ledger-cust-address');
    if (custId) {
        const cust = (getCustomerCache() || []).find(c => c.id === custId);
        if (phoneInput) phoneInput.value = cust?.phone || 'মোবাইল নেই';
        if (addressInput) addressInput.value = (cust?.zone ? `[${cust.zone}] ` : '') + (cust?.address || 'ঠিকানা নেই');
    } else {
        if (phoneInput) phoneInput.value = '';
        if (addressInput) addressInput.value = '';
    }
    updateLedgerLiveText(); loadRecentTransactions(null, custId, 'reset');
}

export function updateLedgerLiveText() {
    updateLiveTextUI();
}

export function renderRows(transactions, container, startBalance = null) {
    return renderRowsUI(transactions, container, stateRefs, startBalance);
}

export function renderLedger(container, params) {
    renderLedgerUI(container, params, {
        loadCustomersForDropdown,
        loadRecentTransactions,
        filterLedgerByCustomer
    });
    currentPage = 1; pageStack = []; balanceStack = []; lastVisibleDoc = null;
    customerSortedTxns = []; cachedCustomerId = null;
}

export async function saveTransaction() {
    return saveTransactionAction(editingRef, { filterLedgerByCustomer }, stateRefs);
}

export async function sendTxnSMS(id, name, date, v, bill, paid, due, custId) {
    return sendTxnSMSAction(id, name, date, v, bill, paid, due, custId, stateRefs);
}

export async function sendTxnWhatsApp(id, name, date, v, bill, paid, due, custId) {
    return sendTxnWhatsAppAction(id, name, date, v, bill, paid, due, custId, stateRefs);
}

export async function editTransaction(id, cid, date, v, b, p, rt, rf, notes = '', memoPhotoUrl = null, refMemoNo = '') {
    return editTransactionAction(id, cid, date, v, b, p, rt, rf, editingRef, notes, memoPhotoUrl, refMemoNo);
}

export async function deleteTransaction(id, cid, b, p) {
    return deleteTransactionAction(id, cid, b, p, { filterLedgerByCustomer });
}

export async function executePrint(txnId, layoutType) {
    return executePrintAction(txnId, layoutType);
}

export function choosePrintType(txnId) {
    return choosePrintTypeAction(txnId);
}

async function loadCustomersForDropdown() {
    let customers = getCustomerCache();
    if (!customers.length) {
        initCustomerCache();
        customers = await CustomerDAO.getAll('name', 'asc');
    }
    const sel = document.getElementById('ledger-customer-select');
    if (sel) {
        sel.innerHTML = '<option value="">-- সকল কাস্টমার --</option>' + customers.map(d => {
            const acc = d.accountNo ? `[${d.accountNo}] ` : '';
            return `<option value="${d.id}" data-due="${d.totalDue || 0}" data-phone="${d.phone || ''}" data-address="${d.address || ''}" data-zone="${d.zone || ''}" data-name="${d.name}" data-acc="${d.accountNo || ''}">${acc}${d.name}</option>`;
        }).join('');
    }
}

export function filterLedgerCustomerSearch(query = '') {
    filterCustomerCombobox(query, {
        inputId: 'ledger-cust-search-input',
        selectId: 'ledger-customer-select',
        dropdownId: 'ledger-cust-dropdown',
        onSelect: (id) => selectLedgerCustomer(id)
    });
}

export function selectLedgerCustomer(id) {
    const sel = document.getElementById('ledger-customer-select');
    const searchInput = document.getElementById('ledger-cust-search-input');
    const clearBtn = document.getElementById('ledger-cust-search-clear');
    const dropdown = document.getElementById('ledger-cust-dropdown');
    const phoneInput = document.getElementById('ledger-cust-phone');
    const addressInput = document.getElementById('ledger-cust-address');

    if (sel) sel.value = id;
    if (editingRef.id && editingRef.oldCid && editingRef.oldCid !== id && window.cancelLedgerEdit) window.cancelLedgerEdit(false);
    const cust = (getCustomerCache() || []).find(c => c.id === id);
    if (searchInput && cust) { searchInput.value = cust.name || ''; if (clearBtn) clearBtn.classList.remove('hidden'); }
    if (phoneInput) phoneInput.value = cust?.phone || 'মোবাইল নেই';
    if (addressInput) addressInput.value = (cust?.zone ? `[${cust.zone}] ` : '') + (cust?.address || 'ঠিকানা নেই');
    if (dropdown) dropdown.classList.add('hidden');

    filterLedgerByCustomer(id);
    updateLedgerLiveText();
}

export function clearLedgerCustomerSearch() {
    if (editingRef.id && window.cancelLedgerEdit) window.cancelLedgerEdit(false);
    const sel = document.getElementById('ledger-customer-select');
    if (sel) { sel.value = ''; filterLedgerByCustomer(''); }
    ['ledger-cust-search-input', 'ledger-cust-phone', 'ledger-cust-address'].forEach(k => { const el = document.getElementById(k); if (el) el.value = ''; });
    document.getElementById('ledger-cust-search-clear')?.classList.add('hidden');
    document.getElementById('ledger-cust-dropdown')?.classList.add('hidden');
    updateLedgerLiveText();
}

// Global API Bindings
if (typeof window !== 'undefined') {
    window._ledgerEditingRef = editingRef;
    window.cancelLedgerEdit = (showFeedback = true) => {
        editingRef.id = null; editingRef.oldCid = null; editingRef.oldBill = 0; editingRef.oldPaid = 0; editingRef.oldMemoPhotoUrl = null;
        window._ledgerEditingRef = editingRef;
        window._stagedLedgerMemo = null;
        const stagedChip = document.getElementById('ledger-staged-memo-chip');
        if (stagedChip) stagedChip.classList.add('hidden');
        const memoFileInput = document.getElementById('ledger-memo-file-input');
        if (memoFileInput) memoFileInput.value = '';
        const btn = document.getElementById('save-txn-btn');
        if (btn) { btn.innerText = 'এন্ট্রি সেভ করুন'; btn.className = 'm3-btn-primary rounded-xl h-10 px-8 text-xs font-bold shadow-md shadow-blue-600/20'; }
        document.getElementById('cancel-edit-txn-btn')?.classList.add('hidden');
        if (showFeedback) {
            ['ledger-bill', 'ledger-paid', 'ledger-voucher', 'ledger-notes', 'ledger-ref-memo'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
            if (window.resetLiveWords) { window.resetLiveWords('ledger-bill-words'); window.resetLiveWords('ledger-paid-words'); }
            updateLedgerLiveText(); showToast('এডিট বাতিল করা হয়েছে', 'info');
        }
    };
    window.viewMemoPhoto = async (txnId) => {
        let txn = stateRefs.currentLedgerTxnsMap?.[txnId];
        if (!txn || !txn.memoPhotoUrl) {
            try {
                txn = await TransactionDAO.getById(txnId);
            } catch (e) {
                console.error('Fetch txn error for memo photo:', e);
            }
        }
        if (!txn || !txn.memoPhotoUrl) {
            showToast('এই লেনদেনের কোনো স্ক্যান মেমো পাওয়া যায়নি', 'error');
            return;
        }
        const { openMemoViewerModal } = await import('./utils/memo-viewer-modal.js');
        await openMemoViewerModal({
            url: txn.memoPhotoUrl,
            voucherNo: txn.voucherNo,
            customerName: txn.customerName,
            date: txn.date,
            bill: txn.bill,
            paid: txn.paid,
            txnId: txn.id,
            onUpdated: () => {
                loadRecentTransactions(null, document.getElementById('ledger-customer-select')?.value);
            }
        });
    };
    window.openBulkMemoMatcherModal = async () => {
        const { openBulkMemoMatcherModal } = await import('./utils/bulk-memo-matcher.js');
        await openBulkMemoMatcherModal();
    };
    window.promptAttachMemo = async (txnId, voucherNo = '', customerName = '') => {
        const { openLateMemoUploadModal } = await import('./utils/memo-viewer-modal.js');
        await openLateMemoUploadModal(txnId, voucherNo, customerName, () => {
            showToast('মেমো সফলভাবে সংযুক্ত করা হয়েছে', 'success');
            loadRecentTransactions(null, document.getElementById('ledger-customer-select')?.value);
        });
    };
    Object.assign(window, {
        loadRecentTransactions, saveTransaction, sendTxnSMS, sendTxnWhatsApp, updateLedgerLiveText,
        filterLedgerByCustomer, editTransaction, deleteTransaction, executePrint, choosePrintType,
        filterLedgerCustomerSearch, selectLedgerCustomer, clearLedgerCustomerSearch, promptLinkMemoToLess
    });
    window.changeLedgerPage = async (dir) => { 
        const prevPage = currentPage; if (dir === 'next') currentPage++; else currentPage--; 
        try { await loadRecentTransactions(null, document.getElementById('ledger-customer-select')?.value, dir); } catch(e) { currentPage = prevPage; } 
    };
    window.toggleReceivedSection = () => { 
        const p = parseAmount(document.getElementById('ledger-paid')?.value || '0'); 
        document.getElementById('received-section')?.classList.toggle('hidden', p <= 0);
        document.getElementById('ledger-standalone-save-strip')?.classList.toggle('hidden', p > 0);
    };
    window.setReceivedType = (type) => { 
        ['Bank', 'Cash', 'Less'].forEach(k => { 
            const el = document.getElementById('recv-' + k.toLowerCase() + '-btn'); 
            if (el) { 
                if (k === type) { el.classList.add('bg-emerald-600', 'text-white'); el.classList.remove('text-slate-400', 'bg-blue-600'); } 
                else { el.classList.remove('bg-emerald-600', 'bg-blue-600', 'text-white'); el.classList.add('text-slate-400'); } 
            } 
        }); 
        const lbl = document.getElementById('lbl-recv-from');
        const wrapper = document.getElementById('recv-input-wrapper');
        if (lbl && wrapper) {
            if (type === 'Bank') {
                lbl.innerText = 'ব্যাংক অ্যাকাউন্ট (Bank Name)';
                wrapper.innerHTML = `<select id="ledger-received-from" class="m3-field py-1 text-xs bg-slate-950/80 h-9 flex-1 cursor-pointer">${window.cachedBanksHtml || '<option value="">-- ব্যাংক নির্বাচন করুন --</option>'}</select><button type="button" onclick="window.quickEditBank && window.quickEditBank()" class="w-9 h-9 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 rounded-xl transition-all flex items-center justify-center shrink-0 cursor-pointer" title="এডিট"><i class="fa-solid fa-pen text-xs"></i></button><button type="button" onclick="window.quickAddBank && window.quickAddBank()" class="w-9 h-9 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 rounded-xl transition-all flex items-center justify-center shrink-0 cursor-pointer" title="নতুন"><i class="fa-solid fa-plus text-xs"></i></button>`;
            } else if (type === 'Cash') {
                lbl.innerText = 'কার মাধ্যমে জমা (Cash Receiver)';
                wrapper.innerHTML = `<select id="ledger-received-from" class="m3-field py-1 text-xs bg-slate-950/80 h-9 flex-1 cursor-pointer">${window.cachedCashHtml || '<option value="">-- ক্যাশ রিসিভার নির্বাচন করুন --</option>'}</select><button type="button" onclick="window.quickEditCashCollector && window.quickEditCashCollector()" class="w-9 h-9 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 rounded-xl transition-all flex items-center justify-center shrink-0 cursor-pointer" title="এডিট"><i class="fa-solid fa-pen text-xs"></i></button><button type="button" onclick="window.quickAddCashCollector && window.quickAddCashCollector()" class="w-9 h-9 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 rounded-xl transition-all flex items-center justify-center shrink-0 cursor-pointer" title="নতুন"><i class="fa-solid fa-plus text-xs"></i></button>`;
            } else {
                lbl.innerHTML = `<span class="text-purple-400 font-bold">মূল মেমো নং ও ছাড়ের বিবরণ</span> <span class="text-[9px] text-purple-300/80 font-normal">(অফলাইন মেমো রেফারেন্স)</span>`;
                wrapper.innerHTML = `
                    <div class="flex gap-1.5 w-full items-center">
                        <input type="text" id="ledger-ref-memo" placeholder="মেমো নং (যেমন: 146)" class="w-28 bg-slate-950/90 border border-purple-500/50 rounded-xl h-9 px-2 text-xs font-mono font-black text-cyan-400 outline-none focus:border-purple-400 shrink-0 shadow-inner" title="কোন মূল মেমো থেকে লেস কাটা হচ্ছে">
                        <input type="text" id="ledger-received-from" placeholder="ছাড়/মাল ফেরতের বিবরণ..." class="m3-field py-1 text-xs bg-slate-950/80 h-9 flex-1">
                    </div>
                `;
            }
        }
    };
    window.Swal = Swal;
    window.quickSelectPaymentAccount = (type, accountName) => {
        document.getElementById('received-section')?.classList.remove('hidden');
        if (window.setReceivedType) window.setReceivedType(type);
        const sel = document.getElementById('ledger-received-from');
        if (sel) sel.value = accountName;
        document.getElementById('ledger-paid')?.focus();
        showToast(`[${type}] ${accountName} সিলেক্ট করা হয়েছে`, 'info');
    };
    initLedgerHotkeys();
}

document.addEventListener('click', (e) => {
    const d = document.getElementById('ledger-cust-dropdown');
    if (d && !d.contains(e.target) && e.target !== document.getElementById('ledger-cust-search-input')) d.classList.add('hidden');
});
