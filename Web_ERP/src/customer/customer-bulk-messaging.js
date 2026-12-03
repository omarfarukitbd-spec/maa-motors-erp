import { CustomerDAO, SettingsDAO } from '../dao.js';
import { promptSecurityPin, formatAmountWithComma, showToast, formatAppDate, getTodayLocalDateString, sendSMS, safeRound, escapeHTML } from '../utils.js';
import { buildCustomerActivityMap } from '../financial_summary/financial-summary-aging.js';
import { computeDaysInactive, renderInactiveBadge, buildBulkSmsText, buildBulkWhatsAppText, toBnDigits } from './customer-bulk-templates.js';
import Swal from 'sweetalert2';
import { auditLog } from '../audit.js';

export async function triggerBulkReminderFlow() {
    if (!(await promptSecurityPin("বাল্ক তাগাদা পাঠানো", "sendBulkSMS"))) return;

    try {
        Swal.fire({
            title: 'লোডিং...',
            text: 'বকেয়া কাস্টমার তালিকা ও পেমেন্ট ইতিহাস স্ক্যান করা হচ্ছে...',
            allowOutsideClick: false,
            didOpen: () => Swal.showLoading(),
            customClass: { popup: '!bg-slate-950 !text-white !rounded-3xl border border-slate-800 font-bn' }
        });

        const todayDbStr = getTodayLocalDateString();
        const [allCustomers, activityMap, settings] = await Promise.all([
            CustomerDAO.getAll(),
            buildCustomerActivityMap(false),
            SettingsDAO.getAppSettings()
        ]);

        const dueCustomers = allCustomers
            .filter(c => (Number(c.totalDue) || 0) > 0 && c.phone)
            .map(c => {
                const recency = computeDaysInactive(c, activityMap, todayDbStr);
                return { ...c, daysInactive: recency.daysInactive, dateSource: recency.dateSource };
            })
            .sort((a, b) => (Number(b.totalDue) || 0) - (Number(a.totalDue) || 0));

        Swal.close();

        if (dueCustomers.length === 0) {
            return Swal.fire({
                title: 'কোনো বকেয়া পাওয়া যায়নি!',
                text: 'বর্তমানে কোনো কাস্টমারের বকেয়া নেই বা মোবাইল নম্বর যুক্ত নেই।',
                icon: 'info',
                customClass: { popup: '!bg-slate-950 !text-white !rounded-3xl border border-slate-800 font-bn' }
            });
        }

        const shopName = settings?.shopName || "M/S. MAA-MOTOR'S";
        const todayStr = formatAppDate(todayDbStr);
        let activeMinDays = 0;

        const buildRowsHtml = (minDays) => {
            const list = minDays > 0
                ? dueCustomers
                    .filter(c => c.daysInactive !== null && c.daysInactive >= minDays)
                    .sort((a, b) => (b.daysInactive || 0) - (a.daysInactive || 0))
                : dueCustomers;

            if (list.length === 0) {
                return `<tr><td colspan="5" class="p-6 text-center text-xs text-slate-400 font-bold">গত ${toBnDigits(minDays)} দিন ধরে পেমেন্ট করেনি এমন কোনো বকেয়া কাস্টমার নেই।</td></tr>`;
            }

            return list.map((c, idx) => {
                const isDefaultChecked = (minDays > 0 || idx < 10) ? 'checked' : '';
                const acc = c.accountNo ? `(${c.accountNo})` : '';
                const badge = renderInactiveBadge(c.daysInactive, c.dateSource);
                return `
                    <tr class="border-b border-slate-800 hover:bg-slate-900/50 bulk-row" data-search="${escapeHTML((c.name + ' ' + (c.phone || '') + ' ' + (c.accountNo || '')).toLowerCase())}">
                        <td class="p-2 text-center w-8">
                            <input type="checkbox" class="bulk-cust-chk w-4 h-4 rounded cursor-pointer" data-id="${c.id}" data-due="${c.totalDue || 0}" ${isDefaultChecked}>
                        </td>
                        <td class="p-2 font-bold text-white text-xs">${escapeHTML(c.name)} <span class="text-amber-400 font-mono text-[11px]">${escapeHTML(acc)}</span></td>
                        <td class="p-2 text-slate-300 text-xs font-mono">${escapeHTML(c.phone)}</td>
                        <td class="p-2 text-center">${badge}</td>
                        <td class="p-2 text-right font-black text-red-400 text-xs font-mono">৳ ${formatAmountWithComma(Math.abs(c.totalDue))}</td>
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
                    previewEl.innerText = 'প্রিভিউ দেখতে কমপক্ষে ১ জন কাস্টমার সিলেক্ট করুন।';
                } else {
                    previewEl.innerText = mode === 'sms'
                        ? buildBulkSmsText(sampleCust, shopName, todayStr)
                        : buildBulkWhatsAppText(sampleCust, shopName, todayStr);
                }
            }
        };

        const applyDaysFilter = (minDays) => {
            activeMinDays = Math.max(0, Number(minDays) || 0);
            document.querySelectorAll('.bulk-day-btn').forEach(btn => {
                const d = Number(btn.dataset.days);
                btn.className = d === activeMinDays
                    ? 'bulk-day-btn px-2.5 py-1 rounded-lg text-[11px] font-black bg-amber-500 text-slate-950 cursor-pointer transition-all'
                    : 'bulk-day-btn px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer transition-all';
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

        const { value: options } = await Swal.fire({
            title: '<div class="flex items-center justify-center gap-2 font-bn font-black text-xl text-amber-400"><i class="fa-solid fa-paper-plane text-2xl"></i><span>বাল্ক তাগাদা ও পেমেন্ট বিরতি প্যানেল</span></div>',
            html: `
                <div class="space-y-3 text-left font-bn p-1">
                    <div class="flex items-center justify-between bg-red-500/10 border border-red-500/30 p-2.5 rounded-2xl">
                        <div>
                            <span class="text-[11px] text-slate-400 font-bold block">সিলেক্টেড কাস্টমার সংখ্যা</span>
                            <span id="bulk-selected-count" class="text-base text-white font-black">০ জন</span>
                        </div>
                        <div class="text-right">
                            <span class="text-[11px] text-slate-400 font-bold block">মোট নির্বাচিত বকেয়া</span>
                            <span id="bulk-selected-sum" class="text-base text-red-400 font-black font-mono">৳ ০</span>
                        </div>
                    </div>

                    <!-- Days Inactive Filter Bar -->
                    <div class="bg-slate-900/90 border border-slate-800 rounded-2xl p-2.5">
                        <div class="flex items-center justify-between gap-2 flex-wrap">
                            <span class="text-[11px] font-black text-amber-400"><i class="fa-solid fa-clock-rotate-left mr-1"></i>পেমেন্ট না করা দিন ফিল্টার:</span>
                            <div class="flex items-center gap-1 flex-wrap">
                                <button type="button" data-days="0" class="bulk-day-btn px-2.5 py-1 rounded-lg text-[11px] font-black bg-amber-500 text-slate-950 cursor-pointer">সব (Top 10)</button>
                                <button type="button" data-days="7" class="bulk-day-btn px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer">৭+ দিন</button>
                                <button type="button" data-days="14" class="bulk-day-btn px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer">১৪+ দিন</button>
                                <button type="button" data-days="30" class="bulk-day-btn px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer">৩০+ দিন</button>
                                <button type="button" data-days="60" class="bulk-day-btn px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer">৬০+ দিন</button>
                                <input type="number" id="bulk-custom-days" min="1" max="999" placeholder="কাস্টম দিন" class="w-24 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-white font-bold outline-none focus:border-amber-500">
                            </div>
                        </div>
                    </div>

                    <div class="flex items-center gap-2">
                        <div class="relative flex-1">
                            <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                            <input type="text" id="bulk-cust-search" placeholder="কাস্টমার নাম, ফোন বা অ্যাকাউন্ট দিয়ে খুঁজুন..." class="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 pl-8 pr-3 text-xs text-white outline-none focus:border-amber-500">
                        </div>
                        <button type="button" id="btn-bulk-toggle-all" class="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl shrink-0 cursor-pointer border border-slate-700">
                            <i class="fa-solid fa-check-double mr-1 text-amber-400"></i> সব সিলেক্ট / আনচেক
                        </button>
                    </div>

                    <div class="max-h-48 overflow-y-auto border border-slate-800 rounded-2xl bg-slate-900/60 custom-scrollbar">
                        <table class="w-full text-left border-collapse">
                            <thead class="bg-slate-950 sticky top-0 border-b border-slate-800 text-[11px] font-black text-slate-400 uppercase">
                                <tr>
                                    <th class="p-2 text-center w-8"><i class="fa-solid fa-square-check text-xs"></i></th>
                                    <th class="p-2">কাস্টমার নাম (A/C)</th>
                                    <th class="p-2">মোবাইল</th>
                                    <th class="p-2 text-center">পেমেন্ট বিরতি</th>
                                    <th class="p-2 text-right">বকেয়া ৳</th>
                                </tr>
                            </thead>
                            <tbody id="bulk-table-body">
                                ${buildRowsHtml(0)}
                            </tbody>
                        </table>
                    </div>

                    <!-- Live Single Preview -->
                    <div class="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5">
                        <div class="text-[10px] font-black text-cyan-400 uppercase tracking-wider mb-1"><i class="fa-solid fa-eye mr-1"></i>মেসেজ প্রিভিউ (প্রথম সিলেক্টেড কাস্টমার):</div>
                        <div id="bulk-msg-preview" class="text-[11px] text-slate-200 leading-relaxed font-sans whitespace-pre-line"></div>
                    </div>

                    <div class="space-y-1.5 border-t border-slate-800 pt-2">
                        <span class="text-xs font-black text-slate-300 block">ডিসপ্যাচ টাইপ সিলেক্ট করুন:</span>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <label class="flex items-center gap-2.5 p-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-amber-500/40 cursor-pointer">
                                <input type="radio" name="bulk_mode" value="sms" checked class="w-4 h-4 text-amber-500">
                                <div>
                                    <div class="text-xs font-bold text-white"><i class="fa-solid fa-comment-sms text-amber-400 mr-1"></i> SMS API (BulkSMSBD)</div>
                                    <div class="text-[10px] text-slate-400">১-ক্লিকে অটো ব্যাকগ্রাউন্ড SMS</div>
                                </div>
                            </label>
                            <label class="flex items-center gap-2.5 p-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/40 cursor-pointer">
                                <input type="radio" name="bulk_mode" value="whatsapp" class="w-4 h-4 text-emerald-500">
                                <div>
                                    <div class="text-xs font-bold text-white"><i class="fa-brands fa-whatsapp text-emerald-400 mr-1"></i> WhatsApp Assistant</div>
                                    <div class="text-[10px] text-slate-400">পর্যায়ক্রমিক বাংলা চ্যাট কিউ</div>
                                </div>
                            </label>
                        </div>
                    </div>
                </div>
            `,
            showCloseButton: true,
            showCancelButton: true,
            confirmButtonText: '<i class="fa-solid fa-paper-plane mr-1.5"></i> ব্যাচ ডিসপ্যাচ শুরু করুন',
            cancelButtonText: 'বাতিল (Cancel)',
            customClass: {
                popup: '!bg-slate-950 !text-white !rounded-3xl border border-amber-500/30 shadow-2xl font-bn max-w-3xl',
                confirmButton: 'm3-btn-primary !bg-amber-600 hover:!bg-amber-500 !px-6 !py-2.5 rounded-xl font-bold',
                cancelButton: 'm3-btn-tonal !bg-slate-800 hover:!bg-slate-700 !text-slate-300 !px-5 !py-2.5 rounded-xl font-bold'
            },
            didOpen: () => {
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
            },
            preConfirm: () => {
                const mode = document.querySelector('input[name="bulk_mode"]:checked')?.value || 'sms';
                const selectedIds = Array.from(document.querySelectorAll('.bulk-cust-chk:checked')).map(c => c.dataset.id);
                if (selectedIds.length === 0) {
                    Swal.showValidationMessage('কমপক্ষে ১ জন কাস্টমার সিলেক্ট করতে হবে!');
                    return false;
                }
                return { mode, minDays: activeMinDays, selectedCustomers: dueCustomers.filter(c => selectedIds.includes(c.id)) };
            }
        });

        if (!options) return;

        auditLog('BULK_REMINDER', 'Customers', options.mode, `${options.selectedCustomers.length} জন (ফিল্টার: ${options.minDays}+ দিন)`, { count: options.selectedCustomers.length, minDays: options.minDays });

        if (options.mode === 'sms') await startBulkSmsProcess(options.selectedCustomers, shopName, todayStr);
        else await startBulkWhatsAppProcess(options.selectedCustomers, shopName, todayStr);

    } catch (e) {
        console.error(e);
        showToast('বাল্ক ডিসপ্যাচ প্রসেসিং এ ট্রুটি হয়েছে', 'error');
    }
}

async function startBulkSmsProcess(customers, shopName, dateStr) {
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
                    const msg = buildBulkSmsText(c, shopName, dateStr);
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
