import { buildMonthlyYearlyBreakdown } from './treasury-calc.js';
import { printTreasuryMonthlyYearlySummary } from './treasury-print.js';
import { formatAmountWithComma, escapeHTML, showToast } from '../utils.js';

/**
 * Opens Monthly & Yearly Treasury Expense / Cashflow Summary Modal
 */
export async function openTreasuryMonthlyYearlyModal(calculatedTransactions = [], onSelectMonth) {
    const breakdown = buildMonthlyYearlyBreakdown(calculatedTransactions);
    if (breakdown.months.length === 0) {
        showToast('সামারি দেখানোর মতো কোনো লেনদেন নেই!', 'info');
        return;
    }

    const yearCards = breakdown.years.map(y => `
        <div class="bg-slate-800/70 border border-slate-700 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="font-black text-amber-400 text-sm"><i class="fa-solid fa-calendar mr-1.5"></i>${escapeHTML(y.year)} (${y.count} টি)</div>
            <div class="flex items-center gap-3 flex-wrap">
                <span class="text-red-400 font-bold">দৈনিক খরচ: ৳ ${formatAmountWithComma(y.dailyExpense)}</span>
                <span class="text-rose-300 font-bold">মোট ব্যয়: ৳ ${formatAmountWithComma(y.totalOutflow)}</span>
                <span class="text-emerald-400 font-bold">মোট আয়: ৳ ${formatAmountWithComma(y.totalInflow)}</span>
            </div>
        </div>
    `).join('');

    const monthRows = breakdown.months.map(m => `
        <tr onclick="window.treasurySelectMonthFromModal('${m.monthKey}')" class="border-b border-slate-800 hover:bg-slate-800/70 cursor-pointer transition-colors">
            <td class="py-2 px-3 text-left font-bold text-white">${escapeHTML(m.label)}</td>
            <td class="py-2 px-2 text-center text-slate-400 font-mono">${m.count}</td>
            <td class="py-2 px-3 text-right font-mono font-black text-red-400">৳ ${formatAmountWithComma(m.dailyExpense)}</td>
            <td class="py-2 px-3 text-right font-mono font-bold text-rose-300">৳ ${formatAmountWithComma(m.otherOutflow)}</td>
            <td class="py-2 px-3 text-right font-mono font-bold text-emerald-400">৳ ${formatAmountWithComma(m.totalInflow)}</td>
        </tr>
    `).join('');

    window.treasurySelectMonthFromModal = (monthKey) => {
        Swal.close();
        if (typeof onSelectMonth === 'function') onSelectMonth(monthKey);
    };

    const res = await Swal.fire({
        title: '<i class="fa-solid fa-chart-column text-amber-400 mr-2"></i>মাসিক ও বাৎসরিক খরচ সামারি',
        width: '760px',
        html: `
            <div class="text-left space-y-4 font-bn max-h-[68vh] overflow-y-auto pr-1">
                <div class="space-y-2">
                    <div class="text-[11px] font-black text-slate-400 uppercase tracking-wider">বাৎসরিক সারসংক্ষেপ (Yearly)</div>
                    ${yearCards}
                </div>
                <div>
                    <div class="flex items-center justify-between mb-1.5">
                        <span class="text-[11px] font-black text-slate-400 uppercase tracking-wider">মাসিক ব্রেকডাউন (যেকোনো মাসে ক্লিক করে ফিল্টার করুন)</span>
                    </div>
                    <div class="border border-slate-800 rounded-xl overflow-hidden">
                        <table class="w-full text-xs">
                            <thead class="bg-slate-950 text-slate-400">
                                <tr>
                                    <th class="py-2 px-3 text-left">মাস</th>
                                    <th class="py-2 px-2 text-center">এন্ট্রি</th>
                                    <th class="py-2 px-3 text-right text-red-400">দৈনিক খরচ (-)</th>
                                    <th class="py-2 px-3 text-right text-rose-300">অন্যান্য ব্যয় (-)</th>
                                    <th class="py-2 px-3 text-right text-emerald-400">মোট ইনফ্লো (+)</th>
                                </tr>
                            </thead>
                            <tbody>${monthRows}</tbody>
                        </table>
                    </div>
                </div>
            </div>
        `,
        showCancelButton: true,
        confirmButtonText: '<i class="fa-solid fa-print mr-1.5"></i>সামারি প্রিন্ট করুন',
        cancelButtonText: 'বন্ধ করুন',
        customClass: {
            popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700',
            confirmButton: 'm3-btn-primary !bg-amber-500 !text-slate-950',
            cancelButton: 'm3-btn-tonal'
        }
    });

    if (res.isConfirmed) {
        await printTreasuryMonthlyYearlySummary(breakdown);
    }
}
