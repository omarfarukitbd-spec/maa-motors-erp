import { CustomerDAO, SettingsDAO } from '../dao.js';
import { promptSecurityPin, formatAmountWithComma, showToast, formatAppDate, getTodayLocalDateString, sendSMS, safeRound, escapeHTML } from '../utils.js';
import { buildCustomerActivityMap } from '../financial_summary/financial-summary-aging.js';
import { computeDaysInactive, renderInactiveBadge, buildBulkSmsText, buildBulkWhatsAppText, toBnDigits } from './customer-bulk-templates.js';
import Swal from 'sweetalert2';
import { auditLog } from '../audit.js';

export async function triggerBulkReminderFlow() {
    if (!(await promptSecurityPin("বাল্ক তাগাদা পাঠানো", "sendBulkSMS"))) return;
    if (typeof window.navigate === 'function') {
        window.navigate('bulk-reminder');
    } else {
        const container = document.getElementById('view-container');
        if (container) await renderBulkReminderPage(container);
    }
}

export async function renderBulkReminderPage(container) {
    if (!container) return;

    container.innerHTML = `
        <div class="flex flex-col items-center justify-center py-24 font-bn space-y-3">
            <i class="fa-solid fa-spinner fa-spin text-3xl text-amber-400"></i>
            <p class="text-sm font-bold text-slate-300">বকেয়া কাস্টমার ও সকল পেমেন্ট ইতিহাস যাচাই করা হচ্ছে...</p>
        </div>
    `;

    try {
        const todayDbStr = getTodayLocalDateString();
        const [allCustomers, activityMap, settings] = await Promise.all([
            CustomerDAO.getAll(),
            buildCustomerActivityMap(true),
            SettingsDAO.getAppSettings()
        ]);

        // Strict ground-truth filter: positive due (>= 1 BDT), not archived/deleted, has phone
        const dueCustomers = allCustomers
            .filter(c => safeRound(Number(c.totalDue) || 0) >= 1 && !c.isArchived && !c.isDeleted && Boolean(c.phone && String(c.phone).trim()))
            .map(c => {
                const recency = computeDaysInactive(c, activityMap, todayDbStr);
                return {
                    ...c,
                    daysInactive: recency.daysInactive,
                    effectiveDate: recency.effectiveDate,
                    dateSource: recency.dateSource
                };
            })
            .sort((a, b) => (Number(b.totalDue) || 0) - (Number(a.totalDue) || 0));

        const shopName = settings?.shopName || "M/S. MAA-MOTOR'S";
        const todayStr = formatAppDate(todayDbStr);
        let activeMinDays = 0;

        const sourceLabelMap = {
            payment: 'সর্বশেষ পেমেন্ট',
            txn: 'সর্বশেষ বিল/লেনদেন',
            opening: 'খাতা খোলার তারিখ',
            created: 'অ্যাকাউন্ট তৈরি',
            none: 'তারিখ পাওয়া যায়নি'
        };

        const buildRowsHtml = (minDays) => {
            const list = minDays > 0
                ? dueCustomers
                    .filter(c => c.daysInactive !== null && c.daysInactive >= minDays)
                    .sort((a, b) => (b.daysInactive || 0) - (a.daysInactive || 0))
                : dueCustomers;

            const filteredCountEl = document.getElementById('bulk-filtered-count');
            if (filteredCountEl) filteredCountEl.innerText = `${toBnDigits(list.length)} জন`;

            if (list.length === 0) {
                return `<tr><td colspan="7" class="py-12 text-center text-sm text-slate-400 font-bold">গত ${toBnDigits(minDays)} দিন ধরে পেমেন্ট করেনি এমন কোনো বকেয়া কাস্টমার পাওয়া যায়নি।</td></tr>`;
            }

            return list.map((c, idx) => {
                const isDefaultChecked = (minDays > 0 || idx < 10) ? 'checked' : '';
                const acc = c.accountNo ? `(${c.accountNo})` : '';
                const badge = renderInactiveBadge(c.daysInactive, c.dateSource);
                const dateDisplay = c.effectiveDate ? formatAppDate(c.effectiveDate) : '-';
                const sourceText = sourceLabelMap[c.dateSource] || '';
                const addrText = (c.address && c.address !== '-') ? String(c.address).trim() : '';
                const zoneText = c.zone ? String(c.zone).trim() : '';
                const locationHtml = (zoneText || addrText) ? `
                    <div class="flex items-center gap-1.5 mt-0.5 max-w-[280px]">
                        ${zoneText ? `<span class="inline-flex items-center gap-0.5 text-[9.5px] text-purple-300 font-bold bg-purple-500/10 border border-purple-500/20 px-1.5 py-0.2 rounded shrink-0"><i class="fa-solid fa-location-dot text-[8px]"></i>${escapeHTML(zoneText)}</span>` : ''}
                        ${addrText ? `<span class="text-[10.5px] text-slate-400 font-normal truncate" title="${escapeHTML(addrText)}">${escapeHTML(addrText)}</span>` : ''}
                    </div>
                ` : '';

                return `
                    <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 transition-colors bulk-row" data-search="${escapeHTML((c.name + ' ' + (c.phone || '') + ' ' + (c.accountNo || '') + ' ' + addrText + ' ' + zoneText).toLowerCase())}">
                        <td class="py-2.5 px-3 text-center text-xs font-mono text-slate-500 w-12">${idx + 1}</td>
                        <td class="py-2.5 px-3 text-center w-12">
                            <input type="checkbox" class="bulk-cust-chk w-4 h-4 rounded cursor-pointer accent-amber-500" data-id="${c.id}" data-due="${c.totalDue || 0}" ${isDefaultChecked}>
                        </td>
                        <td class="py-2.5 px-3 font-bold text-white text-xs sm:text-sm">
                            <div class="whitespace-nowrap">${escapeHTML(c.name)} <span class="text-amber-400 font-mono text-xs ml-1">${escapeHTML(acc)}</span></div>
                            ${locationHtml}
                        </td>
                        <td class="py-2.5 px-3 text-slate-300 text-xs font-mono whitespace-nowrap">${escapeHTML(c.phone)}</td>
                        <td class="py-2.5 px-3 text-xs whitespace-nowrap">
                            <div class="font-mono font-bold text-slate-200">${escapeHTML(dateDisplay)}</div>
                            <div class="text-[10px] text-slate-400">${escapeHTML(sourceText)}</div>
                        </td>
                        <td class="py-2.5 px-3 text-center whitespace-nowrap">${badge}</td>
                        <td class="py-2.5 px-3 text-right font-black text-red-400 text-xs sm:text-sm font-mono whitespace-nowrap">৳ ${formatAmountWithComma(Math.abs(c.totalDue))}</td>
                    </tr>
                `;
            }).join('');
        };

        const updateSummaryAndPreview = () => {
            const checkedChks = document.querySelectorAll('.bulk-cust-chk:checked');
            let sum = 0;
            checkedChks.forEach(chk => { sum = safeRound(sum + Number(chk.dataset.due || 0)); });

            const badgeCount = document.getElementById('bulk-selected-count');
            const badgeSum = document.getElementById('bulk-selected-sum');
            if (badgeCount) badgeCount.innerText = `${toBnDigits(checkedChks.length)} জন`;
            if (badgeSum) badgeSum.innerText = `৳ ${formatAmountWithComma(sum)}`;

            const previewEl = document.getElementById('bulk-msg-preview');
            if (previewEl) {
                const firstId = checkedChks.length > 0 ? checkedChks[0].dataset.id : null;
                const sampleCust = firstId ? dueCustomers.find(c => c.id === firstId) : null;
                const mode = document.querySelector('input[name="bulk_mode"]:checked')?.value || 'sms';
                if (!sampleCust) {
                    previewEl.innerText = 'প্রিভিউ দেখতে তালিকা থেকে কমপক্ষে ১ জন কাস্টমার সিলেক্ট করুন।';
                } else {
                    previewEl.innerText = mode === 'sms'
                        ? buildBulkSmsText(sampleCust, settings, todayStr)
                        : buildBulkWhatsAppText(sampleCust, shopName, todayStr);
                }
            }
        };

        const applyDaysFilter = (minDays) => {
            activeMinDays = Math.max(0, Number(minDays) || 0);
            document.querySelectorAll('.bulk-day-btn').forEach(btn => {
                const d = Number(btn.dataset.days);
                btn.className = d === activeMinDays
                    ? 'bulk-day-btn px-3 py-1.5 rounded-xl text-xs font-black bg-amber-500 text-slate-950 shadow-sm cursor-pointer transition-all'
                    : 'bulk-day-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800/80 text-slate-300 hover:bg-slate-700 cursor-pointer transition-all';
            });
            const tbody = document.getElementById('bulk-table-body');
            if (tbody) tbody.innerHTML = buildRowsHtml(activeMinDays);
            document.querySelectorAll('.bulk-cust-chk').forEach(chk => chk.addEventListener('change', updateSummaryAndPreview));

            const searchInp = document.getElementById('bulk-cust-search');
            if (searchInp && searchInp.value.trim()) {
                const q = searchInp.value.toLowerCase().trim();
                document.querySelectorAll('.bulk-row').forEach(row => {
                    row.style.display = (row.dataset.search || '').includes(q) ? '' : 'none';
                });
            }
            updateSummaryAndPreview();
        };

        container.innerHTML = `
            <div class="space-y-5 font-bn pb-10">
                <!-- Full-Page Header -->
                <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-900/90 border border-slate-800 p-4 sm:p-5 rounded-3xl shadow-xl">
                    <div class="flex items-center gap-3">
                        <button type="button" onclick="window.navigate('customers')" class="h-10 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0">
                            <i class="fa-solid fa-arrow-left"></i><span>ফিরে যান</span>
                        </button>
                        <div>
                            <h2 class="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                                <i class="fa-solid fa-paper-plane text-amber-400"></i>
                                <span>বাল্ক তাগাদা ও পেমেন্ট বিরতি প্যানেল</span>
                            </h2>
                            <p class="text-xs text-slate-400">কত দিন ধরে কোনো পেমেন্ট করেনি তা ফিল্টার করে একসাথে SMS বা WhatsApp তাগাদা পাঠান</p>
                        </div>
                    </div>
                    <div class="flex items-center gap-2 flex-wrap">
                        <button type="button" id="btn-bulk-refresh" class="h-10 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                            <i class="fa-solid fa-rotate text-blue-400"></i><span>ডাটা রিফ্রেশ</span>
                        </button>
                        <button type="button" id="btn-bulk-dispatch-top" class="h-10 px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-2 cursor-pointer shadow-lg shadow-amber-500/20">
                            <i class="fa-solid fa-paper-plane"></i><span>ব্যাচ ডিসপ্যাচ শুরু করুন</span>
                        </button>
                    </div>
                </div>

                <!-- 3 KPI Cards -->
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                    <div class="bg-slate-900/80 border border-slate-800 p-4 rounded-2xl">
                        <span class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">ফিল্টারকৃত বকেয়া কাস্টমার</span>
                        <div id="bulk-filtered-count" class="text-xl font-black text-white mt-1">${toBnDigits(dueCustomers.length)} জন</div>
                    </div>
                    <div class="bg-slate-900/80 border border-amber-500/30 p-4 rounded-2xl">
                        <span class="text-[11px] font-bold text-amber-400 uppercase tracking-wider">নির্বাচিত কাস্টমার (Checked)</span>
                        <div id="bulk-selected-count" class="text-xl font-black text-amber-300 mt-1">০ জন</div>
                    </div>
                    <div class="bg-slate-900/80 border border-red-500/30 p-4 rounded-2xl">
                        <span class="text-[11px] font-bold text-red-400 uppercase tracking-wider">নির্বাচিত মোট বকেয়া</span>
                        <div id="bulk-selected-sum" class="text-xl font-black text-red-400 font-mono mt-1">৳ ০</div>
                    </div>
                </div>

                <!-- Filter & Search Toolbar -->
                <div class="bg-slate-900/70 border border-slate-800 p-4 rounded-2xl space-y-3">
                    <div class="flex items-center justify-between gap-3 flex-wrap">
                        <div class="flex items-center gap-2 flex-wrap">
                            <span class="text-xs font-black text-amber-400 mr-1"><i class="fa-solid fa-clock-rotate-left mr-1"></i>পেমেন্ট বিরতি ফিল্টার:</span>
                            <button type="button" data-days="0" class="bulk-day-btn px-3 py-1.5 rounded-xl text-xs font-black bg-amber-500 text-slate-950 shadow-sm cursor-pointer">সব (Top 10)</button>
                            <button type="button" data-days="7" class="bulk-day-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800/80 text-slate-300 hover:bg-slate-700 cursor-pointer">৭+ দিন</button>
                            <button type="button" data-days="14" class="bulk-day-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800/80 text-slate-300 hover:bg-slate-700 cursor-pointer">১৪+ দিন</button>
                            <button type="button" data-days="30" class="bulk-day-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800/80 text-slate-300 hover:bg-slate-700 cursor-pointer">৩০+ দিন</button>
                            <button type="button" data-days="60" class="bulk-day-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800/80 text-slate-300 hover:bg-slate-700 cursor-pointer">৬০+ দিন</button>
                            <input type="number" id="bulk-custom-days" min="1" max="999" placeholder="কাস্টম দিন (যেমন: ২১)" class="w-40 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white font-bold outline-none focus:border-amber-500">
                        </div>
                        <div class="flex items-center gap-2 w-full sm:w-auto">
                            <div class="relative flex-1 sm:w-64">
                                <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                                <input type="text" id="bulk-cust-search" placeholder="নাম, ফোন বা অ্যাকাউন্ট খুঁজুন..." class="w-full bg-slate-950 border border-slate-700 rounded-xl py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-amber-500">
                            </div>
                            <button type="button" id="btn-bulk-toggle-all" class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl shrink-0 cursor-pointer border border-slate-700">
                                <i class="fa-solid fa-check-double mr-1 text-amber-400"></i> সব সিলেক্ট / আনচেক
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Full-Width Spacious Customer Table -->
                <div class="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                    <div class="overflow-x-auto max-h-[52vh] overflow-y-auto custom-scrollbar">
                        <table class="w-full text-left border-collapse">
                            <thead class="bg-slate-950 sticky top-0 z-10 border-b border-slate-800 text-[11px] font-black text-slate-400 uppercase">
                                <tr>
                                    <th class="py-3 px-3 text-center w-12">ক্রম</th>
                                    <th class="py-3 px-3 text-center w-12"><i class="fa-solid fa-square-check text-xs"></i></th>
                                    <th class="py-3 px-3">কাস্টমার নাম (A/C)</th>
                                    <th class="py-3 px-3">মোবাইল</th>
                                    <th class="py-3 px-3">সর্বশেষ পেমেন্ট / তারিখ</th>
                                    <th class="py-3 px-3 text-center">পেমেন্ট বিরতি</th>
                                    <th class="py-3 px-3 text-right">বকেয়া ৳</th>
                                </tr>
                            </thead>
                            <tbody id="bulk-table-body">
                                ${buildRowsHtml(0)}
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- Live Preview & Dispatch Mode Card -->
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 bg-slate-900/90 border border-slate-800 p-4 rounded-2xl shadow-xl">
                    <div class="lg:col-span-7 bg-slate-950/80 border border-slate-800 rounded-xl p-3.5">
                        <div class="text-[11px] font-black text-cyan-400 uppercase tracking-wider mb-1.5"><i class="fa-solid fa-eye mr-1.5"></i>মেসেজ প্রিভিউ (প্রথম সিলেক্টেড কাস্টমার):</div>
                        <div id="bulk-msg-preview" class="text-xs text-slate-200 leading-relaxed font-sans whitespace-pre-line"></div>
                    </div>
                    <div class="lg:col-span-5 flex flex-col justify-between gap-3">
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <label class="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-amber-500/40 cursor-pointer">
                                <input type="radio" name="bulk_mode" value="sms" checked class="w-4 h-4 text-amber-500">
                                <div>
                                    <div class="text-xs font-bold text-white"><i class="fa-solid fa-comment-sms text-amber-400 mr-1"></i> SMS API (BulkSMSBD)</div>
                                    <div class="text-[10px] text-slate-400">১-ক্লিকে অটো ব্যাকগ্রাউন্ড SMS</div>
                                </div>
                            </label>
                            <label class="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 cursor-pointer">
                                <input type="radio" name="bulk_mode" value="whatsapp" class="w-4 h-4 text-emerald-500">
                                <div>
                                    <div class="text-xs font-bold text-white"><i class="fa-brands fa-whatsapp text-emerald-400 mr-1"></i> WhatsApp Assistant</div>
                                    <div class="text-[10px] text-slate-400">পর্যায়ক্রমিক বাংলা চ্যাট কিউ</div>
                                </div>
                            </label>
                        </div>
                        <button type="button" id="btn-bulk-dispatch-bottom" class="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-amber-500/20">
                            <i class="fa-solid fa-paper-plane"></i><span>ব্যাচ ডিসপ্যাচ শুরু করুন</span>
                        </button>
                    </div>
                </div>
            </div>
        `;

        // Bind Events
        updateSummaryAndPreview();

        document.querySelectorAll('.bulk-day-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const customInp = document.getElementById('bulk-custom-days');
                if (customInp) customInp.value = '';
                applyDaysFilter(Number(btn.dataset.days));
            });
        });

        const customDaysInp = document.getElementById('bulk-custom-days');
        if (customDaysInp) {
            customDaysInp.addEventListener('input', (e) => {
                const val = parseInt(e.target.value, 10);
                applyDaysFilter(Number.isFinite(val) && val > 0 ? val : 0);
            });
        }

        const searchInp = document.getElementById('bulk-cust-search');
        if (searchInp) {
            searchInp.addEventListener('input', (e) => {
                const q = e.target.value.toLowerCase().trim();
                document.querySelectorAll('.bulk-row').forEach(row => {
                    row.style.display = (row.dataset.search || '').includes(q) ? '' : 'none';
                });
            });
        }

        const toggleBtn = document.getElementById('btn-bulk-toggle-all');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                const visibleChks = Array.from(document.querySelectorAll('.bulk-row'))
                    .filter(r => r.style.display !== 'none')
                    .map(r => r.querySelector('.bulk-cust-chk'))
                    .filter(Boolean);
                const anyUnchecked = visibleChks.some(c => !c.checked);
                visibleChks.forEach(c => { c.checked = anyUnchecked; });
                updateSummaryAndPreview();
            });
        }

        document.querySelectorAll('input[name="bulk_mode"]').forEach(r => r.addEventListener('change', updateSummaryAndPreview));
        document.querySelectorAll('.bulk-cust-chk').forEach(chk => chk.addEventListener('change', updateSummaryAndPreview));

        const refreshBtn = document.getElementById('btn-bulk-refresh');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => renderBulkReminderPage(container));
        }

        const handleDispatchClick = async () => {
            const mode = document.querySelector('input[name="bulk_mode"]:checked')?.value || 'sms';
            const selectedIds = Array.from(document.querySelectorAll('.bulk-cust-chk:checked')).map(c => c.dataset.id);
            if (selectedIds.length === 0) {
                showToast('কমপক্ষে ১ জন কাস্টমার সিলেক্ট করতে হবে!', 'warning');
                return;
            }
            const selectedCustomers = dueCustomers.filter(c => selectedIds.includes(c.id));
            auditLog('BULK_REMINDER', 'Customers', mode, `${selectedCustomers.length} জন (ফিল্টার: ${activeMinDays}+ দিন)`, { count: selectedCustomers.length, minDays: activeMinDays });

            if (mode === 'sms') await startBulkSmsProcess(selectedCustomers, settings, todayStr);
            else await startBulkWhatsAppProcess(selectedCustomers, shopName, todayStr);
        };

        document.getElementById('btn-bulk-dispatch-top')?.addEventListener('click', handleDispatchClick);
        document.getElementById('btn-bulk-dispatch-bottom')?.addEventListener('click', handleDispatchClick);

    } catch (e) {
        console.error('Bulk reminder page error:', e);
        showToast('বাল্ক তাগাদা পেজ লোড করতে সমস্যা হয়েছে', 'error');
    }
}

