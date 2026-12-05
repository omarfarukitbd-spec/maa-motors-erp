/**
 * Dubai Procurement & Weekly Audit - Main UI Controller
 * Manages the authentic 2-column waterfall table with editable descriptions and separated assets.
 */
// ALLOW_LARGE_FILE (Critical Dubai Waterfall Accounting UI)

import { DubaiActions } from './dubai-audit-actions.js';
import { printDubaiAuditSheet } from './dubai-print.js';
import { getDubaiAuditMainTemplate, getDynamicHoldingRowHtml } from './dubai-audit-template.js';
import { DubaiMemoModal } from './dubai-memo-modal.js';
import { renderDubaiHistoryTable } from './dubai-audit-history.js';
import { initDubaiRemittanceModule, cleanupDubaiRemittance } from './dubai-remittance-ui.js';
import { initDubaiBDExpenseModule, cleanupDubaiBDExpense } from './dubai-bd-expense-ui.js';
import { initDubaiPortDutyModule, cleanupDubaiPortDuty } from './dubai-port-duty-ui.js';
import { initDubaiLCModule, cleanupDubaiLC } from './dubai-lc-ui.js';
import { initDubaiMasterSummaryModule, cleanupDubaiMasterSummary } from './dubai-master-summary-ui.js';
import { initNothiBookHub, cleanupNothiBookHub } from './dubai-nothi-hub.js';
import { mountNothiBannerBar } from './dubai-banner-editor-modal.js';
import { DubaiRemittanceDAO } from './dubai-remittance-dao.js';
import { computeAuditVarianceMetrics } from './dubai-capex-calc.js';
import { exportNothiRowsToExcel, confirmNothiAction, canViewNothiBook } from './dubai-nothi-helpers.js';
import { 
    formatAmountWithComma, parseAmount, safeRound, getTodayLocalDateString, 
    toDBDate, showToast, promptSecurityPin, getDayOfWeekBangla, formatAppDate,
    ensureOnline, hideGlobalAmountTooltip
} from '../utils.js';

let currentAuditId = null;
let hasAutoLoadedDb = false;
let isSavingAudit = false;
let auditHistory = [];
let dynamicHoldings = [
    { desc: 'আলতাফ জাবেদ', amount: 0, op: '-' }
];
let currentView = 'hub';
let currentRootContainer = null;
let auditConsignments = [];
let auditActiveConsignment = null;
let unsubAuditConsignments = null;
let activeAuditListenersConsId = null;

const getVal = id => safeRound(parseAmount(document.getElementById(id)?.value || 0));
const getTxt = (id, def = '') => document.getElementById(id)?.value?.trim() || def;
const setInp = (id, val = '') => { const el = document.getElementById(id); if (el) el.value = val; };

function cleanupAllNothiViews() {
    activeAuditListenersConsId = null;
    hasAutoLoadedDb = false;
    currentAuditId = null;
    DubaiActions.unsubscribe();
    if (unsubAuditConsignments) {
        unsubAuditConsignments();
        unsubAuditConsignments = null;
    }
    cleanupNothiBookHub();
    cleanupDubaiRemittance();
    cleanupDubaiBDExpense();
    cleanupDubaiPortDuty();
    cleanupDubaiLC();
    cleanupDubaiMasterSummary();
}

function mountNothiView(view, container) {
    if (!container) return;
    currentView = view;
    cleanupAllNothiViews();

    if (view === 'remittance') {
        initDubaiRemittanceModule(container);
    } else if (view === 'bd-expense') {
        initDubaiBDExpenseModule(container);
    } else if (view === 'port-duty') {
        initDubaiPortDutyModule(container);
    } else if (view === 'lc-bills') {
        initDubaiLCModule(container);
    } else if (view === 'audit') {
        renderDubaiAuditView(container);
    } else if (view === 'master-summary') {
        initDubaiMasterSummaryModule(container);
    } else {
        currentView = 'hub';
        initNothiBookHub(container);
    }
}

export async function renderDubaiProcurement(container, params = {}) {
    if (!container) return;
    if (!canViewNothiBook()) {
        cleanupAllNothiViews();
        container.innerHTML = `<div class="m3-card text-center font-bn py-12"><h2 class="text-xl font-bold text-red-500">অ্যাক্সেস ডিনাইড! আপনার নথি বুক দেখার অনুমতি নেই।</h2></div>`;
        return;
    }
    currentRootContainer = container;

    window.switchDubaiProcurementView = (view) => {
        if (!canViewNothiBook()) {
            showToast('আপনার নথি বুক দেখার অনুমতি নেই!', 'error', 'অনুমতি নেই');
            return;
        }
        hideGlobalAmountTooltip();
        mountNothiView(view || 'hub', currentRootContainer);
    };

    mountNothiView(params?.view || 'hub', container);
}

function renderDubaiAuditView(container) {
    currentAuditId = null;
    hasAutoLoadedDb = false;
    activeAuditListenersConsId = null;
    container.innerHTML = getDubaiAuditMainTemplate();

    DubaiMemoModal.init((total, memoRangeText) => {
        const purInp = document.getElementById('input-running-purchase');
        if (purInp) purInp.value = formatAmountWithComma(total);

        const memoDescInp = document.getElementById('desc-memos');
        if (memoDescInp && memoRangeText) memoDescInp.value = memoRangeText;

        const mStart = document.getElementById('modal-memo-start')?.value;
        const mEnd = document.getElementById('modal-memo-end')?.value;
        if (mStart) document.getElementById('memo-range-start').value = mStart;
        if (mEnd) document.getElementById('memo-range-end').value = mEnd;
        window.handleMemoRangeChange();
        window.handleRunningChange('purchase');
    });

    setupActionButtons();
    renderAuditBannerSlot();
    listenAuditConsignments();
    renderDynamicHoldings();
    window.handleMemoRangeChange();
    updateLiveWaterfall();
}

