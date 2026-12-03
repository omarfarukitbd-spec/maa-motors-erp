import { TreasuryDAO } from './treasury-dao.js';
import {
    calculateTreasuryLedger,
    filterTreasuryTransactions,
    computePeriodSummary,
    formatMonthYearBangla
} from './treasury-calc.js';
import { setupTreasuryActions } from './treasury-actions.js';
import { printTreasuryReport, exportTreasuryExcel } from './treasury-print.js';
import { openTreasuryMonthlyYearlyModal } from './treasury-summary-modal.js';
import { formatAmountWithComma, formatAppDate, getDayOfWeekBangla, escapeHTML, toDBDate, showToast } from '../utils.js';

let rawTransactions = [];
let openingFund = { openingBalance: 46391562, openingDate: '2026-08-31' };
let unsubscribeListener = null;
let currentFilterPeriod = 'all'; // 'all' | 'this_month' | 'last_month' | 'this_year' | 'today' | 'month' | 'custom'
let currentCategoryFilter = 'all'; // 'all' | 'daily_expense' | 'collection' | 'special' | 'bank_sync'
let selectedMonthValue = '';
let customStartDate = '';
let customEndDate = '';

/**
 *  Render Master Treasury & Fund Flow UI View
 */
export async function renderTreasuryUI(container) {
    if (unsubscribeListener) {
        unsubscribeListener();
        unsubscribeListener = null;
    }

    // Reset filter state on fresh mount so UI & memory stay synchronized
    currentFilterPeriod = 'all';
    currentCategoryFilter = 'all';
    selectedMonthValue = '';
    customStartDate = '';
    customEndDate = '';

    container.innerHTML = getTreasuryTemplate();

    // Bind Action Handlers
    setupTreasuryActions(() => ({
        allTransactions: rawTransactions,
        openingFund
    }));

    // Bind Print & Export
    const getFilteredExportPayload = () => {
        const calc = calculateTreasuryLedger(rawTransactions, openingFund.openingBalance);
        const filtered = filterTreasuryTransactions(calc.transactions, {
            startDate: customStartDate,
            endDate: customEndDate,
            category: currentCategoryFilter
        });
        const isFiltered = currentFilterPeriod !== 'all' || currentCategoryFilter !== 'all';
        const periodKpis = computePeriodSummary(calc.transactions, filtered, openingFund.openingBalance, customStartDate, currentCategoryFilter);
        return {
            ledgerData: { transactions: filtered, kpis: calc.kpis, openingDate: openingFund.openingDate },
            filterInfo: {
                label: getFilterLabel(),
                openingDate: openingFund.openingDate,
                startDate: customStartDate,
                isFiltered,
                periodKpis,
                categoryFilter: currentCategoryFilter
            }
        };
    };

    window.treasuryHandlePrint = () => {
        const { ledgerData, filterInfo } = getFilteredExportPayload();
        printTreasuryReport(ledgerData, filterInfo);
    };

    window.treasuryHandleExcel = () => {
        const { ledgerData, filterInfo } = getFilteredExportPayload();
        exportTreasuryExcel(ledgerData, filterInfo);
    };

    const updatePeriodButtonStyles = (activePeriod) => {
        document.querySelectorAll('.tr-period-btn').forEach(b => {
            b.className = b.getAttribute('data-p') === activePeriod
                ? 'tr-period-btn px-3 py-1.5 rounded-lg text-xs font-black bg-amber-500 text-slate-950 shadow-sm cursor-pointer transition-all'
                : 'tr-period-btn px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer transition-all';
        });
    };

    window.treasurySetPeriod = (period) => {
        currentFilterPeriod = period;
        selectedMonthValue = '';
        const monthSel = document.getElementById('tr-month-select');
        if (monthSel) monthSel.value = '';
        updatePeriodButtonStyles(period);

        const todayObj = new Date();
        if (period === 'all') {
            customStartDate = ''; customEndDate = '';
        } else if (period === 'today') {
            customStartDate = customEndDate = toDBDate(todayObj);
        } else if (period === 'this_month') {
            const y = todayObj.getFullYear(), m = String(todayObj.getMonth() + 1).padStart(2, '0');
            customStartDate = `${y}-${m}-01`;
            customEndDate = toDBDate(todayObj);
        } else if (period === 'last_month') {
            const firstOfThis = new Date(todayObj.getFullYear(), todayObj.getMonth(), 1);
            const lastOfPrev = new Date(firstOfThis.getTime() - 86400000);
            const firstOfPrev = new Date(lastOfPrev.getFullYear(), lastOfPrev.getMonth(), 1);
            customStartDate = toDBDate(firstOfPrev);
            customEndDate = toDBDate(lastOfPrev);
        } else if (period === 'this_year') {
            const y = todayObj.getFullYear();
            customStartDate = `${y}-01-01`;
            customEndDate = `${y}-12-31`;
        }
        renderLedgerTable();
    };

    window.treasurySetMonth = (monthKey) => {
        if (!monthKey) {
            window.treasurySetPeriod('all');
            return;
        }
        currentFilterPeriod = 'month';
        selectedMonthValue = monthKey;
        updatePeriodButtonStyles('');
        const [yr, mo] = monthKey.split('-').map(Number);
        const lastDay = new Date(yr, mo, 0).getDate();
        customStartDate = `${monthKey}-01`;
        customEndDate = `${monthKey}-${String(lastDay).padStart(2, '0')}`;
        renderLedgerTable();
    };

    window.treasuryApplyDateRange = () => {
        const startRaw = document.getElementById('tr-start-date')?.value?.trim() || '';
        const endRaw = document.getElementById('tr-end-date')?.value?.trim() || '';
        if (!startRaw || !endRaw) {
            showToast('শুরুর এবং শেষের উভয় তারিখ দিন!', 'warning');
            return;
        }
        const sDb = toDBDate(startRaw);
        const eDb = toDBDate(endRaw);
        if (sDb > eDb) {
            showToast('শুরুর তারিখ শেষের তারিখের চেয়ে বড় হতে পারবে না!', 'error');
            return;
        }
        currentFilterPeriod = 'custom';
        selectedMonthValue = '';
        const monthSel = document.getElementById('tr-month-select');
        if (monthSel) monthSel.value = '';
        updatePeriodButtonStyles('');
        customStartDate = sDb;
        customEndDate = eDb;
        renderLedgerTable();
    };

    window.treasurySetCategory = (cat) => {
        currentCategoryFilter = cat || 'all';
        renderLedgerTable();
    };

    window.treasuryOpenMonthlyYearlyModal = async () => {
        const calc = calculateTreasuryLedger(rawTransactions, openingFund.openingBalance);
        await openTreasuryMonthlyYearlyModal(calc.transactions, (monthKey) => {
            const monthSel = document.getElementById('tr-month-select');
            if (monthSel) monthSel.value = monthKey;
            window.treasurySetMonth(monthKey);
        });
    };

    // Load Opening Fund & Listen to Transactions
    try {
        openingFund = await TreasuryDAO.getOpeningFund();
        if (openingFund.openingBalance === 46709275) {
            openingFund.openingBalance = 46391562;
            openingFund.openingDate = '2026-08-31';
            await TreasuryDAO.saveOpeningFund(46391562, '2026-08-31');
        }
        renderLedgerTable();
        unsubscribeListener = TreasuryDAO.listenAll((list) => {
            rawTransactions = list;
            renderLedgerTable();
        });
    } catch (e) {
        console.error('Treasury init error:', e);
        showToast('ট্রেজারি ডাটা লোড ব্যর্থ হয়েছে!', 'error');
    }
}

