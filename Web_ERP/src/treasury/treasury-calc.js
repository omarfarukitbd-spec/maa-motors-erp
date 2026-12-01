import { safeRound, toDBDate } from '../utils.js';

/**
 *  Treasury Calculations & Invariant Processing Engine
 */

/**
 * Chronologically sort transactions by date and creation time
 * @param {Array} list 
 * @returns {Array} Sorted array
 */
export function sortTreasuryChronologically(list = []) {
    return [...list].sort((a, b) => {
        const dDiff = (a.date || '').localeCompare(b.date || '');
        if (dDiff !== 0) return dDiff;
        const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : (new Date(a.date).getTime() || 0);
        const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : (new Date(b.date).getTime() || 0);
        return timeA - timeB;
    });
}

/**
 * Recalculate running balance across all transactions starting from opening fund
 * @param {Array} rawTxns 
 * @param {number} openingBalance 
 * @returns {Object} { transactions: Array, kpis: Object }
 */
export function calculateTreasuryLedger(rawTxns = [], openingBalance = 0) {
    const sorted = sortTreasuryChronologically(rawTxns);
    let running = safeRound(openingBalance);
    let totalInflow = 0;
    let totalOutflow = 0;

    const transactions = sorted.map((item, index) => {
        const amt = safeRound(item.amount || 0);
        const isInflow = item.type === 'inflow' || item.type === '+';
        if (isInflow) {
            totalInflow = safeRound(totalInflow + amt);
            running = safeRound(running + amt);
        } else {
            totalOutflow = safeRound(totalOutflow + amt);
            running = safeRound(running - amt);
        }

        // Check if this is a month-closing row (e.g. August 31)
        const isMonthEnd = checkIfMonthEnd(item, sorted[index + 1]);

        return {
            ...item,
            amount: amt,
            isInflow,
            runningBalance: running,
            isMonthEnd
        };
    });

    return {
        transactions,
        kpis: {
            openingBalance: safeRound(openingBalance),
            totalInflow: safeRound(totalInflow),
            totalOutflow: safeRound(totalOutflow),
            netChange: safeRound(totalInflow - totalOutflow),
            currentBalance: running,
            count: transactions.length
        }
    };
}

/**
 * Checks if current item is the last transaction of its calendar month
 */
function checkIfMonthEnd(current, next) {
    if (!current?.date) return false;
    if (!next?.date) {
        // Last item overall: check if date is month end
        const curDate = new Date(current.date);
        const tomorrow = new Date(curDate);
        tomorrow.setDate(tomorrow.getDate() + 1);
        return tomorrow.getMonth() !== curDate.getMonth();
    }
    const curMonth = current.date.substring(0, 7); // 'YYYY-MM'
    const nextMonth = next.date.substring(0, 7);
    return curMonth !== nextMonth;
}

/**
 * Checks if a daily collection or expense already exists on the given date
 * @param {Array} existingTxns 
 * @param {Object} query { date, category, title }
 * @returns {Object|null} Conflicting transaction if found
 */
export function findTreasuryDuplicate(existingTxns = [], { date, category, title }) {
    if (!date) return null;
    const targetDate = toDBDate(date);
    const cleanTitle = (title || '').trim().toLowerCase();

    return existingTxns.find(t => {
        if (t.date !== targetDate) return false;
        if (category && (category === 'daily_expense' || category === 'collection')) {
            return t.category === category;
        }
        return (t.title || '').trim().toLowerCase() === cleanTitle;
    }) || null;
}

/**
 * Filters calculated transactions by date range or preset
 * @param {Array} list 
 * @param {string} startDate YYYY-MM-DD
 * @param {string} endDate YYYY-MM-DD
 * @returns {Array}
 */
export function filterTreasuryByDateRange(list = [], startDate = '', endDate = '') {
    if (!startDate && !endDate) return list;
    return list.filter(t => {
        if (startDate && t.date < startDate) return false;
        if (endDate && t.date > endDate) return false;
        return true;
    });
}

const BN_MONTH_NAMES = [
    'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
    'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
];

/**
 * Formats 'YYYY-MM' into Bengali month-year label e.g. 'ডিসেম্বর ২০২৬'
 */
export function formatMonthYearBangla(monthKey) {
    if (!monthKey || monthKey.length < 7) return monthKey || '';
    const [yr, mo] = monthKey.split('-');
    const mIdx = Number(mo) - 1;
    const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    const bnYear = String(yr).replace(/\d/g, d => bnDigits[Number(d)]);
    const mName = BN_MONTH_NAMES[mIdx] || mo;
    return `${mName} ${bnYear}`;
}

/**
 * Matches a transaction against a category filter
 */