function renderAuditBannerSlot() {
    mountNothiBannerBar({
        slotId: 'audit-banner-slot',
        sectionKey: 'audit',
        getConsignment: () => auditActiveConsignment,
        getAllConsignments: () => auditConsignments,
        selectId: 'select-audit-consignment',
        showSelector: true,
        onConsignmentChange: (selectedId) => {
            auditActiveConsignment = auditConsignments.find(c => c.id === selectedId) || auditActiveConsignment;
            currentAuditId = null;
            hasAutoLoadedDb = false;
            auditHistory = [];
            renderDubaiHistoryTable('dubai-history-tbody', auditHistory);
            clearNewWeekFields();
            ['dubai-prev-rem-input', 'dubai-prev-pur-input', 'dubai-prev-exp-input', 'memo-range-start', 'memo-range-end', 'desc-memos'].forEach(id => setInp(id, ''));
            setPrevBaselineLockState(false);
            dynamicHoldings = [{ desc: 'আলতাফ জাবেদ', amount: 0, op: '-' }];
            DubaiMemoModal.setMemos([]);
            renderDynamicHoldings();
            window.handleMemoRangeChange?.();
            updateLiveWaterfall();
            renderAuditBannerSlot();
            listenToHistory();
        }
    });
}

function listenAuditConsignments() {
    if (unsubAuditConsignments) {
        unsubAuditConsignments();
        unsubAuditConsignments = null;
    }
    unsubAuditConsignments = DubaiRemittanceDAO.listenConsignments(list => {
        auditConsignments = list || [];
        if (auditConsignments.length > 0) {
            if (auditActiveConsignment?.id) {
                auditActiveConsignment = auditConsignments.find(c => c.id === auditActiveConsignment.id)
                    || auditConsignments.find(c => c.status === 'active')
                    || auditConsignments[0];
            } else {
                auditActiveConsignment = auditConsignments.find(c => c.status === 'active') || auditConsignments[0];
            }
        }
        renderAuditBannerSlot();
        const consId = auditActiveConsignment?.id || 'CONSIGNMENT-01';
        if (consId !== activeAuditListenersConsId) {
            listenToHistory();
        }
    });
}

function setupActionButtons() {
    const bindClick = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    [
        ['save', onSaveAuditClick],
        ['print', onPrintAuditClick],
        ['new', onNewAuditClick],
        ['roll-forward', () => onRollForwardClick(false)]
    ].forEach(([k, fn]) => {
        bindClick(`btn-dubai-${k}`, fn);
        bindClick(`btn-dubai-${k}-bottom`, fn);
    });

    bindClick('btn-dubai-export-excel', () => {
        const rows = auditHistory.map((a, idx) => {
            const vm = computeAuditVarianceMetrics(a);
            let custSum = 0;
            if (Array.isArray(a.personalHoldings)) {
                a.personalHoldings.forEach(h => {
                    const amt = safeRound(parseAmount(h.amount));
                    custSum = safeRound(h.op === '+' ? custSum - amt : custSum + amt);
                });
            }
            return [
                idx + 1,
                formatAppDate(a.weekEndDate),
                a.containerNo || '',
                safeRound(a.cumulativeRemittance || 0),
                safeRound(a.cumulativePurchaseTotal || 0),
                safeRound(a.cumulativeExpenseTotal || 0),
                vm.theoreticalCash,
                safeRound(a.marketAdvance || 0),
                safeRound(a.cashInHand || 0),
                safeRound(a.messBalance || 0),
                custSum,
                vm.totalPhysical,
                vm.variance,
                vm.statusLabel
            ];
        });
        const consTag = auditActiveConsignment?.id || 'CONSIGNMENT-01';
        exportNothiRowsToExcel({
            sheetName: 'Dubai_Weekly_Audit_0005',
            headers: [
                'নং', 'তারিখ', 'কনটেইনার আইডি', 'মোট টাকা পাঠানো (AED)',
                'মোট ক্রয় (AED)', 'মোট খরচ (AED)', 'থিওরিটিক্যাল ক্যাশ (AED)',
                'মার্কেট AD (AED)', 'নগদ ক্যাশ (AED)', 'মেছ ফান্ড (AED)',
                'কাস্টডিয়ান হিসাব (AED)', 'মোট বাস্তব সম্পদ (AED)',
                'পার্থক্য / ভ্যারিয়েন্স (+/- AED)', 'অডিট স্ট্যাটাস'
            ],
            rows,
            filename: `Nothi_0005_Dubai_Audit_${consTag}.xlsx`
        });
    });

    bindClick('btn-add-waterfall-holding', () => {
        dynamicHoldings.push({ desc: 'নতুন বিবরণ', amount: 0 });
        renderDynamicHoldings();
        updateLiveWaterfall();
    });

    const dateInp = document.getElementById('dubai-week-date');
    if (dateInp) {
        dateInp.dataset.lastDbDate = dateInp.value ? toDBDate(dateInp.value) : '';
        const handleDateChange = async () => {
            const val = dateInp.value;
            if (!val) return;
            const dbVal = toDBDate(val);
            if (dbVal === dateInp.dataset.lastDbDate) return;
            dateInp.dataset.lastDbDate = dbVal;

            const existing = auditHistory.find(a => toDBDate(a.weekEndDate) === dbVal);
            if (existing && existing.id !== currentAuditId) {
                const confirmed = await confirmNothiAction({
                    title: 'সংরক্ষিত অডিট লোড করবেন?',
                    text: `${formatAppDate(dbVal)} তারিখের একটি সংরক্ষিত অডিট পাওয়া গেছে। সেটি লোড করলে বর্তমান ফরমের তথ্য প্রতিস্থাপিত হবে।`,
                    confirmButtonText: 'হ্যাঁ, লোড করুন',
                    cancelButtonText: 'না, বর্তমান তথ্য রাখুন',
                    confirmButtonColor: '#0284c7'
                });
                if (confirmed) {
                    await window.loadDubaiAuditHistory(existing.id);
                    return;
                }
                if (currentAuditId) {
                    currentAuditId = null;
                }
            } else if (!existing) {
                if (currentAuditId) {
                    currentAuditId = null;
                }
                applyBaselineForDate(dbVal);
            }
            updateLiveWaterfall();
        };

        dateInp.addEventListener('change', handleDateChange);
    }
}