async function startBulkSmsProcess(customers, settings, dateStr) {
    let successCount = 0, failCount = 0;
    let cancelRequested = false;

    for (let i = 0; i < customers.length; i++) {
        if (cancelRequested) break;

        const c = customers[i];
        const percent = Math.round(((i + 1) / customers.length) * 100);
        let ipErrorDetails = null;

        const swalRes = await Swal.fire({
            title: `<div class="font-bn font-black text-lg text-white">বাল্ক SMS পাঠানো হচ্ছে (${i + 1}/${customers.length})</div>`,
            html: `
                <div class="space-y-3 font-bn text-left p-1">
                    <div class="text-xs text-slate-300">বর্তমান কাস্টমার: <strong class="text-amber-400">${escapeHTML(c.name)}</strong> (${escapeHTML(c.phone)})</div>
                    <div class="w-full bg-slate-900 rounded-full h-3 border border-slate-800 overflow-hidden">
                        <div class="bg-amber-500 h-full transition-all duration-300" style="width: ${percent}%"></div>
                    </div>
                    <div class="flex justify-between text-xs text-slate-400 font-mono">
                        <span>সফল: ${successCount}</span>
                        <span>ব্যর্থ: ${failCount}</span>
                        <span>${percent}%</span>
                    </div>
                </div>
            `,
            allowOutsideClick: false,
            showCloseButton: true,
            showCancelButton: true,
            showConfirmButton: false,
            cancelButtonText: '<i class="fa-solid fa-xmark mr-1"></i> থামুন (Cancel Batch)',
            customClass: { popup: '!bg-slate-950 !text-white !rounded-3xl border border-slate-800 font-bn', cancelButton: 'm3-btn-tonal !bg-red-950 hover:!bg-red-900 !text-red-300 border border-red-500/30' },
            didOpen: async () => {
                try {
                    const msg = buildBulkSmsText(c, settings, dateStr);
                    const res = await sendSMS(c.phone, msg, { isBulk: true, returnDetails: true });
                    if (res && res.success) {
                        successCount++;
                    } else {
                        failCount++;
                        if (res && res.isIpError) {
                            ipErrorDetails = res;
                        }
                    }
                } catch (err) {
                    console.error("Bulk SMS error:", err);
                    failCount++;
                }
                setTimeout(() => Swal.clickConfirm(), 400);
            }
        });

        if (ipErrorDetails) {
            cancelRequested = true;
            await Swal.fire({
                title: '<span class="text-amber-400 font-bold"><i class="fa-solid fa-shield-halved mr-2"></i>BulkSMSBD IP Whitelist সমস্যা!</span>',
                html: `
                    <div class="text-left space-y-2.5 font-bn text-sm">
                        <p class="text-slate-300">আপনার বর্তমান ইন্টারনেট আইপি <b>BulkSMSBD</b> অ্যাকাউন্টে অনুমোদিত না থাকায় মেসেজ পাঠানো থামানো হয়েছে।</p>
                        ${ipErrorDetails.ip ? `<div class="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-center text-xs text-slate-300">আপনার বর্তমান আইপি: <span class="font-mono text-cyan-400 font-bold text-sm ml-1 select-all">${ipErrorDetails.ip}</span></div>` : ''}
                        <div class="bg-slate-800/80 p-3 rounded-2xl border border-slate-700 text-xs text-slate-300 space-y-1.5">
                            <p class="font-bold text-white"><i class="fa-solid fa-circle-check text-emerald-400 mr-1"></i> ১ মিনিটে সমাধান:</p>
                            <p>১. <a href="https://bulksmsbd.net" target="_blank" class="text-sky-400 underline font-bold">BulkSMSBD.net</a>-এ লগইন করুন।</p>
                            <p>২. <b>Phonebook</b> ➔ <b>IP White List</b> পেজে যান।</p>
                            <p>৩. <b>Source IP Checking</b> অপশনটি <b>"Disable"</b> করে <b>Update</b> দিন।</p>
                            <p class="text-[11px] text-slate-400"><i>(অথবা Add IP বক্সে <b>${ipErrorDetails.ip || 'বর্তমান আইপি'}</b> লিখে Submit করুন)</i></p>
                        </div>
                    </div>
                `,
                icon: 'warning',
                confirmButtonText: 'ঠিক আছে, সমাধান করব',
                customClass: { popup: '!bg-slate-950 !text-white !rounded-3xl border border-slate-800 font-bn' }
            });
            break;
        }

        if (swalRes.isDismissed && (swalRes.dismiss === Swal.DismissReason.cancel || swalRes.dismiss === Swal.DismissReason.close)) {
            cancelRequested = true;
            showToast('SMS ব্যাচ মাঝপথে থামানো হয়েছে', 'info');
            break;
        }
    }

    if (!cancelRequested) {
        await Swal.fire({
            title: '<div class="font-bn font-black text-xl text-emerald-400"><i class="fa-solid fa-circle-check text-2xl mr-2"></i>ডিসপ্যাচ সম্পন্ন!</div>',
            html: `
                <div class="space-y-2 font-bn text-slate-300 text-sm">
                    <p>মোট সিলেক্টেড কাস্টমার: <strong>${customers.length} জন</strong></p>
                    <p class="text-emerald-400 font-bold"><i class="fa-solid fa-circle-check text-emerald-400 mr-1"></i> সফলভাবে পাঠানো হয়েছে: ${successCount} টি</p>
                    ${failCount > 0 ? `<p class="text-red-400 font-bold"><i class="fa-solid fa-circle-xmark text-red-400 mr-1"></i> ব্যর্থ হয়েছে: ${failCount} টি</p>` : ''}
                </div>
            `,
            icon: 'success', confirmButtonText: 'ঠিক আছে',
            customClass: { popup: '!bg-slate-950 !text-white !rounded-3xl border border-slate-800 font-bn', confirmButton: 'm3-btn-primary !bg-emerald-600' }
        });
    }
}

