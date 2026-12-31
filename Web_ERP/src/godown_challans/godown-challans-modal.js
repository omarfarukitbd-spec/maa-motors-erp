import { GodownChallansDAO } from './godown-challans-dao.js';
import { SettingsDAO } from '../dao.js';
import {
    showToast,
    promptSecurityPin,
    escapeHTML,
    formatAppDate,
    renderPrintHeader,
    renderRepeatHeader
} from '../utils.js';
import { smartPaginatePrint, printViaIframe } from '../utils/smart-print-engine.js';

/**
 * Format timestamp or date string to readable Bengali/English
 */
function formatDate(dateVal) {
    if (!dateVal) return '—';
    try {
        let d;
        if (typeof dateVal === 'string') {
            d = new Date(dateVal);
        } else if (dateVal.toDate) {
            d = dateVal.toDate();
        } else if (dateVal.seconds) {
            d = new Date(dateVal.seconds * 1000);
        } else {
            d = new Date(dateVal);
        }
        if (isNaN(d.getTime())) return String(dateVal);
        return formatAppDate(d);
    } catch (e) {
        console.error('Date format error:', e);
        return String(dateVal);
    }
}

/**
 * Open detail and print modal for a challan
 */
export async function viewGodownChallanDetail(id, challansCache) {
    const challan = (challansCache || []).find(c => c.id === id);
    if (!challan) {
        showToast('চালানের তথ্য পাওয়া যায়নি', 'error');
        return;
    }

    const isInward = challan.sessionType === 'inward';
    const typeLabel = isInward ? 'আনলোডিং চালান (গাড়ি থেকে নামানো)' : 'ডেলিভারি চালান (গাড়িতে মাল তোলা)';
    const partyLabel = isInward ? 'মাল প্রেরণকারী / উৎস' : 'মাল প্রাপক / কাস্টমার';
    const items = challan.items || [];

    const itemsHtml = items.length > 0 ? items.map((it, idx) => `
        <tr class="border-b border-slate-700/60">
            <td class="py-2 px-3 text-center text-slate-400 font-mono">${idx + 1}</td>
            <td class="py-2 px-3 font-bold text-white">${escapeHTML(it.partNameBn || it.name || '—')}</td>
            <td class="py-2 px-3 text-slate-300">${escapeHTML(it.rootGroup || it.category || 'অন্যান্য')}</td>
            <td class="py-2 px-3 text-right font-black text-white font-mono">${(Number(it.quantity) || 0).toLocaleString('en-IN')} ${escapeHTML(it.unit || 'পিস')}</td>
            <td class="py-2 px-3 text-slate-400 text-xs">${escapeHTML(it.remarks || '—')}</td>
        </tr>
    `).join('') : `
        <tr><td colspan="5" class="py-4 text-center text-slate-500">কোনো পার্টস বিবরণ যুক্ত নেই</td></tr>
    `;

    const modalHtml = `
        <div class="text-left font-bn p-2">
            <!-- Header -->
            <div class="text-center border-b border-slate-700 pb-3 mb-4">
                <h3 class="text-xl font-black text-white">মেসার্স মা মোটরস (M/S. MAA-MOTOR'S)</h3>
                <p class="text-xs text-slate-300">প্রোপ্রাইটর: মোহাম্মদ এমরান • মোবাইল: 01819-397669, 01815-707934</p>
                <p class="text-[11px] text-slate-400">দোকান নং-২২, রহমান টাওয়ার, ১ নং রেল গেইট, মুরাদপুর, চট্টগ্রাম</p>
                <div class="mt-2 inline-block px-3 py-1 rounded-full text-xs font-black ${isInward ? 'bg-sky-500/20 text-sky-400 border border-sky-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'}">
                    ${typeLabel}
                </div>
            </div>

            <!-- Meta details grid -->
            <div class="grid grid-cols-2 gap-2 text-xs bg-slate-950/60 p-3 rounded-xl border border-slate-800 mb-4">
                <div><span class="text-slate-400">চালান নং:</span> <strong class="text-cyan-400 font-mono">#${escapeHTML(challan.challanNo || challan.id)}</strong></div>
                <div><span class="text-slate-400">তারিখ:</span> <strong class="text-white font-mono">${escapeHTML(formatDate(challan.date))}</strong></div>
                <div><span class="text-slate-400">${partyLabel}:</span> <strong class="text-white">${escapeHTML(challan.customerName || challan.destinationFor || 'মেসার্স মা মোটরস')}</strong></div>
                <div><span class="text-slate-400">মোবাইল:</span> <strong class="text-white font-mono">${escapeHTML(challan.customerPhone || '—')}</strong></div>
                <div><span class="text-slate-400">গাড়ির নম্বর:</span> <strong class="text-white font-mono">${escapeHTML(challan.vehicleNo || '—')}</strong></div>
                <div><span class="text-slate-400">ড্রাইভার:</span> <strong class="text-white">${escapeHTML(challan.driverName || '—')} ${challan.driverMobile ? `(${escapeHTML(challan.driverMobile)})` : ''}</strong></div>
            </div>

            <!-- Items Table -->
            <div class="rounded-lg border border-slate-700 overflow-hidden mb-4">
                <table class="w-full text-xs text-left">
                    <thead class="bg-slate-800/80 text-slate-300">
                        <tr>
                            <th class="py-2 px-3 text-center">নং</th>
                            <th class="py-2 px-3">মালামালের বিবরণ</th>
                            <th class="py-2 px-3">ক্যাটাগরি</th>
                            <th class="py-2 px-3 text-right">পরিমাণ</th>
                            <th class="py-2 px-3">মন্তব্য</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-800">
                        ${itemsHtml}
                    </tbody>
                    <tfoot class="bg-slate-950 font-bold border-t border-slate-700">
                        <tr>
                            <td colspan="3" class="py-2 px-3 text-right text-slate-300">সর্বমোট মাল:</td>
                            <td class="py-2 px-3 text-right text-emerald-400 font-mono text-sm">${(Number(challan.totalPcs) || 0).toLocaleString('en-IN')} পিস</td>
                            <td></td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </div>
    `;

    const res = await Swal.fire({
        title: '',
        html: modalHtml,
        width: '680px',
        background: '#0F172A',
        showCancelButton: true,
        confirmButtonText: '<i class="fa-solid fa-print mr-1"></i> A4 চালান প্রিন্ট',
        cancelButtonText: '<i class="fa-solid fa-xmark mr-1"></i> বন্ধ করুন',
        confirmButtonColor: '#0284C7',
        cancelButtonColor: '#475569',
        customClass: {
            popup: 'rounded-2xl border border-slate-700'
        }
    });

    if (res.isConfirmed) {
        await printGodownChallanA4(challan);
    }
}