function setPrevBaselineLockState(locked) {
    ['dubai-prev-rem-input', 'dubai-prev-pur-input', 'dubai-prev-exp-input'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.readOnly = locked;
            el.classList.toggle('cursor-default', locked);
            if (locked) {
                el.classList.remove('bg-slate-900', 'border-sky-500');
            }
        }
    });
}

function resyncBaselineType(type) {
    const [, cId, rId] = AUDIT_FIELD_MAP[type] || [];
    const rText = document.getElementById(rId)?.value?.trim();
    const cText = document.getElementById(cId)?.value?.trim();
    if (rText && getVal(rId) > 0) {
        window.handleRunningChange(type);
    } else if (cText) {
        window.handleCumChange(type);
    }
}

function applyBaselineForDate(targetDbDate) {
    if (!targetDbDate) return;
    const prevAudit = auditHistory.find(a => toDBDate(a.weekEndDate) < targetDbDate);
    if (prevAudit) {
        const prevRem = prevAudit.cumulativeRemittance || 0;
        const prevPur = prevAudit.cumulativePurchaseTotal || 0;
        const prevExp = prevAudit.cumulativeExpenseTotal || 0;

        setInp('dubai-prev-rem-input', formatAmountWithComma(prevRem));
        setInp('dubai-prev-pur-input', formatAmountWithComma(prevPur));
        setInp('dubai-prev-exp-input', formatAmountWithComma(prevExp));

        setPrevBaselineLockState(true);

        if (prevAudit.memoRangeEnd) {
            const nextStart = parseInt(prevAudit.memoRangeEnd, 10) + 1;
            if (!isNaN(nextStart)) {
                setInp('memo-range-start', nextStart);
                window.handleMemoRangeChange?.();
            } else if (DubaiMemoModal.getMemos().length === 0 && !getTxt('memo-range-end')) {
                setInp('memo-range-start', '');
                setInp('memo-range-end', '');
                window.handleMemoRangeChange?.();
            }
        } else if (DubaiMemoModal.getMemos().length === 0 && !getTxt('memo-range-end')) {
            setInp('memo-range-start', '');
            setInp('memo-range-end', '');
            window.handleMemoRangeChange?.();
        }
    } else {
        ['dubai-prev-rem-input', 'dubai-prev-pur-input', 'dubai-prev-exp-input'].forEach(id => {
            setInp(id, '0');
        });
        setPrevBaselineLockState(false);
        if (DubaiMemoModal.getMemos().length === 0 && !getTxt('memo-range-end')) {
            setInp('memo-range-start', '');
            setInp('memo-range-end', '');
            window.handleMemoRangeChange?.();
        }
    }
    ['sent', 'purchase', 'expense'].forEach(resyncBaselineType);
    updateLiveWaterfall();
}

export function updateLiveWaterfall() {
    const prevRem = getVal('dubai-prev-rem-input'), prevPur = getVal('dubai-prev-pur-input'), prevExp = getVal('dubai-prev-exp-input');
    const cumSent = getVal('input-cum-sent'), cumPur = getVal('input-cum-purchase'), cumExp = getVal('input-cum-expense');
    const runSent = getVal('input-running-sent'), runPur = getVal('input-running-purchase'), runExp = getVal('input-running-expense');
    const mAd = getVal('val-market-ad'), cHand = getVal('val-cash-in-hand'), messBal = getVal('val-mess-balance');

    const hasNewEntries = (
        cumSent > 0 || runSent > 0 || cumPur > 0 || runPur > 0 ||
        cumExp > 0 || runExp > 0 || mAd > 0 || cHand > 0 || messBal > 0 ||
        dynamicHoldings.some(h => parseAmount(h.amount) > 0)
    );

    const effSent = cumSent > 0 ? cumSent : (runSent > 0 ? safeRound(prevRem + runSent) : prevRem);
    const effPur = cumPur > 0 ? cumPur : (runPur > 0 ? safeRound(prevPur + runPur) : prevPur);
    const effExp = cumExp > 0 ? cumExp : (runExp > 0 ? safeRound(prevExp + runExp) : prevExp);

    const sub1 = safeRound(effSent - effPur);
    const sub2 = safeRound(sub1 - effExp);
    const sub2_5 = safeRound(sub2 - mAd);
    const sub3 = safeRound(sub2_5 - cHand);
    const subMess = safeRound(sub3 - messBal);

    let holdingsNetSubtracted = 0;
    dynamicHoldings.forEach(h => {
        const amt = safeRound(parseAmount(h.amount));
        holdingsNetSubtracted = safeRound(h.op === '+' ? holdingsNetSubtracted - amt : holdingsNetSubtracted + amt);
    });
    const totalPhysical = safeRound(mAd + cHand + messBal + holdingsNetSubtracted);
    const vm = computeAuditVarianceMetrics({
        calculatedCashBalance: sub2,
        totalPhysicalAssets: totalPhysical
    });

    const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val !== 0 ? formatAmountWithComma(val) : '0';
    };

    const badgeEl = document.getElementById('final-variance-badge');
    const statusDescEl = document.getElementById('desc-final-status');
    const valFinalEl = document.getElementById('val-final-variance');

    if (!hasNewEntries) {
        ['subtotal-1', 'subtotal-2', 'subtotal-ad', 'subtotal-3', 'subtotal-mess', 'val-final-variance'].forEach(id => setTxt(id, 0));
        dynamicHoldings.forEach((_, idx) => setTxt(`dubai-holding-subtotal-${idx}`, 0));
        if (badgeEl) {
            badgeEl.className = 'px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold bg-slate-800 text-slate-400 border border-slate-700 flex items-center gap-1.5';
            badgeEl.innerHTML = '<i class="fa-solid fa-clock text-slate-400"></i><span>হিসাবের অপেক্ষায়</span>';
        }
        if (statusDescEl && !statusDescEl.dataset.custom) statusDescEl.value = '(হিসাবের অপেক্ষায়)';
        if (valFinalEl) valFinalEl.className = 'text-slate-400 font-bold';
    } else {
        setTxt('subtotal-1', sub1);
        setTxt('subtotal-2', sub2);
        setTxt('subtotal-ad', sub2_5);
        setTxt('subtotal-3', sub3);
        setTxt('subtotal-mess', subMess);

        let stepBal = subMess;
        dynamicHoldings.forEach((h, idx) => {
            const amt = safeRound(parseAmount(h.amount));
            const isPlus = h.op === '+';
            stepBal = safeRound(isPlus ? stepBal + amt : stepBal - amt);
            setTxt(`dubai-holding-subtotal-${idx}`, stepBal);
            const subEl = document.getElementById(`dubai-holding-subtotal-${idx}`);
            if (subEl) {
                subEl.className = `font-black ${stepBal >= 0 ? 'text-sky-400' : 'text-red-400'}`;
            }
            const lblEl = document.getElementById(`dubai-holding-equal-label-${idx}`);
            if (lblEl) {
                lblEl.textContent = 'অবশিষ্ট ব্যালেন্স:';
            }
        });

        const isDeficit = vm.statusKind === 'deficit';
        const isBalanced = vm.statusKind === 'balanced';
        if (valFinalEl) {
            valFinalEl.textContent = vm.variance > 0
                ? `+${formatAmountWithComma(vm.variance)}`
                : (vm.variance < 0 ? formatAmountWithComma(vm.variance) : '0');
            valFinalEl.className = `${isDeficit ? 'text-red-400' : (isBalanced ? 'text-sky-400' : 'text-emerald-400')} font-black`;
        }

        if (badgeEl) {
            badgeEl.className = `px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-black flex items-center gap-1.5 shadow-sm ${
                isDeficit
                    ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                    : (isBalanced ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40')
            }`;
            const iconHtml = isDeficit
                ? '<i class="fa-solid fa-triangle-exclamation text-red-400"></i>'
                : (isBalanced ? '<i class="fa-solid fa-circle-check text-sky-400"></i>' : '<i class="fa-solid fa-circle-check text-emerald-400"></i>');
            const badgeText = isBalanced ? 'সম্পূর্ণ মিল' : (isDeficit ? 'ক্যাশ ঘাটতি' : 'ক্যাশ বাড়তি');
            badgeEl.innerHTML = `${iconHtml}<span>${badgeText}</span>`;
        }
        if (statusDescEl && !statusDescEl.dataset.custom) {
            statusDescEl.value = vm.statusLabel;
        }
    }

    const dateVal = getTxt('dubai-week-date');
    const lblDate = document.getElementById('label-table-date');
    if (lblDate && dateVal) {
        const dbDate = toDBDate(dateVal);
        const dayBangla = getDayOfWeekBangla(dbDate) || 'বৃহস্পতিবার';
        lblDate.textContent = `তারিখ: ${formatAppDate(dbDate)} (${dayBangla})`;
    }
}

