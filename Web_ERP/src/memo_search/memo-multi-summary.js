/**
 * Multi-Entry Memo Consolidated Summary & A4 Print Engine
 * Aggregates multiple small cash-sale / part-sale / less entries sharing one memo number (e.g. #301).
 */

import { SettingsDAO } from '../dao.js';
import {
    formatAmountWithComma,
    formatAppDate,
    getDayOfWeekBangla,
    escapeHTML,
    safeRound,
    toDBDate,
    renderPrintHeader,
    renderRepeatHeader,
    numberToBanglaWords,
    showToast
} from '../utils.js';
import { smartPaginatePrint, printViaIframe } from '../utils/smart-print-engine.js';

/**
 * Computes consolidated totals across all entries sharing a memo number
 */
export function computeMultiMemoTotals(list = []) {
    let totalBill = 0;
    let totalPaid = 0;
    let totalLess = 0;
    let billCount = 0;
    let lessCount = 0;
    let minDate = '';
    let maxDate = '';

    (list || []).forEach(m => {
        const bill = safeRound(Number(m.bill) || 0);
        const rawPaid = safeRound(Number(m.paid) || 0);
        const isLess = String(m.receivedType || '').toLowerCase() === 'less';

        if (bill > 0) {
            totalBill = safeRound(totalBill + bill);
            billCount += 1;
        }
        if (isLess) {
            totalLess = safeRound(totalLess + rawPaid);
            lessCount += 1;
        } else if (rawPaid > 0) {
            totalPaid = safeRound(totalPaid + rawPaid);
        }

        const d = toDBDate(m.date || '');
        if (d) {
            if (!minDate || d < minDate) minDate = d;
            if (!maxDate || d > maxDate) maxDate = d;
        }
    });

    const netDue = safeRound(totalBill - totalPaid - totalLess);
    return {
        count: (list || []).length,
        billCount,
        lessCount,
        totalBill,
        totalPaid,
        totalLess,
        netDue,
        minDate,
        maxDate
    };
}

/**
 * Renders the Multi-Entry Memo Summary Bar, Pill Selector, and Collapsible Consolidated Table
 */