/**
 * Print Official M/S. MAA-MOTOR'S ERP A4 Challan using Smart Print Engine
 */
export async function printGodownChallanA4(challan) {
    if (!challan) return;
    let settings = {};
    try {
        settings = (await SettingsDAO.getAppSettings()) || {};
    } catch (e) {
        console.error('Settings fetch error in challan print:', e);
    }

    const isInward = challan.sessionType === 'inward';
    const badgeTitle = isInward ? 'আনলোডিং চালান (খালাস)' : 'ডেলিভারি চালান (গেটপাস)';
    const partyLabel = isInward ? 'মাল প্রেরণকারী / উৎস' : 'প্রাপক ও ডেলিভারির তথ্য';
    const formattedDate = formatDate(challan.date);
    const challanNo = String(challan.challanNo || challan.id || '—');
    const items = challan.items || [];

    const page1HeaderHtml = `
        ${renderPrintHeader(settings, {
            title: badgeTitle,
            pageLabel: 'চালান নং',
            pageNo: `#${challanNo}`
        })}
        <div style="display:flex; justify-content:space-between; align-items:center; background:#f8fafc; border:1px solid #cbd5e1; border-left:4px solid #0284c7; border-radius:4px; padding:4px 10px; margin-bottom:6px; font-size:9.5px; color:#0f172a;">
            <span>চালানের ধরন: <strong>${badgeTitle}</strong></span>
            <span>তারিখ: <strong>${escapeHTML(formattedDate)}</strong></span>
            <span>যাচাই কোড: <strong style="color:#0284c7; font-family:'Inter',monospace;">${escapeHTML(challan.verificationCode || '—')}</strong></span>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px;">
            <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:5px; padding:7px 9px;">
                <div style="font-size:8.5px; font-weight:800; color:#0284c7; border-bottom:1px solid #0284c7; padding-bottom:2px; margin-bottom:4px;">${partyLabel}</div>
                <div style="font-size:11px; font-weight:900; color:#0f172a;">${escapeHTML(challan.customerName || challan.productOwner || 'মেসার্স মা মোটরস শোরুম')}</div>
                <div style="font-size:9px; color:#334155;">মোবাইল: ${escapeHTML(challan.customerPhone || '—')}</div>
                <div style="font-size:8.5px; color:#475569;">ঠিকানা: ${escapeHTML(challan.customerAddress || challan.destinationFor || 'মুরাদপুর, চট্টগ্রাম')}</div>
            </div>
            <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:5px; padding:7px 9px;">
                <div style="font-size:8.5px; font-weight:800; color:#0369a1; border-bottom:1px solid #0369a1; padding-bottom:2px; margin-bottom:4px;">পরিবহন ও গেটপাস তথ্য</div>
                <div style="font-size:11px; font-weight:900; color:#0f172a;">${escapeHTML(challan.vehicleNo || '—')}</div>
                <div style="font-size:9px; color:#334155;">চালক: ${escapeHTML(`${challan.driverName || '—'} ${challan.driverMobile || ''}`.trim())}</div>
                <div style="font-size:8.5px; color:#475569;">সিল: ${escapeHTML(challan.sealNo || 'প্রযোজ্য নয়')} • গেটপাস: ${escapeHTML(challan.gatePassNo || '—')}</div>
            </div>
        </div>
    `;

    const repeatHeaderHtml = renderRepeatHeader(`${badgeTitle} (#${challanNo})`, `তারিখ: ${formattedDate}`);

    const tableColHeaderHtml = `
        <thead>
            <tr style="background:#0f172a; color:#ffffff;">
                <th style="border:1px solid #0f172a; padding:5px 4px; text-align:center; font-size:9px; width:34px;">নং</th>
                <th style="border:1px solid #0f172a; padding:5px 8px; text-align:left; font-size:9px;">মালামালের বিবরণ</th>
                <th style="border:1px solid #0f172a; padding:5px 8px; text-align:left; font-size:9px; width:120px;">ক্যাটাগরি</th>
                <th style="border:1px solid #0f172a; padding:5px 8px; text-align:right; font-size:9px; width:90px;">পরিমাণ</th>
                <th style="border:1px solid #0f172a; padding:5px 8px; text-align:left; font-size:9px; width:110px;">মন্তব্য</th>
            </tr>
        </thead>
    `;

    const rowsArray = items.map((it, idx) => `
        <tr class="print-row-no-break" style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
            <td style="border:1px solid #cbd5e1; padding:5px 4px; text-align:center; font-size:9.5px; font-family:'Inter',sans-serif;">${idx + 1}</td>
            <td style="border:1px solid #cbd5e1; padding:5px 8px; text-align:left; font-size:10px; font-weight:700; color:#0f172a;">${escapeHTML(it.partNameBn || it.name || '—')}</td>
            <td style="border:1px solid #cbd5e1; padding:5px 8px; text-align:left; font-size:9.5px; color:#334155;">${escapeHTML(it.rootGroup || it.category || 'অন্যান্য')}</td>
            <td style="border:1px solid #cbd5e1; padding:5px 8px; text-align:right; font-size:10px; font-weight:800; font-family:'Inter',sans-serif; color:#0f172a;">${(Number(it.quantity) || 0).toLocaleString('en-IN')} ${escapeHTML(it.unit || 'পিস')}</td>
            <td style="border:1px solid #cbd5e1; padding:5px 8px; text-align:left; font-size:9px; color:#475569;">${escapeHTML(it.remarks || '—')}</td>
        </tr>
    `);

    const tableFooterRowsHtml = `
        <tr style="background:#f0fdf4; font-weight:900;">
            <td colspan="3" style="border:1px solid #86efac; padding:6px 8px; text-align:right; font-size:10px; color:#166534;">সর্বমোট মালামাল (${items.length} টি আইটেম):</td>
            <td style="border:1px solid #86efac; padding:6px 8px; text-align:right; font-size:11px; font-family:'Inter',sans-serif; color:#15803d;">${(Number(challan.totalPcs) || 0).toLocaleString('en-IN')} পিস</td>
            <td style="border:1px solid #86efac; padding:6px 8px; text-align:center; font-size:9px; color:#15803d;">১০০% গণনাকৃত</td>
        </tr>
    `;

    const signatureHtml = `
        <div class="signature-last-page-block" style="margin-top:44px; page-break-inside:avoid;">
            <div style="display:flex; justify-content:space-between; padding:0 24px;">
                <div style="width:155px; text-align:center;">
                    <div style="border:1px dashed #94a3b8; height:32px; margin-bottom:6px; border-radius:4px;"></div>
                    <div style="border-top:1.2px dashed #64748b; padding-top:5px;">
                        <div style="font-size:10px; font-weight:800; color:#0f172a;">কাউন্টার কর্মী</div>
                        <div style="font-size:8px; color:#64748b;">${escapeHTML(challan.countedByUserName || 'গোডাউন ইনচার্জ')}</div>
                    </div>
                </div>
                <div style="width:155px; text-align:center;">
                    <div style="border:1px dashed #94a3b8; height:32px; margin-bottom:6px; border-radius:4px;"></div>
                    <div style="border-top:1.2px dashed #64748b; padding-top:5px;">
                        <div style="font-size:10px; font-weight:800; color:#0f172a;">মাল প্রাপক / ড্রাইভার</div>
                        <div style="font-size:8px; color:#64748b;">স্বাক্ষর ও তারিখ</div>
                    </div>
                </div>
                <div style="width:155px; text-align:center;">
                    <div style="border:1px dashed #94a3b8; height:32px; margin-bottom:6px; border-radius:4px;"></div>
                    <div style="border-top:1.2px dashed #64748b; padding-top:5px;">
                        <div style="font-size:10px; font-weight:800; color:#0f172a;">ইনচার্জ / অফিস বস</div>
                        <div style="font-size:8px; color:#64748b;">মেসার্স মা মোটরস</div>
                    </div>
                </div>
            </div>
        </div>
    `;

    const pagesHtml = await smartPaginatePrint({
        page1HeaderHtml,
        repeatHeaderHtml,
        tableColHeaderHtml,
        rowsArray,
        tableFooterRowsHtml,
        signatureHtml,
        formattedDate
    });

    await printViaIframe(pagesHtml, '', `MAA_MOTORS_Challan_${challanNo}`);
}

/**
 * Delete a challan with security PIN verification
 */
export async function deleteGodownChallan(id, challanNo, onSuccess) {
    const verified = await promptSecurityPin();
    if (!verified) return;

    const confirmRes = await Swal.fire({
        title: 'চালান মুছে ফেলতে চান?',
        text: `চালান নং "${challanNo}" স্থায়ীভাবে মুছে ফেলা হবে।`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'হ্যাঁ, মুছুন',
        cancelButtonText: 'বাতিল',
        confirmButtonColor: '#EF4444',
        cancelButtonColor: '#475569',
        background: '#0F172A',
        color: '#FFFFFF'
    });

    if (!confirmRes.isConfirmed) return;

    try {
        await GodownChallansDAO.delete(id);
        if (onSuccess) onSuccess();
        showToast('চালান সফলভাবে মুছে ফেলা হয়েছে', 'success');
    } catch (e) {
        console.error('Delete challan error:', e);
        showToast('চালান মুছতে সমস্যা হয়েছে', 'error');
    }
}