window.handleAssetDescChange = function(type) {
    if (type === 'ad') {
        const lblEl = document.getElementById('lbl-subtotal-ad');
        if (lblEl) lblEl.textContent = 'অবশিষ্ট ব্যালেন্স:';
    }
};

const AUDIT_FIELD_MAP = {
    sent: ['dubai-prev-rem-input', 'input-cum-sent', 'input-running-sent'],
    purchase: ['dubai-prev-pur-input', 'input-cum-purchase', 'input-running-purchase'],
    expense: ['dubai-prev-exp-input', 'input-cum-expense', 'input-running-expense']
};

window.handleDubaiWaterfallChange = function() {
    updateLiveWaterfall();
};

window.handleCumChange = function(type) {
    const [pId, cId, rId] = AUDIT_FIELD_MAP[type] || [];
    if (pId && cId && rId) {
        const cVal = getVal(cId), pVal = getVal(pId), runInp = document.getElementById(rId);
        if (runInp) {
            const hasText = Boolean(document.getElementById(cId)?.value.trim());
            runInp.value = (cVal >= pVal && hasText) 
                ? (safeRound(cVal - pVal) > 0 ? formatAmountWithComma(safeRound(cVal - pVal)) : '') 
                : '';
        }
    }
    updateLiveWaterfall();
};

window.handleRunningChange = function(type) {
    const [pId, cId, rId] = AUDIT_FIELD_MAP[type] || [];
    if (pId && cId && rId) {
        const rVal = getVal(rId), pVal = getVal(pId), cumInp = document.getElementById(cId);
        if (cumInp) {
            const hasText = Boolean(document.getElementById(rId)?.value.trim());
            cumInp.value = (rVal > 0 && hasText) ? formatAmountWithComma(safeRound(pVal + rVal)) : '';
        }
    }
    updateLiveWaterfall();
};

window.handlePrevBaselineChange = function(type) {
    window.handleCumChange(type);
};

window.toggleUnlockPrevBaseline = async function(type) {
    const map = { sent: 'dubai-prev-rem-input', purchase: 'dubai-prev-pur-input', expense: 'dubai-prev-exp-input' };
    const el = document.getElementById(map[type]);
    if (el) {
        if (el.readOnly) {
            const pinOk = await promptSecurityPin('পূর্ববর্তী অডিট ব্যালেন্স আনলক');
            if (!pinOk) return;
        }
        el.readOnly = !el.readOnly;
        el.classList.toggle('cursor-default', el.readOnly);
        el.classList.toggle('bg-slate-900', !el.readOnly);
        el.classList.toggle('border-sky-500', !el.readOnly);
        if (!el.readOnly) el.focus();
        showToast(el.readOnly ? 'পূর্বের ব্যালেন্স লক করা হয়েছে' : 'পূর্বের ব্যালেন্স সম্পাদনের জন্য প্রস্তুত', 'info');
    }
};