async function startBulkWhatsAppProcess(customers, shopName, dateStr) {
    let cancelRequested = false;

    for (let i = 0; i < customers.length; i++) {
        if (cancelRequested) break;

        const c = customers[i];
        const accStr = c.accountNo ? ` (${c.accountNo})` : '';
        const absAmount = formatAmountWithComma(Math.abs(c.totalDue || 0));
        const rawMsg = buildBulkWhatsAppText(c, shopName, dateStr);

        let cleanPhone = String(c.phone).replace(/[^0-9]/g, '');
        if (cleanPhone.startsWith('0')) cleanPhone = '88' + cleanPhone;
        const waUrl = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(rawMsg)}`;
        const isLast = i === customers.length - 1;

        const res = await Swal.fire({
            title: `<div class="font-bn font-black text-lg text-emerald-400"><i class="fa-brands fa-whatsapp text-xl mr-2"></i>হোয়াটসঅ্যাপ তাগাদা (${i + 1}/${customers.length})</div>`,
            html: `
                <div class="space-y-3 font-bn text-left p-3 bg-slate-900 rounded-2xl border border-slate-800">
                    <div class="text-sm font-bold text-white">${escapeHTML(c.name)} <span class="text-amber-400 font-mono text-xs">${escapeHTML(accStr)}</span></div>
                    <div class="text-xs text-slate-300 font-mono">মোবাইল: ${escapeHTML(c.phone)}</div>
                    <div class="text-base text-red-400 font-black font-mono">বকেয়া: ৳ ${absAmount}</div>
                </div>
            `,
            showCloseButton: true,
            showDenyButton: !isLast,
            showCancelButton: true,
            confirmButtonText: '<i class="fa-brands fa-whatsapp mr-1"></i> চ্যাট ওপেন করুন',
            denyButtonText: '<i class="fa-solid fa-forward-step mr-1"></i> স্কিপ (পরবর্তী)',
            cancelButtonText: '<i class="fa-solid fa-xmark mr-1"></i> ব্যাচ বন্ধ করুন (Cancel)',
            customClass: {
                popup: '!bg-slate-950 !text-white !rounded-3xl border border-emerald-500/30 font-bn',
                confirmButton: 'm3-btn-primary !bg-emerald-600 hover:!bg-emerald-500 !px-5 !py-2 rounded-xl text-xs font-bold',
                denyButton: 'm3-btn-tonal !bg-slate-800 hover:!bg-slate-700 !text-slate-300 !px-4 !py-2 rounded-xl text-xs font-bold',
                cancelButton: 'm3-btn-tonal !bg-red-950 hover:!bg-red-900 !text-red-300 border border-red-500/30 !px-4 !py-2 rounded-xl text-xs font-bold'
            }
        });

        if (res.isConfirmed) {
            window.open(waUrl, '_blank');
        } else if (res.isDismissed || res.dismiss === Swal.DismissReason.cancel || res.dismiss === Swal.DismissReason.close) {
            cancelRequested = true;
            showToast('হোয়াটসঅ্যাপ ব্যাচ বন্ধ করা হয়েছে', 'info');
            break;
        }
    }
    if (!cancelRequested) showToast('হোয়াটসঅ্যাপ ব্যাচ প্রসেস সম্পন্ন হয়েছে', 'success');
}
window.triggerBulkReminderFlow = triggerBulkReminderFlow;