/**
 * Unsubscribe active Firestore realtime listener when navigating away
 */
export function unsubscribeTreasuryListener() {
    if (unsubscribeListener) {
        unsubscribeListener();
        unsubscribeListener = null;
    }
}

/**
 * Recalculates and updates KPI cards and Ledger table
 */
function renderLedgerTable() {
    const calculated = calculateTreasuryLedger(rawTransactions, openingFund.openingBalance);
    const kpis = calculated.kpis;

    // Update KPIs
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = `৳ ${formatAmountWithComma(v)}`; };
    setVal('tr-kpi-balance', kpis.currentBalance);
    setVal('tr-kpi-opening', kpis.openingBalance);
    setVal('tr-kpi-inflow', kpis.totalInflow);
    setVal('tr-kpi-outflow', kpis.totalOutflow);

    // Filter rows
    const filteredRows = filterTreasuryTransactions(calculated.transactions, {
        startDate: customStartDate,
        endDate: customEndDate,
        category: currentCategoryFilter
    });

    populateMonthDropdown(calculated.transactions);
    renderFilteredSummaryStrip(calculated.transactions, filteredRows, kpis.openingBalance);

    const tbody = document.getElementById('tr-ledger-tbody');
    if (!tbody) return;

    const showOpeningRow = currentCategoryFilter === 'all';
    const isDateFiltered = Boolean(customStartDate);
    const periodSummary = computePeriodSummary(calculated.transactions, filteredRows, kpis.openingBalance, customStartDate, currentCategoryFilter);
    const bfDisplayDate = isDateFiltered ? customStartDate : openingFund.openingDate;
    const bfDisplayTitle = isDateFiltered ? 'নির্বাচিত সময়কালের প্রারম্ভিক স্থিতি (B/F)' : '৩১ আগস্ট ২০২৬ সমাপনী স্থিতি (B/F)';
    const bfDisplayBalance = isDateFiltered ? periodSummary.openingBalance : kpis.openingBalance;

    let html = showOpeningRow ? `
        <tr class="bg-amber-950/20 border-b border-amber-500/20 font-bold">
            <td class="py-3 px-3 text-center text-slate-500">-</td>
            <td class="py-3 px-3 text-amber-300 font-mono text-xs whitespace-nowrap"><div class="font-bold">${formatAppDate(bfDisplayDate)}</div><div class="text-[10px] text-amber-400/80 font-medium font-sans">${getDayOfWeekBangla(bfDisplayDate)}</div></td>
            <td class="py-3 px-3 text-amber-400 font-black text-xs" colspan="2">
                <i class="fa-solid fa-vault text-amber-400 mr-1.5"></i>${bfDisplayTitle}
            </td>
            <td class="py-3 px-3 text-right text-slate-600 font-mono">-</td>
            <td class="py-3 px-3 text-right text-slate-600 font-mono">-</td>
            <td class="py-3 px-3 text-right text-emerald-400 font-mono font-black text-sm">৳ ${formatAmountWithComma(bfDisplayBalance)}</td>
            <td class="py-3 px-3 text-center text-slate-600">
                ${!isDateFiltered ? `<button onclick="window.treasuryEditOpeningFund()" class="text-slate-400 hover:text-amber-400 p-1 cursor-pointer" title="প্রারম্ভিক তহবিল এডিট"><i class="fa-solid fa-pen-to-square"></i></button>` : '-'}
            </td>
        </tr>
    ` : '';

    if (filteredRows.length === 0) {
        const isAnyFilter = currentFilterPeriod !== 'all' || currentCategoryFilter !== 'all';
        html += isAnyFilter ? `
            <tr>
                <td colspan="8" class="text-center py-10 text-slate-400">
                    <div class="max-w-md mx-auto space-y-2">
                        <i class="fa-solid fa-filter-circle-xmark text-2xl text-amber-400"></i>
                        <p class="font-bold text-xs text-slate-200">নির্বাচিত ফিল্টারে (${escapeHTML(getFilterLabel())}) কোনো লেনদেন পাওয়া যায়নি।</p>
                    </div>
                </td>
            </tr>
        ` : `
            <tr>
                <td colspan="8" class="text-center py-10 text-slate-400">
                    <div class="max-w-md mx-auto space-y-2.5">
                        <i class="fa-solid fa-calendar-check text-2xl text-amber-400"></i>
                        <p class="font-bold text-xs text-slate-200">৩১ আগস্ট ২০২৬ সমাপনী তহবিল: ৳ ${formatAmountWithComma(kpis.openingBalance)}</p>
                        <p class="text-[11px] text-slate-400">১ সেপ্টেম্বর ২০২৬ থেকে নতুন লেনদেন যুক্ত করতে উপরের বাটনগুলো ব্যবহার করুন।</p>
                        <div class="flex items-center justify-center gap-2 pt-1 flex-wrap">
                            <button onclick="window.treasuryOpenDailyCollection()" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md">
                                <i class="fa-solid fa-hand-holding-dollar"></i><span>+ দৈনিক কালেকশন</span>
                            </button>
                            <button onclick="window.treasuryOpenDailyExpense()" class="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md">
                                <i class="fa-solid fa-wallet"></i><span>- দৈনিক খরচ</span>
                            </button>
                            <button onclick="window.treasuryOpenBankSyncModal()" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md">
                                <i class="fa-solid fa-building-columns"></i><span>ব্যাংক সিঙ্ক</span>
                            </button>
                        </div>
                    </div>
                </td>
            </tr>
        `;
        tbody.innerHTML = html;
        return;
    }

    filteredRows.forEach((t, i) => {
        const isHighlight = t.isMonthEnd;
        const rowClass = isHighlight
            ? 'bg-amber-500/10 border-b border-amber-500/40 text-white'
            : 'border-b border-slate-800/80 hover:bg-slate-800/40 transition-colors';

        html += `
            <tr class="${rowClass}">
                <td class="py-2.5 px-3 text-center text-slate-400 text-xs font-mono">${i + 1}</td>
                <td class="py-2.5 px-3 text-slate-300 text-xs font-mono whitespace-nowrap"><div class="font-bold">${formatAppDate(t.date)}</div><div class="text-[10px] text-slate-400 font-medium font-sans">${getDayOfWeekBangla(t.date)}</div></td>
                <td class="py-2.5 px-3 font-bold text-xs text-white">
                    ${t.category === 'bank_sync' ? '<i class="fa-solid fa-building-columns text-blue-400 mr-1.5 text-[11px]" title="ব্যাংকিং লেজার থেকে সিঙ্ককৃত"></i>' : ''}${escapeHTML(t.title)}
                    ${isHighlight ? '<span class="ml-2 text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">মাস সমাপ্তি</span>' : ''}
                </td>
                <td class="py-2.5 px-3 text-slate-400 text-xs">${escapeHTML(t.note || '-')}</td>
                <td class="py-2.5 px-3 text-right font-mono font-black text-xs text-emerald-400">
                    ${t.isInflow ? '৳ ' + formatAmountWithComma(t.amount) : '-'}
                </td>
                <td class="py-2.5 px-3 text-right font-mono font-black text-xs text-red-400">
                    ${!t.isInflow ? '৳ ' + formatAmountWithComma(t.amount) : '-'}
                </td>
                <td class="py-2.5 px-3 text-right font-mono font-black text-xs sm:text-sm text-white">
                    ৳ ${formatAmountWithComma(t.runningBalance)}
                </td>
                <td class="py-2.5 px-3 text-center space-x-1 whitespace-nowrap">
                    <button onclick="window.treasuryOpenSpecialTransaction(${JSON.stringify(t).replace(/"/g, '&quot;')})" class="text-blue-400 hover:text-blue-300 p-1" title="এডিট"><i class="fa-solid fa-pen-to-square"></i></button>
                    <button onclick="window.treasuryDeleteItem('${t.id}', '${escapeHTML(t.title)}', ${t.amount})" class="text-red-400 hover:text-red-300 p-1" title="ডিলেট"><i class="fa-solid fa-trash"></i></button>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
}

function populateMonthDropdown(txns = []) {
    const sel = document.getElementById('tr-month-select');
    if (!sel) return;
    const monthsSet = new Set();
    const now = new Date();
    monthsSet.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    txns.forEach(t => {
        if (t.date && t.date.length >= 7) monthsSet.add(t.date.substring(0, 7));
    });
    const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));
    const currentVal = selectedMonthValue || '';
    sel.innerHTML = `<option value="">-- মাস নির্বাচন --</option>` + sortedMonths
        .map(m => `<option value="${m}" ${m === currentVal ? 'selected' : ''}>${formatMonthYearBangla(m)}</option>`)
        .join('');
}

function renderFilteredSummaryStrip(allTxns, filteredTxns, openingBal) {
    const strip = document.getElementById('tr-period-summary-strip');
    if (!strip) return;
    const isFiltered = currentFilterPeriod !== 'all' || currentCategoryFilter !== 'all';
    if (!isFiltered) {
        strip.classList.add('hidden');
        strip.innerHTML = '';
        return;
    }
    const summary = computePeriodSummary(allTxns, filteredTxns, openingBal, customStartDate, currentCategoryFilter);
    strip.classList.remove('hidden');
    strip.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 border border-amber-500/30 rounded-2xl px-4 py-2.5 text-xs">
            <div class="flex items-center gap-2 font-black text-amber-300">
                <i class="fa-solid fa-filter text-amber-400"></i>
                <span>${escapeHTML(getFilterLabel())}</span>
                <span class="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-bold text-[10px]">${summary.count} টি লেনদেন</span>
            </div>
            <div class="flex flex-wrap items-center gap-4 font-mono font-black">
                <span class="text-emerald-400">মোট ইনফ্লো (+): ৳ ${formatAmountWithComma(summary.totalInflow)}</span>
                <span class="text-red-400">মোট ব্যয় / খরচ (-): ৳ ${formatAmountWithComma(summary.totalOutflow)}</span>
                ${currentCategoryFilter === 'all' ? `<span class="text-white">সমাপনী স্থিতি: ৳ ${formatAmountWithComma(summary.currentBalance)}</span>` : ''}
            </div>
        </div>
    `;
}

function getFilterLabel() {
    let base = 'সব লেনদেন';
    if (currentFilterPeriod === 'this_month') base = 'চলতি মাস';
    else if (currentFilterPeriod === 'last_month') base = 'গত মাস';
    else if (currentFilterPeriod === 'this_year') base = `চলতি বছর (${new Date().getFullYear()})`;
    else if (currentFilterPeriod === 'today') base = 'আজকের দিন';
    else if (currentFilterPeriod === 'month' && selectedMonthValue) base = formatMonthYearBangla(selectedMonthValue);
    else if (currentFilterPeriod === 'custom') base = `${formatAppDate(customStartDate)} থেকে ${formatAppDate(customEndDate)}`;

    const catLabels = {
        daily_expense: 'শুধু দৈনিক খরচ',
        collection: 'শুধু দৈনিক কালেকশন',
        special: 'বিশেষ লেনদেন',
        bank_sync: 'ব্যাংক সিঙ্ক'
    };
    return currentCategoryFilter !== 'all' ? `${base} • ${catLabels[currentCategoryFilter] || currentCategoryFilter}` : base;
}

/**
 * Main HTML Template Skeleton
 */
function getTreasuryTemplate() {
    return `
        <div class="space-y-5">
            <!-- Top Header & Action Buttons -->
            <div class="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 bg-slate-900/90 border border-slate-800/80 p-4 rounded-3xl shadow-xl">
                <div class="flex items-center gap-3 min-w-0">
                    <span class="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-400 border border-amber-500/30 text-lg flex items-center justify-center shrink-0">
                        <i class="fa-solid fa-vault"></i>
                    </span>
                    <div class="min-w-0">
                        <h2 class="text-lg sm:text-xl font-black text-white leading-tight truncate">মাস্টার ট্রেজারি ও সেন্ট্রাল ফান্ড বহি</h2>
                        <p class="text-[11px] text-slate-400 truncate">মালিকের কেন্দ্রীয় মূলধন তহবিল ও লাইভ রানিং ব্যালেন্স লেজার</p>
                    </div>
                </div>
                <div class="flex items-center gap-1.5 flex-wrap">
                    <button onclick="window.treasuryOpenDailyCollection()" class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11.5px] font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/25 transition-all cursor-pointer">
                        <i class="fa-solid fa-hand-holding-dollar"></i><span>+ দৈনিক কালেকশন</span>
                    </button>
                    <button onclick="window.treasuryOpenDailyExpense()" class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11.5px] font-black bg-red-600 hover:bg-red-500 text-white shadow-md shadow-red-600/25 transition-all cursor-pointer">
                        <i class="fa-solid fa-wallet"></i><span>- দৈনিক খরচ</span>
                    </button>
                    <button onclick="window.treasuryOpenSpecialTransaction()" class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11.5px] font-black bg-indigo-600 hover:bg-indigo-500 text-white shadow-md transition-all cursor-pointer">
                        <i class="fa-solid fa-plus"></i><span>বিশেষ লেনদেন</span>
                    </button>
                    <button onclick="window.treasuryOpenBankSyncModal()" class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11.5px] font-black bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-600/25 transition-all cursor-pointer" title="ব্যাংকিং লেজার থেকে ১ ক্লিকে জমা ও উত্তোলন আমদানি করুন">
                        <i class="fa-solid fa-building-columns text-blue-200"></i><span>ব্যাংক ফান্ড সিঙ্ক</span>
                    </button>
                    <button onclick="window.treasuryEditOpeningFund()" class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11.5px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 transition-all cursor-pointer" title="প্রারম্ভিক তহবিল (B/F) সেট বা পরিবর্তন">
                        <i class="fa-solid fa-vault text-amber-400"></i><span>B/F</span>
                    </button>
                    <div class="inline-flex items-center bg-slate-950/70 border border-slate-800 rounded-xl p-0.5">
                        <button onclick="window.treasuryHandlePrint()" class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-bold text-slate-200 hover:bg-slate-800 cursor-pointer transition-all">
                            <i class="fa-solid fa-print text-amber-400"></i><span>প্রিন্ট</span>
                        </button>
                        <div class="w-px h-4 bg-slate-800"></div>
                        <button onclick="window.treasuryHandleExcel()" class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-bold text-slate-200 hover:bg-slate-800 cursor-pointer transition-all">
                            <i class="fa-solid fa-file-excel text-emerald-400"></i><span>এক্সেল</span>
                        </button>
                    </div>
                </div>
            </div>

            <!-- Top 4 KPI Cards -->
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div class="bg-gradient-to-br from-amber-950/40 via-slate-900 to-slate-950 border border-amber-500/30 p-4 rounded-2xl">
                    <span class="text-[11px] font-bold text-amber-400 uppercase tracking-wider">বর্তমান নেট ফান্ড স্থিতি</span>
                    <h3 id="tr-kpi-balance" class="text-lg sm:text-2xl font-black text-amber-300 font-mono mt-1">৳ ০</h3>
                </div>
                <div class="bg-slate-900/80 border border-slate-800 p-4 rounded-2xl hover:border-amber-500/40 transition-all">
                    <div class="flex items-center justify-between">
                        <span class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">প্রারম্ভিক তহবিল (B/F)</span>
                        <button onclick="window.treasuryEditOpeningFund()" class="text-xs text-amber-400 hover:text-amber-300 p-1 cursor-pointer" title="এডিট"><i class="fa-solid fa-pen-to-square"></i></button>
                    </div>
                    <h3 id="tr-kpi-opening" class="text-base sm:text-xl font-black text-slate-200 font-mono mt-1">৳ ০</h3>
                    <button onclick="window.treasuryEditOpeningFund()" class="mt-2 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 hover:bg-amber-500/30 flex items-center gap-1 cursor-pointer">
                        <i class="fa-solid fa-pen-to-square"></i><span>সেট বা পরিবর্তন</span>
                    </button>
                </div>
                <div class="bg-slate-900/80 border border-emerald-500/20 p-4 rounded-2xl">
                    <span class="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">মোট ফান্ড বৃদ্ধি (+)</span>
                    <h3 id="tr-kpi-inflow" class="text-base sm:text-xl font-black text-emerald-400 font-mono mt-1">৳ ০</h3>
                </div>
                <div class="bg-slate-900/80 border border-red-500/20 p-4 rounded-2xl">
                    <span class="text-[11px] font-bold text-red-400 uppercase tracking-wider">মোট ফান্ড বহির্গমন (-)</span>
                    <h3 id="tr-kpi-outflow" class="text-base sm:text-xl font-black text-red-400 font-mono mt-1">৳ ০</h3>
                </div>
            </div>

            <!-- Executive Period & Category Filter Bar -->
            <div class="flex flex-col gap-3 bg-slate-900/70 p-3.5 rounded-2xl border border-slate-800/90 shadow-lg">
                <!-- Row 1: Quick Segmented Periods + Monthly/Yearly Report Button -->
                <div class="flex items-center justify-between gap-2.5 flex-wrap">
                    <div class="inline-flex items-center gap-1 bg-slate-950/80 p-1 rounded-xl border border-slate-800 flex-wrap">
                        <button data-p="all" onclick="window.treasurySetPeriod('all')" class="tr-period-btn px-3 py-1.5 rounded-lg text-xs font-black bg-amber-500 text-slate-950 shadow-sm cursor-pointer transition-all">সব লেনদেন</button>
                        <button data-p="this_month" onclick="window.treasurySetPeriod('this_month')" class="tr-period-btn px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer transition-all">চলতি মাস</button>
                        <button data-p="last_month" onclick="window.treasurySetPeriod('last_month')" class="tr-period-btn px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer transition-all">গত মাস</button>
                        <button data-p="this_year" onclick="window.treasurySetPeriod('this_year')" class="tr-period-btn px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer transition-all">চলতি বছর</button>
                        <button data-p="today" onclick="window.treasurySetPeriod('today')" class="tr-period-btn px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer transition-all">আজ</button>
                    </div>
                    <button onclick="window.treasuryOpenMonthlyYearlyModal()" class="px-3.5 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-rose-500/20 to-amber-500/15 hover:from-rose-500/30 hover:to-amber-500/25 text-rose-300 border border-rose-500/35 flex items-center gap-2 cursor-pointer transition-all shadow-sm">
                        <i class="fa-solid fa-chart-column text-amber-400"></i><span>মাসিক / বাৎসরিক সামারি</span>
                    </button>
                </div>

                <!-- Row 2: Inline Month, Category & Date-to-Date Controls -->
                <div class="flex items-center justify-between gap-2.5 flex-wrap border-t border-slate-800/80 pt-2.5">
                    <div class="flex items-center gap-2 flex-wrap">
                        <div class="flex items-center gap-1.5 bg-slate-950/70 border border-slate-800 rounded-xl px-2.5 py-1">
                            <i class="fa-solid fa-calendar text-amber-400 text-[11px]"></i>
                            <select id="tr-month-select" onchange="window.treasurySetMonth(this.value)" class="bg-transparent text-slate-200 text-xs font-bold py-0.5 pr-1 cursor-pointer focus:outline-none">
                                <option value="" class="bg-slate-900">-- মাস নির্বাচন --</option>
                            </select>
                        </div>
                        <div class="flex items-center gap-1.5 bg-slate-950/70 border border-slate-800 rounded-xl px-2.5 py-1">
                            <i class="fa-solid fa-layer-group text-cyan-400 text-[11px]"></i>
                            <select id="tr-cat-select" onchange="window.treasurySetCategory(this.value)" class="bg-transparent text-slate-200 text-xs font-bold py-0.5 pr-1 cursor-pointer focus:outline-none">
                                <option value="all" class="bg-slate-900">সব ধরন</option>
                                <option value="daily_expense" class="bg-slate-900">শুধু দৈনিক খরচ (-)</option>
                                <option value="collection" class="bg-slate-900">শুধু দৈনিক কালেকশন (+)</option>
                                <option value="special" class="bg-slate-900">বিশেষ লেনদেন</option>
                                <option value="bank_sync" class="bg-slate-900">ব্যাংক সিঙ্ক</option>
                            </select>
                        </div>
                    </div>

                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-[11px] font-bold text-slate-400 whitespace-nowrap">তারিখ থেকে তারিখ:</span>
                        <div class="w-[145px] shrink-0">
                            <input type="text" id="tr-start-date" class="w-full bg-slate-950 border border-slate-700/90 text-slate-200 text-xs font-bold rounded-xl px-2.5 py-1.5 datepicker" placeholder="শুরুর তারিখ">
                        </div>
                        <span class="text-slate-500 text-xs font-black">—</span>
                        <div class="w-[145px] shrink-0">
                            <input type="text" id="tr-end-date" class="w-full bg-slate-950 border border-slate-700/90 text-slate-200 text-xs font-bold rounded-xl px-2.5 py-1.5 datepicker" placeholder="শেষ তারিখ">
                        </div>
                        <button onclick="window.treasuryApplyDateRange()" class="px-3.5 py-1.5 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-500 text-white cursor-pointer flex items-center gap-1.5 shadow-md shadow-blue-600/20 transition-all shrink-0">
                            <i class="fa-solid fa-magnifying-glass"></i><span>খুঁজুন</span>
                        </button>
                    </div>
                </div>
            </div>

            <!-- Live Filtered Period Summary Strip -->
            <div id="tr-period-summary-strip" class="hidden"></div>

            <!-- Main Live Ledger Table -->
            <div class="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                <div class="overflow-x-auto">
                    <table class="w-full text-left border-collapse">
                        <thead>
                            <tr class="bg-slate-950/80 border-b border-slate-800 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                <th class="py-3 px-3 text-center w-12">ক্রম</th>
                                <th class="py-3 px-3 w-28">তারিখ</th>
                                <th class="py-3 px-3">বিবরণ / একাউন্ট</th>
                                <th class="py-3 px-3">মন্তব্য / বিবরণ নোট</th>
                                <th class="py-3 px-3 text-right w-32">ইনফ্লো (+)</th>
                                <th class="py-3 px-3 text-right w-32">আউটফ্লো (-)</th>
                                <th class="py-3 px-3 text-right w-36">রানিং ব্যালেন্স</th>
                                <th class="py-3 px-3 text-center w-20">অ্যাকশন</th>
                            </tr>
                        </thead>
                        <tbody id="tr-ledger-tbody">
                            <tr><td colspan="8" class="text-center py-8 text-slate-500 font-bold text-xs"><i class="fa-solid fa-spinner fa-spin mr-2"></i>ডাটা লোড হচ্ছে...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    `;
}