window.handleMemoRangeChange = function() {
    const startInp = document.getElementById('memo-range-start');
    const endInp = document.getElementById('memo-range-end');
    const badgeEl = document.getElementById('memo-auto-count-badge');
    const descEl = document.getElementById('desc-memos');

    const startVal = parseInt(startInp?.value, 10);
    const endVal = parseInt(endInp?.value, 10);

    if (!isNaN(startVal) && !isNaN(endVal) && endVal >= startVal) {
        const count = endVal - startVal + 1;
        if (badgeEl) {
            badgeEl.className = 'px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[10px] font-bold whitespace-nowrap';
            badgeEl.textContent = `${count}টি মেমো`;
        }
        if (descEl) descEl.value = `মেমো নং: (${startVal}-${endVal}) = ${count}টি`;
        setInp('modal-memo-start', startVal);
        setInp('modal-memo-end', endVal);
    } else if (!isNaN(startVal) && (!endInp?.value || isNaN(endVal))) {
        if (badgeEl) {
            badgeEl.className = 'px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-400 text-[10px] font-bold whitespace-nowrap';
            badgeEl.textContent = `শুরু: ${startVal}`;
        }
        if (descEl) descEl.value = `মেমো নং: ${startVal} থেকে...`;
        setInp('modal-memo-start', startVal);
        setInp('modal-memo-end', '');
    } else if (!isNaN(startVal) && !isNaN(endVal) && endVal < startVal) {
        if (badgeEl) {
            badgeEl.className = 'px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 text-[10px] font-bold whitespace-nowrap';
            badgeEl.textContent = 'ভুল রেঞ্জ';
        }
        if (descEl) descEl.value = 'মেমো নং: ভুল ক্রম';
    } else {
        if (badgeEl) {
            badgeEl.className = 'px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] font-bold whitespace-nowrap';
            badgeEl.textContent = '০টি মেমো';
        }
        if (descEl) descEl.value = '';
        setInp('modal-memo-start', '');
        setInp('modal-memo-end', '');
    }
};

window.openDubaiMemoDetailsModal = function() {
    const startVal = parseInt(document.getElementById('memo-range-start')?.value, 10);
    const endVal = parseInt(document.getElementById('memo-range-end')?.value, 10);
    if (!isNaN(startVal) && !isNaN(endVal) && endVal >= startVal) {
        setInp('modal-memo-start', startVal);
        setInp('modal-memo-end', endVal);
        DubaiMemoModal.generateMemos();
    } else if (!isNaN(startVal)) {
        setInp('modal-memo-start', startVal);
        setInp('modal-memo-end', '');
        const curMemos = DubaiMemoModal.getMemos();
        if (curMemos.length > 0 && String(curMemos[0].memoNo) !== String(startVal)) {
            DubaiMemoModal.setMemos([]);
        }
    }
    DubaiMemoModal.toggle(true);
};

window.addDubaiHoldingPreset = function(presetName) {
    dynamicHoldings.push({ desc: presetName, amount: 0, op: '-' });
    renderDynamicHoldings();
    updateLiveWaterfall();
};

window.toggleDubaiHoldingOp = function(idx) {
    if (dynamicHoldings[idx]) {
        dynamicHoldings[idx].op = dynamicHoldings[idx].op === '+' ? '-' : '+';
        renderDynamicHoldings();
        updateLiveWaterfall();
    }
};

function clearNewWeekFields() {
    ['input-cum-sent', 'input-cum-purchase', 'input-cum-expense',
     'input-running-sent', 'input-running-purchase', 'input-running-expense',
     'val-market-ad', 'val-cash-in-hand', 'val-mess-balance'].forEach(id => setInp(id, ''));
    setInp('desc-ad', 'মার্কেট এডভান্স (AD)');
    setInp('desc-cash', 'নগদ ক্যাশ আছে (Cash in Hand)');
    setInp('desc-mess', 'মেছ ফান্ড / মেস ব্যালেন্স (Mess Fund)');
}

function renderDynamicHoldings() {
    const cont = document.getElementById('dubai-dynamic-holdings-container');
    if (cont) cont.innerHTML = dynamicHoldings.map((h, idx) => getDynamicHoldingRowHtml(h, idx)).join('');
}

window.handleDubaiHoldingDescChange = function(idx, val) {
    if (dynamicHoldings[idx]) {
        dynamicHoldings[idx].desc = String(val).trim();
        const lblEl = document.getElementById(`dubai-holding-equal-label-${idx}`);
        if (lblEl) lblEl.textContent = 'অবশিষ্ট ব্যালেন্স:';
    }
};

window.handleDubaiHoldingAmtChange = function(idx, val) {
    if (dynamicHoldings[idx]) {
        dynamicHoldings[idx].amount = safeRound(parseAmount(val));
        updateLiveWaterfall();
    }
};

window.removeDubaiHoldingRow = async function(idx) {
    if (dynamicHoldings[idx]) {
        const amt = safeRound(parseAmount(dynamicHoldings[idx].amount));
        if (amt > 0) {
            const pinOk = await promptSecurityPin(`${dynamicHoldings[idx].desc || 'হিসাব'} এন্ট্রি মুছে ফেলা`);
            if (!pinOk) return;
        }
        dynamicHoldings.splice(idx, 1);
        renderDynamicHoldings();
        updateLiveWaterfall();
    }
};

function advanceDateByDays(dbDateStr, days = 7) {
    try {
        const parts = String(toDBDate(dbDateStr)).split('-');
        if (parts.length !== 3) return '';
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10) + days);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } catch (e) {
        console.error('Date advance error:', e);
        return '';
    }
}

