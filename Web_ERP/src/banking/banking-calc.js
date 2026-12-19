import { BankTransactionDAO, ExpenseDAO } from '../dao.js';
import { safeRound, toDBDate } from '../utils.js';
import { getAccountAnchor, fetchAccountCollections } from './banking-queries.js';

export { getAccountAnchor };

/**
 * Calculate dynamic balance for a specific bank or cash account
 * 
 * Balance = (Initial Opening Balance)
 *         + (Customer Payments into this account) 
 *         + (Manual Deposits into this account) 
 *         + (Transfers to this account from other banks)
 *         - (Manual Withdrawals from this account)
 *         - (Transfers from this account to other banks)
 *         - (Expenses disbursed from this account [Non-Showroom Cash])
 */
export async function calculateAccountBalance(accountName, isCash = false, upToDate = null) {
    if (!accountName) return 0;
    const targetDate = upToDate ? toDBDate(upToDate) : null;
    
    // Run queries concurrently
    const [collections, bankTxns, incomingTxns, expenseSnap, anchor] = await Promise.all([
        fetchAccountCollections(accountName),
        BankTransactionDAO.getByBank(accountName),
        BankTransactionDAO.getTransfersByTargetBank(accountName),
        (accountName === 'শোরুম ক্যাশ') ? [] : ExpenseDAO.collection.where('paymentAccount', '==', accountName).get(),
        getAccountAnchor(accountName, isCash)
    ]);

    const { effectiveStartDate, initialOpeningBalance } = anchor;
        
    // 1. Process Customer Collections
    let customerCollectionTotal = 0;
    collections.forEach(t => {
        const d = toDBDate(t.date || '');
        if (effectiveStartDate && d < effectiveStartDate) return;
        if (targetDate && d > targetDate) return;
        if (t.paid && !isNaN(t.paid)) {
            customerCollectionTotal = safeRound(customerCollectionTotal + Number(t.paid));
        }
    });

    // 2. Process Bank Transactions (Deposits, Withdrawals, Transfers outgoing)
    let manualDeposits = 0;
    let manualWithdrawals = 0;
    let outgoingTransfers = 0;
    
    bankTxns.forEach(tx => {
        const d = toDBDate(tx.date || '');
        if (effectiveStartDate && d < effectiveStartDate) return;
        if (targetDate && d > targetDate) return;
        const amt = Number(tx.amount || 0);
        const rawType = String(tx.type || '').toUpperCase();
        if (rawType === 'DEPOSIT') manualDeposits = safeRound(manualDeposits + amt);
        else if (rawType === 'WITHDRAWAL' || rawType === 'WITHDRAW') manualWithdrawals = safeRound(manualWithdrawals + amt);
        else if (rawType === 'TRANSFER') outgoingTransfers = safeRound(outgoingTransfers + amt);
    });
    
    // 3. Process Incoming Transfers
    let incomingTransfers = 0;
    incomingTxns.forEach(tx => {
        const d = toDBDate(tx.date || '');
        if (effectiveStartDate && d < effectiveStartDate) return;
        if (targetDate && d > targetDate) return;
        incomingTransfers = safeRound(incomingTransfers + Number(tx.amount || 0));
    });

    // 4. Process Expenses disbursed from this account (Excluded for শোরুম ক্যাশ)
    let expenseTotal = 0;
    if (accountName !== 'শোরুম ক্যাশ' && expenseSnap && typeof expenseSnap.forEach === 'function') {
        expenseSnap.forEach(doc => {
            const exp = doc.data();
            const d = toDBDate(exp.date || '');
            if (effectiveStartDate && d < effectiveStartDate) return;
            if (targetDate && d > targetDate) return;
            const amt = Number(exp.amount || 0);
            if (!isNaN(amt) && amt > 0) {
                expenseTotal = safeRound(expenseTotal + amt);
            }
        });
    }

    // Final Balance
    return safeRound(initialOpeningBalance + customerCollectionTotal + manualDeposits + incomingTransfers - manualWithdrawals - outgoingTransfers - expenseTotal);
}

