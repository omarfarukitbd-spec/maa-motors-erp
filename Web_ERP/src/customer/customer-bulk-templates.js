import { formatAmountWithComma } from '../utils.js';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(val) {
    return String(val ?? '').replace(/\d/g, d => BN_DIGITS[Number(d)]);
}

/**
 * Computes how many days have elapsed since the customer's last payment (or txn/opening fallback).
 * Follows the same Ground Truth Recency Law as financial-summary-aging.js.
 */
export function computeDaysInactive(customer, activityMap, todayStr) {
    const act = (activityMap && activityMap[customer.id]) ? activityMap[customer.id] : {};
    const lastPaymentDate = act.latestPaymentDate || (typeof customer.lastPaymentDate === 'string' && customer.lastPaymentDate ? customer.lastPaymentDate : null);
    const lastTxnDate = act.latestTxnDate || (typeof customer.lastTxnDate === 'string' && customer.lastTxnDate ? customer.lastTxnDate : null);

    let effectiveDate = '';
    let dateSource = 'none';

    if (lastPaymentDate) {
        effectiveDate = lastPaymentDate;
        dateSource = 'payment';
    } else if (lastTxnDate) {
        effectiveDate = lastTxnDate;
        dateSource = 'txn';
    } else if (typeof customer.openingDate === 'string' && customer.openingDate) {
        effectiveDate = customer.openingDate;
        dateSource = 'opening';
    } else if (customer.createdAt) {
        if (typeof customer.createdAt === 'string') effectiveDate = customer.createdAt.split('T')[0];
        else if (customer.createdAt.toDate) effectiveDate = customer.createdAt.toDate().toISOString().split('T')[0];
        if (effectiveDate) dateSource = 'created';
    }

    if (!effectiveDate) {
        return { daysInactive: null, effectiveDate: '', dateSource: 'none' };
    }

    const dToday = new Date(todayStr);
    const dEff = new Date(effectiveDate);
    if (Number.isNaN(dToday.getTime()) || Number.isNaN(dEff.getTime())) {
        return { daysInactive: null, effectiveDate, dateSource };
    }

    const diffDays = Math.max(0, Math.floor((dToday.getTime() - dEff.getTime()) / 86400000));
    return { daysInactive: diffDays, effectiveDate, dateSource };
}

/**
 * Returns HTML badge showing payment inactivity days
 */
export function renderInactiveBadge(daysInactive, dateSource) {
    if (daysInactive === null) {
        return '<span class="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[10px] font-bold">তারিখ নেই</span>';
    }
    if (daysInactive === 0) {
        return '<span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">আজকে</span>';
    }
    let colorCls = 'bg-slate-800 text-slate-300 border-slate-700';
    if (daysInactive >= 60) colorCls = 'bg-rose-500/20 text-rose-300 border-rose-500/40';
    else if (daysInactive >= 30) colorCls = 'bg-red-500/15 text-red-400 border-red-500/35';
    else if (daysInactive >= 14) colorCls = 'bg-amber-500/15 text-amber-300 border-amber-500/35';

    const suffix = dateSource === 'payment' ? 'পেমেন্ট নেই' : 'জমা নেই';
    return `<span class="px-2 py-0.5 rounded-full border ${colorCls} text-[10px] font-black whitespace-nowrap">${toBnDigits(daysInactive)} দিন ${suffix}</span>`;
}

/**
 * Builds pure-ASCII BulkSMSBD message mentioning inactive payment days when applicable
 */
export function buildBulkSmsText(customer, shopName, dateStr) {
    const accStr = customer.accountNo ? ` (${customer.accountNo})` : '';
    const absAmount = formatAmountWithComma(Math.abs(customer.totalDue || 0));
    const englishName = (typeof window.toBanglishName === 'function' ? window.toBanglishName(customer.name) : customer.name) || 'Customer';

    let rawMsg = '';
    if (customer.totalDue > 0 && customer.daysInactive !== null && customer.daysInactive >= 1) {
        rawMsg = `Reminder: Dear ${englishName}${accStr}, you have not made any payment in the last ${customer.daysInactive} days. Current due is Tk ${absAmount}. Kindly pay urgently. - ${shopName}`;
    } else {
        const balanceText = (customer.totalDue < 0) ? `Advance is Tk ${absAmount}` : `due is Tk ${absAmount}`;
        rawMsg = `Reminder: Dear ${englishName}${accStr}, your ${balanceText} on ${dateStr}. Kindly clear payment soon. Thanks! - ${shopName}`;
    }

    return rawMsg.replace(/\s+/g, ' ').replace(/[^\x00-\x7F]/g, '');
}

/**
 * Builds Bengali WhatsApp reminder message mentioning inactive payment days when applicable
 */
export function buildBulkWhatsAppText(customer, shopName, dateStr) {
    const accStr = customer.accountNo ? ` (${customer.accountNo})` : '';
    const absAmount = formatAmountWithComma(Math.abs(customer.totalDue || 0));

    if (customer.totalDue > 0 && customer.daysInactive !== null && customer.daysInactive >= 1) {
        return `আসসালামু আলাইকুম ${customer.name}${accStr},\n${shopName} থেকে বলছি। আপনি গত ${toBnDigits(customer.daysInactive)} দিন ধরে কোনো পেমেন্ট করেননি।\nবর্তমানে আপনার মোট বকেয়া: ৳ ${absAmount}\nঅনুগ্রহ করে দ্রুত বকেয়া পরিশোধ করার অনুরোধ রইলো। ধন্যবাদ!`;
    }

    const balanceText = (customer.totalDue < 0) ? `অ্যাডভান্স জমা: ৳ ${absAmount}` : `বকেয়া পরিমাণ: ৳ ${absAmount}`;
    return `Dear ${customer.name}${accStr},\nআপনার ${balanceText}\nতারিখ: ${dateStr}\nঅনুগ্রহ করে দ্রুত পেমেন্ট পরিশোধের অনুরোধ করা হচ্ছে।\nধন্যবাদ! - ${shopName}`;
}