export function matchesTreasuryCategory(t, categoryFilter = 'all') {
    if (!categoryFilter || categoryFilter === 'all') return true;
    if (categoryFilter === 'daily_expense') {
        return t.category === 'daily_expense' || (!t.isInflow && (t.title || '').includes('দৈনিক খরচ'));
    }
    if (categoryFilter === 'collection') {
        return t.category === 'collection' || (t.isInflow && (t.title || '').includes('দৈনিক কালেকশন'));
    }
    return t.category === categoryFilter;
}

/**
 * Filters transactions by date range AND category
 */
export function filterTreasuryTransactions(list = [], { startDate = '', endDate = '', category = 'all' } = {}) {
    const dateFiltered = filterTreasuryByDateRange(list, startDate, endDate);
    if (!category || category === 'all') return dateFiltered;
    return dateFiltered.filter(t => matchesTreasuryCategory(t, category));
}

/**
 * Computes totals for the currently filtered transaction slice
 */
export function computePeriodSummary(allCalculatedTxns = [], filteredTxns = [], openingBalance = 0, startDate = '', categoryFilter = 'all') {
    let totalInflow = 0;
    let totalOutflow = 0;

    filteredTxns.forEach(t => {
        if (t.isInflow) {
            totalInflow = safeRound(totalInflow + (t.amount || 0));
        } else {
            totalOutflow = safeRound(totalOutflow + (t.amount || 0));
        }
    });

    let periodOpening = safeRound(openingBalance);
    if (startDate && categoryFilter === 'all') {
        const beforeTxns = allCalculatedTxns.filter(t => t.date && t.date < startDate);
        if (beforeTxns.length > 0) {
            periodOpening = safeRound(beforeTxns[beforeTxns.length - 1].runningBalance);
        }
    }

    const periodClosing = categoryFilter === 'all'
        ? (filteredTxns.length > 0 ? safeRound(filteredTxns[filteredTxns.length - 1].runningBalance) : periodOpening)
        : safeRound(totalInflow - totalOutflow);

    return {
        openingBalance: periodOpening,
        totalInflow,
        totalOutflow,
        netChange: safeRound(totalInflow - totalOutflow),
        currentBalance: periodClosing,
        count: filteredTxns.length
    };
}

/**
 * Builds monthly & yearly breakdown for all treasury transactions
 */
export function buildMonthlyYearlyBreakdown(calculatedTxns = []) {
    const monthMap = new Map();
    const yearMap = new Map();

    calculatedTxns.forEach(t => {
        if (!t.date || t.date.length < 7) return;
        const monthKey = t.date.substring(0, 7);
        const yearKey = t.date.substring(0, 4);

        if (!monthMap.has(monthKey)) {
            monthMap.set(monthKey, {
                monthKey,
                year: yearKey,
                label: formatMonthYearBangla(monthKey),
                dailyExpense: 0,
                otherOutflow: 0,
                totalOutflow: 0,
                dailyCollection: 0,
                otherInflow: 0,
                totalInflow: 0,
                netChange: 0,
                count: 0
            });
        }
        if (!yearMap.has(yearKey)) {
            yearMap.set(yearKey, {
                year: yearKey,
                dailyExpense: 0,
                otherOutflow: 0,
                totalOutflow: 0,
                dailyCollection: 0,
                otherInflow: 0,
                totalInflow: 0,
                netChange: 0,
                count: 0
            });
        }

        const mObj = monthMap.get(monthKey);
        const yObj = yearMap.get(yearKey);
        const amt = safeRound(t.amount || 0);
        const isDailyExp = matchesTreasuryCategory(t, 'daily_expense');
        const isDailyCol = matchesTreasuryCategory(t, 'collection');

        [mObj, yObj].forEach(bucket => {
            bucket.count += 1;
            if (t.isInflow) {
                bucket.totalInflow = safeRound(bucket.totalInflow + amt);
                if (isDailyCol) bucket.dailyCollection = safeRound(bucket.dailyCollection + amt);
                else bucket.otherInflow = safeRound(bucket.otherInflow + amt);
            } else {
                bucket.totalOutflow = safeRound(bucket.totalOutflow + amt);
                if (isDailyExp) bucket.dailyExpense = safeRound(bucket.dailyExpense + amt);
                else bucket.otherOutflow = safeRound(bucket.otherOutflow + amt);
            }
            bucket.netChange = safeRound(bucket.totalInflow - bucket.totalOutflow);
        });
    });

    const months = Array.from(monthMap.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    const years = Array.from(yearMap.values()).sort((a, b) => b.year.localeCompare(a.year));
    return { months, years };
}