export async function getAccountLedgerTransactions(accountName, isCash, fromDateStr, toDateStr) {
    if (!accountName) return { openingBalance: 0, transactions: [], closingBalance: 0 };

    const [collections, bankTxns, incomingTxns, expenseSnap, anchor] = await Promise.all([
        fetchAccountCollections(accountName),
        BankTransactionDAO.getByBank(accountName),
        BankTransactionDAO.getTransfersByTargetBank(accountName),
        (accountName === 'শোরুম ক্যাশ') ? [] : ExpenseDAO.collection.where('paymentAccount', '==', accountName).get(),
        getAccountAnchor(accountName, isCash)
    ]);

    const { effectiveStartDate, initialOpeningBalance } = anchor;
    const allTxns = [];

    // 1. Customer Collections — Consolidated Daily Total per Date (No individual customer rows)
    const dailyCollectionMap = new Map();
    collections.forEach(t => {
        const paidAmt = Number(t.paid);
        if (!isNaN(paidAmt) && paidAmt > 0) {
            const rawDate = t.date || (t.createdAt && typeof t.createdAt.toDate === 'function' ? t.createdAt.toDate() : t.createdAt);
            const dbDate = toDBDate(rawDate || '');
            if (!dbDate) return;

            if (!dailyCollectionMap.has(dbDate)) {
                dailyCollectionMap.set(dbDate, { amount: 0, count: 0 });
            }
            const bucket = dailyCollectionMap.get(dbDate);
            bucket.amount = safeRound(bucket.amount + paidAmt);
            bucket.count += 1;
        }
    });

    dailyCollectionMap.forEach((bucket, dbDate) => {
        if (bucket.amount > 0) {
            allTxns.push({
                id: `DAILY-COL-${dbDate}`,
                dateStr: dbDate,
                createdAt: 0,
                type: 'CUSTOMER_DAILY_TOTAL',
                txnCount: bucket.count,
                amount: safeRound(bucket.amount),
                isCredit: true,
                isDebit: false,
                note: `দৈনিক মোট কাস্টমার জমা (${bucket.count}টি জমা)`
            });
        }
    });

    // 2. Bank Transactions (Deposit, Withdrawal, Outgoing Transfer)
    bankTxns.forEach(t => {
        const amt = Number(t.amount || 0);
        const rawType = String(t.type || '').toUpperCase();
        const isDep = rawType === 'DEPOSIT';
        const isWith = rawType === 'WITHDRAWAL' || rawType === 'WITHDRAW';
        const isTrans = rawType === 'TRANSFER';
        if (amt > 0) {
            allTxns.push({
                id: t.id,
                dateStr: t.date || '',
                createdAt: t.createdAt ? (typeof t.createdAt.toMillis === 'function' ? t.createdAt.toMillis() : t.createdAt) : 0,
                type: isDep ? 'DEPOSIT' : (isWith ? 'WITHDRAWAL' : 'TRANSFER'),
                amount: amt,
                isCredit: isDep,
                isDebit: isWith || isTrans,
                note: isTrans ? `Transfer to ${t.targetBankName || ''}. ${t.note || ''}` : (t.note || '-'),
                targetBank: t.targetBankName || ''
            });
        }
    });

    // 3. Incoming Transfers
    incomingTxns.forEach(t => {
        const amt = Number(t.amount || 0);
        if (amt > 0) {
            allTxns.push({
                id: t.id,
                dateStr: t.date || '',
                createdAt: t.createdAt ? (typeof t.createdAt.toMillis === 'function' ? t.createdAt.toMillis() : t.createdAt) : 0,
                type: 'INCOMING_TRANSFER',
                amount: amt,
                isCredit: true,
                isDebit: false,
                note: `Transfer from ${t.bankName || ''}. ${t.note || ''}`,
                sourceBank: t.bankName || ''
            });
        }
    });

    // 4. Business Expenses (Excluded for শোরুম ক্যাশ)
    if (accountName !== 'শোরুম ক্যাশ' && expenseSnap && typeof expenseSnap.forEach === 'function') {
        expenseSnap.forEach(doc => {
            const exp = doc.data();
            const amt = Number(exp.amount || 0);
            if (amt > 0) {
                allTxns.push({
                    id: doc.id,
                    dateStr: exp.date || '',
                    createdAt: exp.createdAt ? (typeof exp.createdAt.toMillis === 'function' ? exp.createdAt.toMillis() : exp.createdAt) : 0,
                    type: 'BUSINESS_EXPENSE',
                    amount: amt,
                    isCredit: false,
                    isDebit: true,
                    note: `খরচ: ${exp.category || 'ব্যবসায়িক খরচ'}${exp.details ? ' (' + exp.details + ')' : ''}`,
                    category: exp.category || ''
                });
            }
        });
    }

    // Normalize dates for sorting (daily customer total sorts first on its date before withdrawals)
    allTxns.forEach(t => {
        t.dateStr = toDBDate(t.dateStr || t.createdAt);
        t.sortTime = t.type === 'CUSTOMER_DAILY_TOTAL' ? 0 : (t.createdAt || (new Date(t.dateStr).getTime() || 1));
    });

    // Sort ascending by date & time
    allTxns.sort((a, b) => {
        if (a.dateStr === b.dateStr) return a.sortTime - b.sortTime;
        return a.dateStr.localeCompare(b.dateStr);
    });

    // Filter by Date and calculate opening balance
    let openingBalance = initialOpeningBalance;
    const filteredTxns = [];

    const fromDate = fromDateStr ? toDBDate(fromDateStr) : '';
    const toDate = toDateStr ? toDBDate(toDateStr) : '';
    const filterStartDate = fromDate || effectiveStartDate || '';

    allTxns.forEach(t => {
        const dbDate = toDBDate(t.dateStr);

        // Pre-anchor historical records (if anchor configured and user didn't ask for earlier fromDate)
        if (effectiveStartDate && dbDate < effectiveStartDate && (!fromDate || fromDate >= effectiveStartDate)) {
            return;
        }

        if (filterStartDate && dbDate < filterStartDate) {
            if (t.isCredit) openingBalance = safeRound(openingBalance + t.amount);
            if (t.isDebit) openingBalance = safeRound(openingBalance - t.amount);
        } else if (toDate && dbDate > toDate) {
            // After To Date -> ignore
        } else {
            // Inside Date Range -> add to filtered list
            filteredTxns.push(t);
        }
    });

    let currentBal = openingBalance;
    filteredTxns.forEach(t => {
        if (t.isCredit) currentBal = safeRound(currentBal + t.amount);
        if (t.isDebit) currentBal = safeRound(currentBal - t.amount);
        t.runningBalance = currentBal;
    });

    return {
        openingBalance: safeRound(openingBalance),
        transactions: filteredTxns, 
        closingBalance: safeRound(currentBal)
    };
}