export function renderMultiMemoSummaryHTML(voucherNo, list = [], activeIdx = 0) {
    const totals = computeMultiMemoTotals(list);
    const cleanVoucher = String(voucherNo || list[0]?.voucherNo || list[0]?.refMemoNo || '').replace(/^#+/, '').trim();
    const dateSpanText = (totals.minDate && totals.maxDate)
        ? (totals.minDate === totals.maxDate ? formatAppDate(totals.minDate) : `${formatAppDate(totals.minDate)} – ${formatAppDate(totals.maxDate)}`)
        : '';

    const pillsHtml = list.map((m, idx) => {
        const isLess = String(m.receivedType || '').toLowerCase() === 'less' || (Number(m.paid) > 0 && Number(m.bill) === 0);
        const amtBadge = isLess
            ? `<span class="text-[10px] text-purple-300 font-mono font-black bg-purple-500/20 px-1.5 py-0.2 rounded">ছাড় -৳${formatAmountWithComma(m.paid)}</span>`
            : (Number(m.bill) > 0 ? `<span class="text-[10px] text-red-300 font-mono font-black bg-red-500/20 px-1.5 py-0.2 rounded">বিল ৳${formatAmountWithComma(m.bill)}</span>` : '');
        const cleanCust = String(m.customerName || 'গ্রাহক').replace(/^\[.*?\]\s*/, '').trim();
        return `
            <button onclick="window.selectSpecificMemoMatch(${idx})"
                class="memo-match-btn px-2.5 py-1 rounded-xl ${idx === activeIdx ? 'bg-cyan-600 text-white font-black shadow-md' : 'bg-slate-800 hover:bg-slate-700 text-slate-300'} text-xs flex items-center gap-1.5 border border-slate-700 transition-all cursor-pointer"
                data-idx="${idx}">
                <span class="font-mono font-bold">#${escapeHTML(m.voucherNo || m.refMemoNo || m.id.slice(-6).toUpperCase())}</span>
                <span>•</span>
                <span class="font-bold truncate max-w-[120px]">${escapeHTML(cleanCust)}</span>
                ${amtBadge}
                <span class="text-[10px] text-slate-400 font-mono">(${formatAppDate(m.date)})</span>
            </button>
        `;
    }).join('');

    const sortedForTable = list.map((item, origIdx) => ({ item, origIdx })).sort((a, b) => {
        const dA = toDBDate(a.item.date || '');
        const dB = toDBDate(b.item.date || '');
        return dA.localeCompare(dB);
    });

    const tableRowsHtml = sortedForTable.map(({ item: m, origIdx }, idx) => {
        const bill = safeRound(Number(m.bill) || 0);
        const rawPaid = safeRound(Number(m.paid) || 0);
        const isLess = String(m.receivedType || '').toLowerCase() === 'less';
        const paid = isLess ? 0 : rawPaid;
        const less = isLess ? rawPaid : 0;
        const cleanCust = String(m.customerName || 'গ্রাহক').replace(/^\[.*?\]\s*/, '').trim();
        const noteStr = m.notes || m.receivedFrom || '-';
        return `
            <tr onclick="window.selectSpecificMemoMatch(${origIdx})" class="border-b border-slate-800/70 hover:bg-slate-800/60 text-xs cursor-pointer transition-colors" title="ক্লিক করে এই এন্ট্রির বিস্তারিত দেখুন">
                <td class="py-2 px-2.5 text-center text-slate-500 font-mono">${idx + 1}</td>
                <td class="py-2 px-2.5 text-slate-300 font-mono whitespace-nowrap">${formatAppDate(m.date)}</td>
                <td class="py-2 px-2.5 text-white font-bold">${escapeHTML(cleanCust)}</td>
                <td class="py-2 px-2.5 text-slate-400">${escapeHTML(noteStr)}</td>
                <td class="py-2 px-2.5 text-right font-mono font-black text-red-400 whitespace-nowrap">${bill > 0 ? '৳ ' + formatAmountWithComma(bill) : '-'}</td>
                <td class="py-2 px-2.5 text-right font-mono font-black text-emerald-400 whitespace-nowrap">${paid > 0 ? '৳ ' + formatAmountWithComma(paid) : '-'}</td>
                <td class="py-2 px-2.5 text-right font-mono font-black text-purple-400 whitespace-nowrap">${less > 0 ? '৳ ' + formatAmountWithComma(less) : '-'}</td>
            </tr>
        `;
    }).join('');

    return `
        <div class="bg-slate-900/75 border border-cyan-500/30 rounded-2xl p-3 mb-3 font-bn space-y-3 shadow-lg">
            <!-- Header & Action Buttons -->
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2 text-xs font-black text-cyan-400">
                    <i class="fa-solid fa-layer-group"></i>
                    <span>মেমো #${escapeHTML(cleanVoucher)} — সমন্বিত হিসাব (${totals.count}টি এন্ট্রি)</span>
                    ${dateSpanText ? `<span class="text-[10px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded-lg border border-slate-800">${escapeHTML(dateSpanText)}</span>` : ''}
                </div>
                <div class="flex items-center gap-1.5">
                    <button type="button" onclick="window.toggleMultiMemoTable()" class="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-all">
                        <i class="fa-solid fa-table-list text-[10px]"></i><span id="multi-memo-table-btn-lbl">সমন্বিত তালিকা দেখুন</span>
                    </button>
                    <button type="button" onclick="window.printCurrentConsolidatedMemo()" class="px-2.5 py-1 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-all">
                        <i class="fa-solid fa-print text-[10px]"></i><span>সমন্বিত প্রিন্ট</span>
                    </button>
                </div>
            </div>

            <!-- 4 Consolidated KPI Mini-Cards -->
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <div class="bg-slate-950/80 border border-red-500/25 rounded-xl px-3 py-2">
                    <div class="text-[10px] font-bold text-red-400 uppercase">সর্বমোট বিল (${totals.billCount}টি)</div>
                    <div class="text-base sm:text-lg font-black font-mono text-red-400 mt-0.5">৳ ${formatAmountWithComma(totals.totalBill)}</div>
                </div>
                <div class="bg-slate-950/80 border border-emerald-500/25 rounded-xl px-3 py-2">
                    <div class="text-[10px] font-bold text-emerald-400 uppercase">সর্বমোট জমা (Paid)</div>
                    <div class="text-base sm:text-lg font-black font-mono text-emerald-400 mt-0.5">৳ ${formatAmountWithComma(totals.totalPaid)}</div>
                </div>
                <div class="bg-slate-950/80 border border-purple-500/25 rounded-xl px-3 py-2">
                    <div class="text-[10px] font-bold text-purple-400 uppercase">মোট ছাড় (Less)</div>
                    <div class="text-base sm:text-lg font-black font-mono text-purple-400 mt-0.5">৳ ${formatAmountWithComma(totals.totalLess)}</div>
                </div>
                <div class="bg-slate-950/80 border ${totals.netDue > 0 ? 'border-red-500/35' : 'border-emerald-500/35'} rounded-xl px-3 py-2">
                    <div class="text-[10px] font-bold text-slate-300 uppercase">মেমোর অবশিষ্ট বকেয়া</div>
                    <div class="text-base sm:text-lg font-black font-mono ${totals.netDue > 0 ? 'text-red-400' : 'text-emerald-400'} mt-0.5">
                        ${totals.netDue > 0 ? '৳ ' + formatAmountWithComma(totals.netDue) : (totals.netDue < 0 ? '৳ ' + formatAmountWithComma(Math.abs(totals.netDue)) + ' (অ্যাড)' : '৳ ০ (পরিশোধিত)')}
                    </div>
                </div>
            </div>

            <!-- Collapsible Full Consolidated Table -->
            <div id="multi-memo-consolidated-table" class="hidden border border-slate-800 rounded-xl overflow-hidden bg-slate-950/70">
                <div class="overflow-x-auto max-h-64 overflow-y-auto custom-scrollbar">
                    <table class="w-full text-left border-collapse">
                        <thead class="bg-slate-900 sticky top-0 border-b border-slate-800 text-[10.5px] font-black text-slate-400 uppercase">
                            <tr>
                                <th class="py-2 px-2.5 text-center w-10">#</th>
                                <th class="py-2 px-2.5">তারিখ</th>
                                <th class="py-2 px-2.5">কাস্টমার</th>
                                <th class="py-2 px-2.5">বিবরণ / নোট</th>
                                <th class="py-2 px-2.5 text-right text-red-400">বিল (-)</th>
                                <th class="py-2 px-2.5 text-right text-emerald-400">জমা (+)</th>
                                <th class="py-2 px-2.5 text-right text-purple-400">ছাড়</th>
                            </tr>
                        </thead>
                        <tbody>${tableRowsHtml}</tbody>
                        <tfoot class="bg-slate-900/90 border-t-2 border-slate-700 text-xs font-black">
                            <tr>
                                <td colspan="4" class="py-2 px-2.5 text-right text-white">সর্বমোট যোগফল (${totals.count}টি এন্ট্রি):</td>
                                <td class="py-2 px-2.5 text-right font-mono text-red-400">৳ ${formatAmountWithComma(totals.totalBill)}</td>
                                <td class="py-2 px-2.5 text-right font-mono text-emerald-400">৳ ${formatAmountWithComma(totals.totalPaid)}</td>
                                <td class="py-2 px-2.5 text-right font-mono text-purple-400">৳ ${formatAmountWithComma(totals.totalLess)}</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>

            <!-- Individual Entry Selector Pills -->
            <div>
                <div class="text-[10px] text-slate-400 font-bold mb-1.5">যেকোনো একটি এন্ট্রিতে ক্লিক করে নিচে বিস্তারিত দেখুন:</div>
                <div class="flex flex-wrap gap-1.5">${pillsHtml}</div>
            </div>
        </div>
    `;
}

/**
 * Prints Consolidated Multi-Entry Memo Sheet using official MAA MOTORS ERP A4 print engine
 */
export async function printConsolidatedMemoReport(voucherNo, list = []) {
    if (!Array.isArray(list) || list.length === 0) {
        return showToast('প্রিন্ট করার মতো কোনো মেমো ডাটা পাওয়া যায়নি!', 'warning');
    }

    const settings = (await SettingsDAO.getAppSettings()) || {};
    const cleanVoucher = String(voucherNo || list[0]?.voucherNo || list[0]?.refMemoNo || '').replace(/^#+/, '').trim();
    const totals = computeMultiMemoTotals(list);
    const formattedToday = formatAppDate(new Date());
    const dateRangeStr = (totals.minDate && totals.maxDate)
        ? `${formatAppDate(totals.minDate)} হতে ${formatAppDate(totals.maxDate)}`
        : formattedToday;

    const sorted = [...list].sort((a, b) => toDBDate(a.date || '').localeCompare(toDBDate(b.date || '')));

    const page1HeaderHtml = `
        ${renderPrintHeader(settings, {
            title: `সমন্বিত মেমো বিবরণী (#${cleanVoucher})`,
            pageLabel: 'সময়কাল',
            dateRangeStr
        })}
        <div style="display:flex; justify-content:space-between; align-items:center; background:#f8fafc; border:1px solid #cbd5e1; border-left:4px solid #0284c7; border-radius:4px; padding:5px 10px; margin-bottom:8px; font-family:'Anek Bangla','Hind Siliguri',sans-serif; font-size:10px; color:#0f172a;">
            <div><strong>মেমো নম্বর:</strong> #${escapeHTML(cleanVoucher)} (${totals.count}টি এন্ট্রি)</div>
            <div><strong>তারিখ রেঞ্জ:</strong> ${escapeHTML(dateRangeStr)}</div>
        </div>
    `;

    const repeatHeaderHtml = renderRepeatHeader(`সমন্বিত মেমো বিবরণী (#${cleanVoucher})`, `মোট এন্ট্রি: ${totals.count}টি`);

    const tableColHeaderHtml = `
        <thead>
            <tr style="background:#0f172a; border-bottom:2px solid #0f172a;">
                <th style="text-align:center; border:1px solid #1e293b; padding:6px 4px; font-size:10px; font-weight:800; width:35px; color:#ffffff;">#</th>
                <th style="text-align:center; border:1px solid #1e293b; padding:6px 4px; font-size:10px; font-weight:800; width:80px; color:#ffffff;">তারিখ</th>
                <th style="text-align:left; border:1px solid #1e293b; padding:6px 8px; font-size:10px; font-weight:800; width:135px; color:#ffffff;">কাস্টমার</th>
                <th style="text-align:left; border:1px solid #1e293b; padding:6px 8px; font-size:10px; font-weight:800; color:#ffffff;">বিবরণ / নোট</th>
                <th style="text-align:right; border:1px solid #1e293b; padding:6px 8px; font-size:10px; font-weight:800; width:90px; color:#f87171;">বিল (৳)</th>
                <th style="text-align:right; border:1px solid #1e293b; padding:6px 8px; font-size:10px; font-weight:800; width:90px; color:#34d399;">জমা (৳)</th>
                <th style="text-align:right; border:1px solid #1e293b; padding:6px 8px; font-size:10px; font-weight:800; width:75px; color:#c084fc;">ছাড় (৳)</th>
            </tr>
        </thead>
    `;

    const rowsArray = sorted.map((m, idx) => {
        const bg = idx % 2 === 0 ? 'background:#ffffff;' : 'background:#f8fafc;';
        const bill = safeRound(Number(m.bill) || 0);
        const rawPaid = safeRound(Number(m.paid) || 0);
        const isLess = String(m.receivedType || '').toLowerCase() === 'less';
        const paid = isLess ? 0 : rawPaid;
        const less = isLess ? rawPaid : 0;
        const cleanCust = String(m.customerName || 'গ্রাহক').replace(/^\[.*?\]\s*/, '').trim();
        const noteStr = m.notes || m.receivedFrom || '-';
        return `
            <tr class="print-row-no-break" style="${bg}">
                <td style="text-align:center; border:1px solid #cbd5e1; padding:5px 4px; font-size:10px; font-family:'Inter',sans-serif;">${idx + 1}</td>
                <td style="text-align:center; border:1px solid #cbd5e1; padding:4px; font-size:9.5px; font-family:'Inter',monospace; white-space:nowrap;">
                    <div style="font-weight:700;">${formatAppDate(m.date)}</div>
                    <div style="font-size:8px; color:#64748b; font-family:'Hind Siliguri',sans-serif;">${getDayOfWeekBangla(m.date)}</div>
                </td>
                <td style="text-align:left; border:1px solid #cbd5e1; padding:5px 8px; font-size:10px; font-weight:700; color:#0f172a;">${escapeHTML(cleanCust)}</td>
                <td style="text-align:left; border:1px solid #cbd5e1; padding:5px 8px; font-size:9.5px; color:#475569;">${escapeHTML(noteStr)}</td>
                <td style="text-align:right; border:1px solid #cbd5e1; padding:5px 8px; font-size:10.5px; font-weight:800; font-family:'Inter',monospace; color:#dc2626; white-space:nowrap;">${bill > 0 ? '৳ ' + formatAmountWithComma(bill) : '-'}</td>
                <td style="text-align:right; border:1px solid #cbd5e1; padding:5px 8px; font-size:10.5px; font-weight:800; font-family:'Inter',monospace; color:#15803d; white-space:nowrap;">${paid > 0 ? '৳ ' + formatAmountWithComma(paid) : '-'}</td>
                <td style="text-align:right; border:1px solid #cbd5e1; padding:5px 8px; font-size:10px; font-weight:800; font-family:'Inter',monospace; color:#7e22ce; white-space:nowrap;">${less > 0 ? '৳ ' + formatAmountWithComma(less) : '-'}</td>
            </tr>
        `;
    });

    const summaryHtml = `
        <div style="display:flex; justify-content:space-between; align-items:stretch; margin-top:12px; gap:14px; page-break-inside:avoid;">
            <div style="flex:1; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:10px 14px; font-family:'Hind Siliguri',sans-serif;">
                <div style="font-size:9.5px; font-weight:800; color:#64748b; margin-bottom:3px;">সর্বমোট বিল (কথায়):</div>
                <div style="font-size:12px; font-weight:900; color:#0f172a;">${numberToBanglaWords(totals.totalBill)}</div>
            </div>
            <div style="width:270px; background:#ffffff; border:1.5px solid #0284c7; border-radius:10px; padding:10px 14px; font-family:'Hind Siliguri',sans-serif;">
                <div style="display:flex; justify-content:space-between; font-size:10.5px; margin-bottom:3px;">
                    <span style="color:#991b1b; font-weight:700;">সর্বমোট বিল:</span>
                    <strong style="color:#dc2626; font-family:'Inter',monospace;">৳ ${formatAmountWithComma(totals.totalBill)}</strong>
                </div>
                <div style="display:flex; justify-content:space-between; font-size:10.5px; margin-bottom:3px;">
                    <span style="color:#166534; font-weight:700;">সর্বমোট জমা:</span>
                    <strong style="color:#15803d; font-family:'Inter',monospace;">৳ ${formatAmountWithComma(totals.totalPaid)}</strong>
                </div>
                <div style="display:flex; justify-content:space-between; font-size:10.5px; margin-bottom:4px; border-bottom:1px dashed #cbd5e1; padding-bottom:4px;">
                    <span style="color:#6b21a8; font-weight:700;">মোট ছাড় (Less):</span>
                    <strong style="color:#7e22ce; font-family:'Inter',monospace;">৳ ${formatAmountWithComma(totals.totalLess)}</strong>
                </div>
                <div style="display:flex; justify-content:space-between; font-size:11.5px; padding-top:2px;">
                    <span style="color:#0369a1; font-weight:900;">মেমোর অবশিষ্ট বকেয়া:</span>
                    <strong style="color:${totals.netDue > 0 ? '#dc2626' : '#15803d'}; font-size:13.5px; font-family:'Inter',monospace;">৳ ${formatAmountWithComma(Math.abs(totals.netDue))}</strong>
                </div>
            </div>
        </div>
    `;

    const signatureHtml = `
        <div class="signature-last-page-block" style="margin-top:42px; page-break-inside:avoid;">
            <div style="display:flex; justify-content:space-between; padding:0 40px;">
                <div style="border-top:1.2px dashed #64748b; width:165px; text-align:center; font-size:10.5px; font-weight:700; padding-top:6px;">প্রস্তুতকারীর স্বাক্ষর</div>
                <div style="border-top:1.2px dashed #64748b; width:165px; text-align:center; font-size:10.5px; font-weight:700; padding-top:6px;">কর্তৃপক্ষের স্বাক্ষর</div>
            </div>
        </div>
    `;

    const paginatedHtml = await smartPaginatePrint({
        rowsArray,
        page1HeaderHtml,
        repeatHeaderHtml,
        tableColHeaderHtml,
        summaryHtml,
        signatureHtml,
        formattedDate: formattedToday
    });

    printViaIframe(paginatedHtml, '', `Consolidated_Memo_${cleanVoucher}`);
}
