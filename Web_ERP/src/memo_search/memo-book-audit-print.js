import { SettingsDAO } from '../dao.js';
import { formatAmountWithComma, escapeHTML, formatAppDate, getDayOfWeekBangla, safeRound, renderPrintHeader, renderRepeatHeader } from '../utils.js';
import { smartPaginatePrint, printViaIframe } from '../utils/smart-print-engine.js';
import { numberToBanglaWords } from '../utils/currency-words.js';

/**
 * Print Ultra-Premium Smart PDF Memo Book Audit & Reconciliation Report
 */
export async function printMemoBookAuditReport(summary, memos) {
    if (!summary || !memos) return;

    let settings = {};
    try {
        settings = (await SettingsDAO.getAppSettings()) || {};
    } catch (e) {
        console.warn("Settings fetch error:", e);
    }

    const reportDate = formatAppDate(new Date().toISOString().split('T')[0]);
    const uniqueCount = Number(summary.uniqueFound ?? 0);
    const totalEntries = Number(summary.totalFound ?? memos.length);
    const hasConsolidatedEntries = totalEntries > uniqueCount;

    // 1. Official Mother PDF Header
    const masterHeaderHtml = `
        ${renderPrintHeader(settings, {
            title: 'মেমো বহি নিরীক্ষা ও মেলানো (সমন্বিত)',
            pageLabel: 'রেঞ্জ',
            pageNo: `#${summary.startNo} - #${summary.endNo}`
        })}
        <div style="display:flex; justify-content:space-between; align-items:center; background:#f8fafc; border:1px solid #cbd5e1; border-left:4px solid #0284c7; border-radius:4px; padding:4px 10px; margin-bottom:5px; font-family:'Anek Bangla','Hind Siliguri',sans-serif; font-size:9px; color:#0f172a;">
            <span>মেমো রেঞ্জ: <strong>#${summary.startNo} হতে #${summary.endNo}</strong> (${uniqueCount}/${summary.totalExpected}টি মেমো পাতা${hasConsolidatedEntries ? ` • মোট ${totalEntries}টি এন্ট্রি সমন্বিত` : ''})</span>
            <span>রিপোর্ট তারিখ: <strong>${reportDate}</strong></span>
        </div>
    `;

    // 2. Compact 5-KPI Summary Matrix
    const kpiMatrixHtml = `
        <div style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin-bottom: 5px; font-family: 'Hind Siliguri', sans-serif;">
            <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 5px; padding: 3px 5px; text-align: center;">
                <div style="font-size: 8px; font-weight: 700; color: #0369a1;">মোট মেমো পাতা</div>
                <div style="font-size: 10px; font-weight: 900; color: #0284c7; font-family: 'Inter', sans-serif;">${uniqueCount} / ${summary.totalExpected} টি</div>
                ${hasConsolidatedEntries ? `<div style="font-size: 7px; font-weight: 700; color: #475569;">(${totalEntries}টি এন্ট্রি সমন্বিত)</div>` : ''}
            </div>
            <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 5px; padding: 3px 5px; text-align: center;">
                <div style="font-size: 8px; font-weight: 700; color: #b91c1c;">মোট বিল (Debit)</div>
                <div style="font-size: 10px; font-weight: 900; color: #dc2626; font-family: 'Inter', sans-serif;">৳ ${formatAmountWithComma(summary.totalBill)}</div>
            </div>
            <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 5px; padding: 3px 5px; text-align: center;">
                <div style="font-size: 8px; font-weight: 700; color: #15803d;">মোট জমা (Credit)</div>
                <div style="font-size: 10px; font-weight: 900; color: #16a34a; font-family: 'Inter', sans-serif;">৳ ${formatAmountWithComma(summary.totalPaid)}</div>
            </div>
            <div style="background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 5px; padding: 3px 5px; text-align: center;">
                <div style="font-size: 8px; font-weight: 700; color: #7e22ce;">মোট ছাড় (Less)</div>
                <div style="font-size: 10px; font-weight: 900; color: #9333ea; font-family: 'Inter', sans-serif;">৳ ${formatAmountWithComma(summary.totalLess)}</div>
            </div>
            <div style="background: #fff7ed; border: 1px solid #fed7aa; border-radius: 5px; padding: 3px 5px; text-align: center;">
                <div style="font-size: 8px; font-weight: 700; color: #c2410c;">অবশিষ্ট বকেয়া</div>
                <div style="font-size: 10px; font-weight: 900; color: ${summary.totalNetDue > 0 ? '#ea580c' : '#16a34a'}; font-family: 'Inter', sans-serif;">৳ ${formatAmountWithComma(summary.totalNetDue)}</div>
            </div>
        </div>
    `;

    // 3. Missing & Duplicate Memo Warning Strips
    let gapAlertHtml = '';
    if (summary.missingNumbers && summary.missingNumbers.length > 0) {
        gapAlertHtml += `
            <div style="background: #fef2f2; border: 1px solid #f87171; border-radius: 5px; padding: 3px 6px; margin-bottom: 4px; font-size: 8.5px; color: #b91c1c; font-family: 'Hind Siliguri', sans-serif; font-weight: 700;">
                [সতর্কতা] ${summary.missingNumbers.length}টি মেমো বাদ পড়েছে / মিসিং: <strong>#${summary.missingNumbers.join(', #')}</strong>
            </div>
        `;
    }
    if (summary.exactDuplicates && summary.exactDuplicates.length > 0) {
        gapAlertHtml += `
            <div style="background: #fffbeb; border: 1px solid #f59e0b; border-radius: 5px; padding: 3px 6px; margin-bottom: 4px; font-size: 8.5px; color: #b45309; font-family: 'Hind Siliguri', sans-serif; font-weight: 700;">
                [সতর্কতা] ${summary.exactDuplicates.length}টি মেমো নম্বরে সম্ভাব্য ডাবল এন্ট্রি রয়েছে: <strong>#${summary.exactDuplicates.map(d => `${d.number} (${d.count}টি)`).join(', #')}</strong>
            </div>
        `;
    }
    if (summary.splitMemos && summary.splitMemos.length > 0) {
        gapAlertHtml += `
            <div style="background: #f0fdf4; border: 1px solid #86efac; border-radius: 5px; padding: 3px 6px; margin-bottom: 4px; font-size: 8.5px; color: #166534; font-family: 'Hind Siliguri', sans-serif; font-weight: 700;">
                [তথ্য] ${summary.splitMemos.length}টি মেমোতে একাধিক এন্ট্রি/ছাড় সমন্বয় করে ১ সারিতে দেখানো হয়েছে: <strong>#${summary.splitMemos.map(d => `${d.number} (${d.count}টি${d.totalBill > 0 ? ` • ৳${formatAmountWithComma(d.totalBill)}` : ''})`).join(', #')}</strong>
            </div>
        `;
    }

    const page1HeaderHtml = `
        <div style="margin-bottom: 5px;">
            ${masterHeaderHtml}
            ${kpiMatrixHtml}
            ${gapAlertHtml}
        </div>
    `;

    // 4. Compact Repeat Header for Pages 2+
    const repeatHeaderHtml = renderRepeatHeader(
        `মেমো বহি নিরীক্ষা ও মেলানো (#${summary.startNo} - #${summary.endNo})`,
        `রিপোর্ট তারিখ: ${reportDate}`
    );

    // 5. Consolidate Memos by Unique Memo Number (1 Memo = 1 Row)
    const groupedMap = new Map();
    memos.forEach(m => {
        const key = m.voucherNum !== undefined && m.voucherNum !== null ? m.voucherNum : String(m.voucherNo || m.id);
        if (!groupedMap.has(key)) {
            groupedMap.set(key, []);
        }
        groupedMap.get(key).push(m);
    });

    const consolidatedMemos = Array.from(groupedMap.entries()).map(([voucherKey, group]) => {
        let bill = 0;
        let actualPaid = 0;
        let actualLess = 0;
        const datesSet = new Set();
        const methodsSet = new Set();
        const customersMap = new Map();

        group.forEach(m => {
            const mBill = Number(m.bill) || 0;
            const mPaid = Number(m.paid) || 0;
            const rType = String(m.receivedType || '').trim();
            const rFrom = String(m.receivedFrom || '').trim();
            const isLess = rType === 'Less' || /less|ছাড়|discount|কমিশন|সমন্বয়/i.test(rType) || /less|ছাড়|discount/i.test(rFrom);

            bill = safeRound(bill + mBill);
            if (isLess) {
                actualLess = safeRound(actualLess + mPaid);
            } else if (mPaid > 0) {
                actualPaid = safeRound(actualPaid + mPaid);
                if (rType) methodsSet.add(rType);
            }

            if (m.date) datesSet.add(m.date);

            const cleanCustName = String(m.customerName || 'গ্রাহক').replace(/^\[.*?\]\s*/, '').trim();
            if (!customersMap.has(cleanCustName)) {
                customersMap.set(cleanCustName, {
                    name: cleanCustName,
                    accountNo: m.customerAccountNo || '',
                    phone: m.customerPhone || ''
                });
            }
        });

        const sortedDates = Array.from(datesSet).sort((a, b) => a.localeCompare(b));
        const customersList = Array.from(customersMap.values());
        const netRowDue = safeRound(bill - (actualPaid + actualLess));

        return {
            voucherNum: voucherKey,
            entryCount: group.length,
            firstDate: sortedDates[0] || group[0]?.date || '',
            lastDate: sortedDates[sortedDates.length - 1] || group[0]?.date || '',
            hasMultiDates: sortedDates.length > 1,
            primaryCustomer: customersList[0] || { name: 'গ্রাহক', accountNo: '', phone: '' },
            extraCustomersCount: Math.max(0, customersList.length - 1),
            bill,
            actualPaid,
            actualLess,
            netRowDue,
            methods: Array.from(methodsSet)
        };
    });

    // 6. Table Rows Array for DOM measurement (1 Memo Leaf = 1 Clean Row)
    const rowsArray = consolidatedMemos.map((row, idx) => {
        const isExactDup = summary.exactDuplicates?.some(d => d.number === row.voucherNum);
        const isMulti = row.entryCount > 1;

        let pBadge = '';
        if (isExactDup) {
            pBadge = `<div style="font-size:7px; color:#d97706; font-weight:800; line-height:1.1;">(Dup? • ${row.entryCount}টি)</div>`;
        } else if (isMulti) {
            pBadge = `<div style="font-size:7px; color:#0284c7; font-weight:800; line-height:1.1;">(${row.entryCount}টি এন্ট্রি)</div>`;
        } else if (row.actualLess > 0 && row.bill === 0) {
            pBadge = '<div style="font-size:7px; color:#9333ea; font-weight:800; line-height:1.1;">(Less)</div>';
        }

        let methodLabel = 'বাকিতে';
        if (row.actualPaid > 0 && row.actualLess > 0) {
            methodLabel = `${row.methods.join('/') || 'জমা'} + ছাড়`;
        } else if (row.actualPaid > 0) {
            methodLabel = row.methods.join(', ') || 'জমা';
        } else if (row.actualLess > 0 && row.bill > 0) {
            methodLabel = 'বাকিতে + ছাড়';
        } else if (row.actualLess > 0) {
            methodLabel = 'ছাড় (Less)';
        }

        const dateCellHtml = row.hasMultiDates
            ? `<div style="font-weight: 700;">${formatAppDate(row.firstDate)}</div><div style="font-size: 7px; color: #64748b; font-family: 'Inter', sans-serif; font-weight: 600;">– ${formatAppDate(row.lastDate)}</div>`
            : `<div style="font-weight: 700;">${formatAppDate(row.firstDate)}</div><div style="font-size: 7.5px; color: #64748b; font-family: 'Hind Siliguri', sans-serif; font-weight: 600;">${getDayOfWeekBangla(row.firstDate)}</div>`;

        const cust = row.primaryCustomer;
        const bgStyle = idx % 2 === 1 ? 'background: #f8fafc;' : 'background: #ffffff;';

        return `
            <tr class="print-row-no-break" style="${bgStyle}">
                <td style="text-align:center; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 2px; font-size: 8.5px; font-family: 'Inter', sans-serif;">${idx + 1}</td>
                <td style="text-align:center; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 2px; font-size: 9px; font-weight: 800; font-family: 'Inter', monospace; color: #0284c7;">
                    #${escapeHTML(String(row.voucherNum))}
                    ${pBadge}
                </td>
                <td style="text-align:center; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 2px; font-size: 8.5px; font-family: 'Inter', sans-serif; white-space: nowrap;">${dateCellHtml}</td>
                <td style="text-align:left; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 9px; font-family: 'Hind Siliguri', 'Inter', sans-serif; line-height: 1.2; color: #0f172a;">
                    <strong>${escapeHTML(cust.name)}</strong>
                    ${row.extraCustomersCount > 0 ? `<span style="font-size:7.5px; color:#7e22ce; font-weight:700; margin-left:3px;">(+${row.extraCustomersCount} জন)</span>` : ''}
                    ${cust.accountNo ? `<span style="font-size:7.5px; color:#0284c7; margin-left:2px;">[${escapeHTML(cust.accountNo)}]</span>` : ''}
                    ${cust.phone ? `<span style="font-size:7.5px; color:#64748b; margin-left:2px;">(${escapeHTML(cust.phone)})</span>` : ''}
                </td>
                <td style="text-align:right; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 9.5px; font-weight: 900; color: #dc2626; font-family: 'Inter', sans-serif; white-space: nowrap;">${row.bill > 0 ? '৳ ' + formatAmountWithComma(row.bill) : '-'}</td>
                <td style="text-align:right; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 9.5px; font-weight: 900; color: #16a34a; font-family: 'Inter', sans-serif; white-space: nowrap;">${row.actualPaid > 0 ? '৳ ' + formatAmountWithComma(row.actualPaid) : '-'}</td>
                <td style="text-align:right; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 9.5px; font-weight: 900; color: #9333ea; font-family: 'Inter', sans-serif; white-space: nowrap;">${row.actualLess > 0 ? '৳ ' + formatAmountWithComma(row.actualLess) : '-'}</td>
                <td style="text-align:center; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 2px; font-size: 8px; font-family: 'Hind Siliguri', sans-serif; color: #475569; white-space: nowrap;">${escapeHTML(methodLabel)}</td>
                <td style="text-align:right; vertical-align:middle; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 9px; font-weight: 800; font-family: 'Inter', sans-serif; color: ${row.netRowDue > 0 ? '#dc2626' : '#16a34a'}; white-space: nowrap;">${row.netRowDue > 0 ? '৳ ' + formatAmountWithComma(row.netRowDue) : 'পরিশোধিত'}</td>
            </tr>
        `;
    });

    const tableColHeaderHtml = `
        <thead>
            <tr style="background: #f1f5f9; border-bottom: 2px solid #cbd5e1;">
                <th style="text-align: center; border: 1px solid #cbd5e1; padding: 3px 2px; font-size: 8.5px; font-weight: 900; color: #1e293b; width: 22px;">SL</th>
                <th style="text-align: center; border: 1px solid #cbd5e1; padding: 3px 2px; font-size: 8.5px; font-weight: 900; color: #1e293b; width: 52px;">মেমো</th>
                <th style="text-align: center; border: 1px solid #cbd5e1; padding: 3px 2px; font-size: 8.5px; font-weight: 900; color: #1e293b; width: 58px;">তারিখ</th>
                <th style="text-align: left; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 8.5px; font-weight: 900; color: #1e293b;">কাস্টমার ও অ্যাকাউন্ট</th>
                <th style="text-align: right; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 8.5px; font-weight: 900; color: #dc2626; width: 70px;">বিল (Debit)</th>
                <th style="text-align: right; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 8.5px; font-weight: 900; color: #16a34a; width: 70px;">জমা (Credit)</th>
                <th style="text-align: right; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 8.5px; font-weight: 900; color: #9333ea; width: 65px;">ছাড় (Less)</th>
                <th style="text-align: center; border: 1px solid #cbd5e1; padding: 3px 2px; font-size: 8px; font-weight: 900; color: #1e293b; width: 60px;">মাধ্যম</th>
                <th style="text-align: right; border: 1px solid #cbd5e1; padding: 3px 4px; font-size: 8.5px; font-weight: 900; color: #1e293b; width: 70px;">বকেয়া (৳)</th>
            </tr>
        </thead>
    `;

    const summaryHtml = `
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-top: 6px; page-break-inside: avoid; break-inside: avoid;">
            <div style="width: 52%; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 4px 6px; font-family: 'Hind Siliguri', sans-serif;">
                <div style="font-size: 9px; font-weight: 700; color: #334155;">
                    কথায় (আদায়): <span style="font-weight: 900; color: #15803d;">${numberToBanglaWords(summary.totalPaid)}</span>
                </div>
                <div style="display: flex; gap: 8px; font-size: 8.5px; color: #64748b; margin-top: 1px;">
                    <span>ক্যাশ: <strong>৳ ${formatAmountWithComma(summary.paymentDistribution?.cash || 0)}</strong></span>
                    <span>ব্যাংক: <strong>৳ ${formatAmountWithComma(summary.paymentDistribution?.bank || 0)}</strong></span>
                    <span>ছাড়: <strong>৳ ${formatAmountWithComma(summary.totalLess)}</strong></span>
                </div>
            </div>

            <div style="width: 44%; background: #f0fdf4; border: 1px solid #86efac; border-radius: 5px; padding: 4px 6px; font-family: 'Hind Siliguri', sans-serif;">
                <div style="display: flex; justify-content: space-between; font-size: 9px; margin-bottom: 1px;">
                    <span style="color: #166534; font-weight: 700;">মোট মেমো পাতা:</span>
                    <strong style="color: #0f172a; font-weight: 900;">${uniqueCount} / ${summary.totalExpected} টি (${summary.collectionRate}% আদায়)</strong>
                </div>
                ${hasConsolidatedEntries ? `<div style="display: flex; justify-content: space-between; font-size: 8px; color: #475569; margin-bottom: 1px;"><span>সমন্বিত এন্ট্রি সংখ্যা:</span><strong>${totalEntries} টি এন্ট্রি</strong></div>` : ''}
                <div style="display: flex; justify-content: space-between; font-size: 10px; border-top: 1px dashed #86efac; padding-top: 1px;">
                    <span style="color: #166534; font-weight: 900;">সর্বমোট আদায় (Paid):</span>
                    <strong style="color: #15803d; font-size: 11px; font-weight: 900;">৳ ${formatAmountWithComma(summary.totalPaid)}</strong>
                </div>
            </div>
        </div>
    `;

    // 7. Exactly 2 Signatures: Left = Manager, Right = In-Charge / Office Boss with Offline Seal Boxes
    const signatureHtml = `
        <div class="signature-last-page-block" style="margin-top: 48px; page-break-inside: avoid; break-inside: avoid; font-family: 'Anek Bangla', 'Hind Siliguri', sans-serif !important;">
            <div style="display: flex; justify-content: space-between; padding: 0 45px;">
                <div style="width: 170px; text-align: center; font-family: 'Anek Bangla', 'Hind Siliguri', sans-serif !important;">
                    <div style="border: 1px dashed #94a3b8; height: 38px; margin-bottom: 6px; border-radius: 4px; background: rgba(248, 250, 252, 0.4);"></div>
                    <div style="border-top: 1.2px dashed #64748b; padding-top: 6px;">
                        <div style="font-size: 10.5px; font-weight: 900; color: #0f172a; font-family: 'Anek Bangla', 'Hind Siliguri', sans-serif !important;">ম্যানেজার</div>
                        <div style="font-size: 8px; font-weight: 600; color: #64748b; font-family: 'Anek Bangla', 'Hind Siliguri', sans-serif !important;">মেসার্স মা মোটরস</div>
                    </div>
                </div>
                <div style="width: 170px; text-align: center; font-family: 'Anek Bangla', 'Hind Siliguri', sans-serif !important;">
                    <div style="border: 1px dashed #94a3b8; height: 38px; margin-bottom: 6px; border-radius: 4px; background: rgba(248, 250, 252, 0.4);"></div>
                    <div style="border-top: 1.2px dashed #64748b; padding-top: 6px;">
                        <div style="font-size: 10.5px; font-weight: 900; color: #0f172a; font-family: 'Anek Bangla', 'Hind Siliguri', sans-serif !important;">ইনচার্জ বা অফিস বস</div>
                        <div style="font-size: 8px; font-weight: 600; color: #64748b; font-family: 'Anek Bangla', 'Hind Siliguri', sans-serif !important;">অনুমোদন ও সিলমোহর</div>
                    </div>
                </div>
            </div>
        </div>
    `;

    const pdfTitle = `মেমো_বুক_অডিট_রেঞ্জ_${summary.startNo}_হতে_${summary.endNo}_${reportDate.replace(/\//g, '-')}`;

    const pagesHtml = await smartPaginatePrint({
        page1HeaderHtml,
        repeatHeaderHtml,
        tableColHeaderHtml,
        rowsArray,
        summaryHtml,
        signatureHtml,
        formattedDate: reportDate
    });

    const unifiedFontCss = `
        * {
            font-family: 'Anek Bangla', 'Hind Siliguri', 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
        }
    `;

    await printViaIframe(pagesHtml, unifiedFontCss, pdfTitle);
}