// --- Actions & History Handlers ---
async function onRollForwardClick(silent = false) {
    const curDateVal = getTxt('dubai-week-date');
    const targetDbDate = curDateVal ? toDBDate(curDateVal) : null;
    const consId = auditActiveConsignment?.id || 'CONSIGNMENT-01';
    const isCurrentDateSaved = Boolean(currentAuditId || (targetDbDate && auditHistory.some(a => toDBDate(a.weekEndDate) === targetDbDate)));

    let latest = null;
    if (isCurrentDateSaved && auditHistory.length > 0) {
        // Roll forward from the latest saved audit (including today's if today is already saved!)
        latest = auditHistory[0];
    } else if (targetDbDate && auditHistory.length > 0) {
        latest = auditHistory.find(a => toDBDate(a.weekEndDate) < targetDbDate);
    }
    if (!latest) {
        latest = await DubaiActions.rollForward(isCurrentDateSaved ? null : targetDbDate, consId);
    }
    if (!latest) return;
    currentAuditId = null;

    const prevRem = latest.cumulativeRemittance || 0;
    const prevPur = latest.cumulativePurchaseTotal || 0;
    const prevExp = latest.cumulativeExpenseTotal || 0;

    [['dubai-prev-rem-input', prevRem], ['dubai-prev-pur-input', prevPur], ['dubai-prev-exp-input', prevExp]].forEach(([id, v]) => {
        setInp(id, formatAmountWithComma(v));
    });
    setPrevBaselineLockState(true);

    clearNewWeekFields();

    if ((!curDateVal || isCurrentDateSaved) && latest.weekEndDate) {
        const nextDb = advanceDateByDays(latest.weekEndDate, 7);
        if (nextDb) {
            setInp('dubai-week-date', nextDb);
            const dateEl = document.getElementById('dubai-week-date');
            if (dateEl) dateEl.dataset.lastDbDate = nextDb;
            const fp = dateEl?._flatpickr;
            if (fp) fp.setDate(nextDb, false);
        }
    }

    if (latest.memoRangeEnd) {
        const nextStart = parseInt(latest.memoRangeEnd, 10) + 1;
        if (!isNaN(nextStart)) {
            setInp('memo-range-start', nextStart);
            setInp('memo-range-end', '');
            window.handleMemoRangeChange?.();
        } else {
            setInp('memo-range-start', '');
            setInp('memo-range-end', '');
            window.handleMemoRangeChange?.();
        }
    } else {
        setInp('memo-range-start', '');
        setInp('memo-range-end', '');
        window.handleMemoRangeChange?.();
    }

    dynamicHoldings = [{ desc: 'আলতাফ জাবেদ', amount: 0, op: '-' }];
    renderDynamicHoldings();
    DubaiMemoModal.setMemos([]);
    updateLiveWaterfall();
    if (!silent) showToast(`পূর্ববর্তী অডিট (${formatAppDate(latest.weekEndDate)}) থেকে ব্যালেন্স ও পরবর্তী মেমো লক করা হয়েছে।`, 'success');
}

async function onSaveAuditClick() {
    if (isSavingAudit) return;
    if (!ensureOnline('দুবাই সাপ্তাহিক অডিট সংরক্ষণ')) return;
    if (currentAuditId) {
        const pinOk = await promptSecurityPin('সংরক্ষিত অডিট সংশোধন ও পুনরায় সংরক্ষণ');
        if (!pinOk) return;
    }

    isSavingAudit = true;
    const saveBtns = ['btn-dubai-save', 'btn-dubai-save-bottom'].map(id => document.getElementById(id)).filter(Boolean);
    const origHtmls = saveBtns.map(b => b.innerHTML);
    saveBtns.forEach(b => {
        b.disabled = true;
        b.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i>সংরক্ষণ হচ্ছে...';
    });

    try {
        window.handleMemoRangeChange?.();
        const payload = buildCurrentAuditObject();
        if (currentAuditId) payload.id = currentAuditId;
        const memos = DubaiMemoModal.getMemos();
        const savedId = await DubaiActions.saveAudit(payload, memos);
        if (savedId) {
            currentAuditId = savedId;
            if (payload.memoRangeEnd) {
                const nextMemo = parseInt(payload.memoRangeEnd, 10) + 1;
                const startInp = document.getElementById('memo-range-start');
                if (startInp && !isNaN(nextMemo)) startInp.placeholder = String(nextMemo);
            }
        }
    } finally {
        isSavingAudit = false;
        saveBtns.forEach((b, idx) => {
            b.disabled = false;
            b.innerHTML = origHtmls[idx];
        });
    }
}

function onPrintAuditClick() {
    printDubaiAuditSheet(buildCurrentAuditObject(), DubaiMemoModal.getMemos(), [], [], auditActiveConsignment);
}

