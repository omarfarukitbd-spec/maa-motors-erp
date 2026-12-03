import { formatAmountWithComma, toDBDate, buildSmsMessage } from '../utils.js';
import { calculateElapsedDays } from '../financial_summary/financial-summary-aging.js';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(val) {
    return String(val ?? '').replace(/\d/g, d => BN_DIGITS[Number(d)]);
}

/**
 * Computes how many days have elapsed since the customer's last payment (or txn/opening fallback).
 * Uses calculateElapsedDays (UTC-exact) & toDBDate so DD/MM/YYYY and YYYY-MM-DD both work accurately.
 */
export function computeDaysInactive(customer, activityMap, todayStr) {
    const act = (activityMap && activityMap[customer.id]) ? activityMap[customer.id] : {};
    const lastPaymentDate = act.latestPaymentDate || (typeof customer.lastPaymentDate === 'string' && customer.lastPaymentDate ? toDBDate(customer.lastPaymentDate.trim()) : null);
    const lastTxnDate = act.latestTxnDate || (typeof customer.lastTxnDate === 'string' && customer.lastTxnDate ? toDBDate(customer.lastTxnDate.trim()) : null);

    let effectiveDate = '';
    let dateSource = 'none';

    if (lastPaymentDate) {
        effectiveDate = lastPaymentDate;
        dateSource = 'payment';
    } else if (lastTxnDate) {
        effectiveDate = lastTxnDate;
        dateSource = 'txn';
    } else if (typeof customer.openingDate === 'string' && customer.openingDate) {
        effectiveDate = toDBDate(customer.openingDate.trim());
        dateSource = 'opening';
    } else if (customer.createdAt) {
        if (typeof customer.createdAt === 'string') effectiveDate = toDBDate(customer.createdAt.split('T')[0]);
        else if (customer.createdAt.toDate) effectiveDate = customer.createdAt.toDate().toISOString().split('T')[0];
        if (effectiveDate) dateSource = 'created';
    }

    if (!effectiveDate) {
        return { daysInactive: null, effectiveDate: '', dateSource: 'none' };
    }

    const diffDays = calculateElapsedDays(effectiveDate, todayStr);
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

function resolveEnglishShopName(rawShop) {
    const str = String(rawShop || '').trim();
    if (!str) return "M/S. MAA-MOTOR'S";

    // If shopName has both Bengali and English (e.g. "মেসার্স মা মোটরস (M/S. MAA-MOTOR'S)"), use the clean English part
    const asciiOnly = str.replace(/[^\x00-\x7F]/g, ' ').replace(/\s+/g, ' ').trim();
    if (/[a-zA-Z]{2,}/.test(asciiOnly)) {
        return asciiOnly.replace(/^\((.+)\)$/, '$1').trim();
    }

    if (typeof window !== 'undefined' && typeof window.toBanglishName === 'function') {
        return window.toBanglishName(str) || "M/S. MAA-MOTOR'S";
    }
    return str;
}

/**
 * Builds pure-ASCII BulkSMSBD message using Settings templates (smsTemplateInactiveReminder / smsTemplateReminder)
 */
export function buildBulkSmsText(customer, settings = {}, dateStr = '') {
    const shopName = resolveEnglishShopName(settings?.shopName);
    const dueAmt = Number(customer.totalDue) || 0;
    const englishName = (typeof window !== 'undefined' && typeof window.toBanglishName === 'function' ? window.toBanglishName(customer.name) : customer.name) || 'Customer';
    const hasInactiveDays = dueAmt > 0 && customer.daysInactive !== null && customer.daysInactive >= 1;

    const defaultReminder = 'Reminder: Dear Sir [AccNo], your due is Tk [Due] on [Date]. Kindly clear payment soon. Thanks! - [Shop]';
    const defaultInactive = 'Reminder: Dear Sir [AccNo], no payment received in last [Days] days. Your due is Tk [Due] on [Date]. Please pay urgently. - [Shop]';

    const template = hasInactiveDays ? settings?.smsTemplateInactiveReminder : settings?.smsTemplateReminder;
    const fallback = hasInactiveDays ? defaultInactive : defaultReminder;

    return buildSmsMessage(template, fallback, {
        name: englishName,
        accountNo: customer.accountNo || '',
        shopName,
        date: dateStr,
        due: formatAmountWithComma(Math.abs(dueAmt)),
        rawDue: dueAmt,
        days: customer.daysInactive || 0
    });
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