function buildCurrentAuditObject() {
    const prevRem = getVal('dubai-prev-rem-input'), prevPur = getVal('dubai-prev-pur-input'), prevExp = getVal('dubai-prev-exp-input');
    let cumSent = getVal('input-cum-sent'), cumPur = getVal('input-cum-purchase'), cumExp = getVal('input-cum-expense');
    let runningSent = getVal('input-running-sent'), runningPur = getVal('input-running-purchase'), runningExp = getVal('input-running-expense');

    const syncVal = (cum, run, prev) => {
        let c = cum, r = run;
        if (c === 0 && r > 0) c = safeRound(prev + r);
        else if (c === 0 && r === 0) c = prev;
        if (r === 0 && c > prev) r = safeRound(c - prev);
        return [c, r];
    };
    [cumSent, runningSent] = syncVal(cumSent, runningSent, prevRem);
    [cumPur, runningPur] = syncVal(cumPur, runningPur, prevPur);
    [cumExp, runningExp] = syncVal(cumExp, runningExp, prevExp);

    const marketAd = getVal('val-market-ad');
    const cashInHand = getVal('val-cash-in-hand');
    const messBal = getVal('val-mess-balance');

    let holdingsNetSubtracted = 0;
    dynamicHoldings.forEach(h => {
        const amt = safeRound(parseAmount(h.amount));
        holdingsNetSubtracted = safeRound(h.op === '+' ? holdingsNetSubtracted - amt : holdingsNetSubtracted + amt);
    });

    const theoreticalCash = safeRound(cumSent - cumPur - cumExp);
    const totalPhysical = safeRound(marketAd + cashInHand + messBal + holdingsNetSubtracted);
    const vm = computeAuditVarianceMetrics({
        calculatedCashBalance: theoreticalCash,
        totalPhysicalAssets: totalPhysical
    });

    const mStart = getTxt('memo-range-start');
    const mEnd = getTxt('memo-range-end');
    const mStartNum = parseInt(mStart, 10);
    const mEndNum = parseInt(mEnd, 10);
    const memoCount = (!isNaN(mStartNum) && !isNaN(mEndNum) && mEndNum >= mStartNum)
        ? (mEndNum - mStartNum + 1)
        : (!isNaN(mStartNum) ? 1 : 0);

    return {
        consignmentId: auditActiveConsignment?.id || 'CONSIGNMENT-01',
        containerNo: getTxt('dubai-container-no', 'CT-2026-DXB-01'),
        weekEndDate: toDBDate(getTxt('dubai-week-date', getTodayLocalDateString())),
        note: getTxt('dubai-audit-note'),
        descriptions: {
            sent: getTxt('desc-sent', 'বৃহস্পতিবার পর্যন্ত টাকা পাঠানো'), purchase: getTxt('desc-purchase', 'সর্বমোট মাল ক্রয়'),
            memos: getTxt('desc-memos'), expense: getTxt('desc-expense', 'সর্বমোট খরচ'),
            ad: getTxt('desc-ad', 'মার্কেট এডভান্স (AD)'), cash: getTxt('desc-cash', 'নগদ ক্যাশ আছে (Cash in Hand)'),
            mess: getTxt('desc-mess', 'মেছ ফান্ড / মেস ব্যালেন্স (Mess Fund)'),
            status: getTxt('desc-final-status', vm.statusLabel)
        },
        memoRangeStart: mStart, memoRangeEnd: mEnd, memoCount,
        prevRemittance: prevRem, weeklyRemittanceTotal: runningSent, cumulativeRemittance: cumSent,
        prevPurchaseTotal: prevPur, weeklyPurchaseTotal: runningPur, cumulativePurchaseTotal: cumPur,
        prevExpenseTotal: prevExp, weeklyExpenseTotal: runningExp, cumulativeExpenseTotal: cumExp,
        marketAdvance: marketAd, cashInHand: cashInHand, messBalance: messBal,
        personalHoldings: dynamicHoldings.map(h => ({
            desc: h.desc || h.name || '',
            name: h.name || h.desc || '',
            amount: safeRound(parseAmount(h.amount)),
            op: h.op === '+' ? '+' : '-'
        })),
        totalPhysicalAssets: totalPhysical, calculatedCashBalance: theoreticalCash,
        varianceAmount: vm.variance, status: 'CLOSED'
    };
}

async function onNewAuditClick() {
    const hasUnsaved = (getVal('input-cum-sent') > 0 || getVal('input-running-sent') > 0 || getVal('input-cum-purchase') > 0 || getVal('input-running-purchase') > 0);
    if (hasUnsaved && !currentAuditId) {
        const confirmed = await confirmNothiAction({
            title: 'নতুন ব্ল্যাঙ্ক অডিট?',
            text: 'চলতি অডিটের ডাটা মুছে নতুন ফাঁকা ফরম তৈরি হবে। আপনি কি নিশ্চিত?',
            confirmButtonText: 'হ্যাঁ, নতুন ফরম',
            cancelButtonText: 'না, বাতিল',
            confirmButtonColor: '#0284c7'
        });
        if (!confirmed) return;
    }
    currentAuditId = null;
    const todayDb = toDBDate(getTodayLocalDateString());
    const latestAudit = auditHistory.length > 0 ? auditHistory[0] : null;
    let targetNewDb = todayDb;
    if (latestAudit && toDBDate(latestAudit.weekEndDate) >= todayDb) {
        targetNewDb = advanceDateByDays(latestAudit.weekEndDate, 7) || todayDb;
    }
    setInp('dubai-week-date', targetNewDb);
    const dateEl = document.getElementById('dubai-week-date');
    if (dateEl) dateEl.dataset.lastDbDate = targetNewDb;
    const fp = dateEl?._flatpickr;
    if (fp) fp.setDate(targetNewDb, false);

    ['dubai-audit-note', 'memo-range-start', 'memo-range-end', 'desc-memos'].forEach(id => setInp(id, ''));
    clearNewWeekFields();
    applyBaselineForDate(targetNewDb);

    const badgeEl = document.getElementById('memo-auto-count-badge');
    if (badgeEl) badgeEl.textContent = '০টি মেমো';
    dynamicHoldings = [{ desc: 'আলতাফ জাবেদ', amount: 0, op: '-' }];
    DubaiMemoModal.setMemos([]);
    renderDynamicHoldings();
    updateLiveWaterfall();
    showToast('নতুন সপ্তাহের অডিট প্রস্তুত (পূর্ববর্তী ব্যালেন্স রোল-ফরওয়ার্ড সহ)', 'info');
}

function listenToHistory() {
    const consId = auditActiveConsignment?.id || 'CONSIGNMENT-01';
    activeAuditListenersConsId = consId;
    DubaiActions.listenAudits(audits => {
        if (consId !== activeAuditListenersConsId) return;
        auditHistory = audits;
        renderDubaiHistoryTable('dubai-history-tbody', auditHistory);
        if (!hasAutoLoadedDb && !currentAuditId && audits.length > 0) {
            hasAutoLoadedDb = true;
            onRollForwardClick(true);
        }
    }, consId);
}

window.loadDubaiAuditHistory = async function(id) {
    const data = await DubaiActions.loadAudit(id);
    if (!data) return;
    const { audit, memos } = data;

    currentAuditId = audit.id;
    setInp('dubai-container-no', audit.containerNo || 'CT-2026-DXB-01');
    const dbDate = toDBDate(audit.weekEndDate);
    const formattedDate = formatAppDate(dbDate);
    setInp('dubai-week-date', dbDate);
    const dateEl = document.getElementById('dubai-week-date');
    if (dateEl) dateEl.dataset.lastDbDate = dbDate;
    const fp = dateEl?._flatpickr;
    if (fp) fp.setDate(dbDate, false);
    setInp('dubai-audit-note', audit.note || '');

    if (audit.descriptions) {
        ['sent', 'purchase', 'memos', 'expense', 'ad', 'cash', 'mess', 'status'].forEach(k => {
            if (audit.descriptions[k]) setInp(`desc-${k}`, audit.descriptions[k]);
        });
        if (window.handleAssetDescChange) {
            window.handleAssetDescChange('ad', audit.descriptions.ad || '');
            window.handleAssetDescChange('cash', audit.descriptions.cash || '');
        }
    } else {
        setInp('desc-ad', 'মার্কেট এডভান্স (AD)');
        setInp('desc-cash', 'নগদ ক্যাশ আছে (Cash in Hand)');
        setInp('desc-mess', 'মেছ ফান্ড / মেস ব্যালেন্স (Mess Fund)');
    }

    setInp('memo-range-start', audit.memoRangeStart || '');
    setInp('memo-range-end', audit.memoRangeEnd || '');
    window.handleMemoRangeChange?.();

    [['dubai-prev-rem-input', audit.prevRemittance], ['dubai-prev-pur-input', audit.prevPurchaseTotal], ['dubai-prev-exp-input', audit.prevExpenseTotal],
     ['input-cum-sent', audit.cumulativeRemittance], ['input-cum-purchase', audit.cumulativePurchaseTotal], ['input-cum-expense', audit.cumulativeExpenseTotal],
     ['input-running-sent', audit.weeklyRemittanceTotal], ['input-running-purchase', audit.weeklyPurchaseTotal], ['input-running-expense', audit.weeklyExpenseTotal],
     ['val-market-ad', audit.marketAdvance], ['val-cash-in-hand', audit.cashInHand], ['val-mess-balance', audit.messBalance]
    ].forEach(([id, val]) => setInp(id, formatAmountWithComma(val || 0)));
    setPrevBaselineLockState(true);

    dynamicHoldings = Array.isArray(audit.personalHoldings) && audit.personalHoldings.length > 0
        ? audit.personalHoldings.map(h => ({
            desc: h.desc || h.name || '',
            name: h.name || h.desc || '',
            amount: safeRound(parseAmount(h.amount)),
            op: h.op === '+' ? '+' : '-'
        }))
        : [{ desc: 'আলতাফ / জাবেদ', amount: 0, op: '-' }];
    renderDynamicHoldings();

    DubaiMemoModal.setMemos(Array.isArray(memos) ? memos : []);

    updateLiveWaterfall();
    showToast(`অডিট লোড করা হয়েছে (${formattedDate})`, 'info');
};

window.printDubaiAuditHistory = async function(id) {
    const data = await DubaiActions.loadAudit(id);
    if (!data) return;
    const matchedCons = auditConsignments.find(c => c.id === (data.audit.consignmentId || 'CONSIGNMENT-01')) || auditActiveConsignment;
    printDubaiAuditSheet(data.audit, data.memos || [], [], [], matchedCons);
};

window.deleteDubaiAuditHistory = async function(id) {
    const snapshot = auditHistory.find(a => a.id === id) || null;
    const deleted = await DubaiActions.deleteAudit(id, snapshot);
    if (deleted && currentAuditId === id) onNewAuditClick();
};

window.focusNextDubaiTableInput = function(currentId) {
    const seq = ['input-running-sent', 'input-running-purchase', 'input-running-expense', 'val-market-ad', 'val-cash-in-hand', 'val-mess-balance'];
    const idx = seq.indexOf(currentId);
    if (idx !== -1 && idx < seq.length - 1) {
        const nextEl = document.getElementById(seq[idx + 1]);
        if (nextEl) { nextEl.focus(); if (nextEl.select) nextEl.select(); return; }
    }
    if (currentId === 'val-mess-balance') {
        const firstHold = document.getElementById('dubai-holding-amt-0') || document.querySelector('#dubai-dynamic-holdings-container input[type="text"]:not([readonly])');
        if (firstHold) { firstHold.focus(); if (firstHold.select) firstHold.select(); return; }
        document.getElementById('btn-dubai-save')?.focus();
    }
};

window.focusNextHoldingInput = function(idx) {
    const nextHold = document.getElementById(`dubai-holding-amt-${idx + 1}`);
    if (nextHold) {
        nextHold.focus();
        if (nextHold.select) nextHold.select();
    } else {
        document.getElementById('btn-dubai-save')?.focus();
    }
};

window.syncRemittanceToDubaiAudit = async function() {
    if (!ensureOnline('রেমিট্যান্স বুক সিঙ্ক')) return;
    const curDateVal = getTxt('dubai-week-date');
    const targetDbDate = curDateVal ? toDBDate(curDateVal) : toDBDate(getTodayLocalDateString());
    const consId = auditActiveConsignment?.id || 'CONSIGNMENT-01';

    let prevAuditDate = null;
    if (auditHistory.length > 0) {
        const prevAudit = auditHistory.find(a => toDBDate(a.weekEndDate) < targetDbDate);
        if (prevAudit) {
            prevAuditDate = toDBDate(prevAudit.weekEndDate);
        }
    }

    try {
        const items = await DubaiRemittanceDAO.getRemittancesByDateRange(prevAuditDate, targetDbDate, consId);
        if (!items || items.length === 0) {
            showToast('এই অডিট সময়কালের জন্য রেমিট্যান্স বুকে কোনো নতুন লেনদেন পাওয়া যায়নি', 'info');
            return;
        }

        const totalAed = items.reduce((sum, item) => safeRound(sum + parseAmount(item.aedAmount || 0)), 0);
        setInp('input-running-sent', formatAmountWithComma(totalAed));
        window.handleRunningChange('sent');

        showToast(`রেমিট্যান্স বুক থেকে ${items.length} টি কিস্তির মোট ${formatAmountWithComma(totalAed)} AED সফলভাবে সিঙ্ক হয়েছে`, 'success');
    } catch (e) {
        console.error('Error syncing remittances to weekly audit:', e);
        showToast('রেমিট্যান্স সিঙ্ক করতে সমস্যা হয়েছে', 'error');
    }
};

export function unsubscribeDubaiAudits() {
    cleanupAllNothiViews();
}
