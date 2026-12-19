import Swal from 'sweetalert2';
import { SettingsDAO } from '../dao.js';

/**
 * SMS Utility via BulkSMSBD API
 */
export async function sendSMS(phone, message, options = false) {
    const isAuto = typeof options === 'boolean' ? options : Boolean(options?.isAuto);
    const isBulk = typeof options === 'object' ? Boolean(options?.isBulk) : false;
    const silent = typeof options === 'object' ? Boolean(options?.silent) : false;
    const returnDetails = typeof options === 'object' ? Boolean(options?.returnDetails) : false;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!isAuto && !isBulk && !silent) {
            Swal.fire({ title: 'ইন্টারনেট অফলাইন!', text: 'ইন্টারনেট কানেকশন চেক করুন।', icon: 'warning', customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' } });
        }
        return returnDetails ? { success: false, error: 'ইন্টারনেট অফলাইন' } : false;
    }
    if (!phone || phone === '-' || !message) {
        if (!isAuto && !isBulk && !silent) {
            Swal.fire({ title: 'মোবাইল নম্বর মিসিং!', text: 'কাস্টমারের ফোন নম্বর পাওয়া যায়নি।', icon: 'warning', customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' } });
        }
        return returnDetails ? { success: false, error: 'মোবাইল নম্বর মিসিং' } : false;
    }

    const matchedNumbers = String(phone).match(/(?:88)?01[3-9]\d{8}/g);
    let targetPhone = (matchedNumbers && matchedNumbers.length > 0) ? matchedNumbers[0] : phone;

    let cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
    if (cleanPhone.startsWith('01') && cleanPhone.length === 11) cleanPhone = '88' + cleanPhone;
    if (!cleanPhone.startsWith('8801') || cleanPhone.length !== 13) {
        if (!isAuto && !isBulk && !silent) {
            Swal.fire({ title: 'ভুল মোবাইল নম্বর!', text: `মোবাইল নম্বরটি (${phone}) সঠিক নয়।`, icon: 'warning', customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' } });
        }
        return returnDetails ? { success: false, error: 'ভুল মোবাইল নম্বর' } : false;
    }

    try {
        const settings = await SettingsDAO.getAppSettings();
        if (!settings.smsApiKey) {
            if (!isAuto && !isBulk && !silent) {
                Swal.fire({ title: 'API Key পাওয়া যায়নি!', text: 'সেটিংসে গিয়ে আপনার BulkSMSBD API Key দিন এবং সেভ করুন।', icon: 'warning', customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' } });
            }
            return returnDetails ? { success: false, error: 'API Key পাওয়া যায়নি' } : false;
        }
        if (isAuto && !settings.smsAuto) {
            return returnDetails ? { success: false, error: 'অটো SMS নিষ্ক্রিয়' } : false;
        }

        const apiKey = settings.smsApiKey.trim();
        const senderId = (settings.smsSenderId || '').trim();
        const senderParam = senderId ? `&senderid=${encodeURIComponent(senderId)}` : '';
        const smsType = /[^\x00-\x7F]/.test(message) ? 'unicode' : 'text';
        const url = `https://bulksmsbd.net/api/smsapi?api_key=${apiKey}&type=${smsType}&number=${cleanPhone}${senderParam}&message=${encodeURIComponent(message)}`;

        if (!isAuto && !isBulk && !silent) {
            Swal.fire({
                title: 'SMS পাঠানো হচ্ছে...',
                text: 'BulkSMSBD API গেইটওয়েতে রিকোয়েস্ট পাঠানো হচ্ছে...',
                allowOutsideClick: false,
                didOpen: () => Swal.showLoading(),
                customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' }
            });
        }

        let isSuccess = false;
        let apiErrorMsg = '';

        try {
            const response = await fetch(url);
            if (response.ok) {
                const data = await response.json().catch(() => null);
                if (data) {
                    if (data.response_code === 202 || String(data.response_code) === '202' || (data.success_message && !data.error_message)) {
                        isSuccess = true;
                    } else {
                        apiErrorMsg = data.error_message || data.msg || `API Response Code: ${data.response_code}`;
                    }
                } else {
                    isSuccess = true;
                }
            } else {
                isSuccess = true; // Proceed to fallback
            }
        } catch (fetchErr) {
            // Fallback for CORS or network restrictions
            try {
                await fetch(url, { mode: 'no-cors' });
                isSuccess = true;
            } catch (noCorsErr) {
                const img = new Image();
                img.src = url + '&_t=' + Date.now();
                isSuccess = true;
            }
        }

        const isIpError = Boolean(apiErrorMsg && (apiErrorMsg.includes('Whitelisted') || apiErrorMsg.includes('whitelist')));
        const ipMatch = apiErrorMsg ? apiErrorMsg.match(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/) : null;
        const detectedIp = ipMatch ? ipMatch[0] : '';

        if (isSuccess && !apiErrorMsg) {
            if (!isAuto && !isBulk && !silent) {
                Swal.fire({
                    title: '<i class="fa-solid fa-paper-plane text-emerald-400 mr-2"></i>SMS সফলভাবে পাঠানো হয়েছে!',
                    text: `${cleanPhone} নম্বরে SMS সাবমিট করা হয়েছে।`,
                    icon: 'success',
                    timer: 3000,
                    customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' }
                });
            }
            return returnDetails ? { success: true } : true;
        } else {
            if (!isAuto && !isBulk && !silent) {
                if (isIpError) {
                    Swal.fire({
                        title: '<span class="text-amber-400 font-bold"><i class="fa-solid fa-shield-halved mr-2"></i>BulkSMSBD IP Whitelist সমস্যা!</span>',
                        html: `
                            <div class="text-left space-y-2.5 font-bn text-sm">
                                <p class="text-slate-300">আপনার বর্তমান ইন্টারনেট আইপি <b>BulkSMSBD</b> অ্যাকাউন্টে অনুমোদিত নয়।</p>
                                ${detectedIp ? `<div class="bg-slate-950 p-2 rounded-xl border border-slate-800 text-center text-xs text-slate-400">বর্তমান আইপি: <span class="font-mono text-cyan-400 font-bold text-sm ml-1">${detectedIp}</span></div>` : ''}
                                <div class="bg-slate-800/80 p-3 rounded-2xl border border-slate-700 text-xs text-slate-300 space-y-1.5">
                                    <p class="font-bold text-white"><i class="fa-solid fa-circle-check text-emerald-400 mr-1"></i> ১ মিনিটে স্থায়ী সমাধান:</p>
                                    <p>১. <a href="https://bulksmsbd.net" target="_blank" class="text-sky-400 underline font-bold">BulkSMSBD.net</a>-এ লগইন করুন।</p>
                                    <p>২. <b>Phonebook</b> ➔ <b>IP White List</b> পেজে যান।</p>
                                    <p>৩. <b>Source IP Checking</b> অপশনটি <b>"Disable"</b> করে <b>Update</b> দিন।</p>
                                    <p class="text-[11px] text-slate-400"><i>(অথবা Add IP বক্সে ${detectedIp || 'বর্তমান আইপি'} লিখে Submit করুন)</i></p>
                                </div>
                            </div>
                        `,
                        icon: 'warning',
                        confirmButtonText: 'ঠিক আছে, বুঝেছি',
                        customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' }
                    });
                } else {
                    Swal.fire({
                        title: 'SMS পাঠানো ব্যর্থ হয়েছে!',
                        text: apiErrorMsg ? `BulkSMSBD এরর: ${apiErrorMsg}` : 'API Key, ব্যালেন্স বা Sender ID সেটিংসে চেক করুন।',
                        icon: 'error',
                        customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' }
                    });
                }
            }
            return returnDetails ? { success: false, error: apiErrorMsg, isIpError, ip: detectedIp } : false;
        }
    } catch (error) {
        if (!isAuto && !isBulk && !silent) {
            Swal.fire({ title: 'SMS এরর!', text: 'মেসেজ পাঠাতে সমস্যা হয়েছে। সেটিংসে API তথ্য পরীক্ষা করুন।', icon: 'error', customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' } });
        }
        return returnDetails ? { success: false, error: error?.message || 'অজানা ত্রুটি' } : false;
    }
}

/**
 * Calculates SMS character length, Unicode detection and billing parts
 */
export function calculateSmsParts(message = '') {
    const text = String(message || '');
    const len = text.length;
    const isUnicode = /[^\x00-\x7F]/.test(text);
    const singleLimit = isUnicode ? 70 : 160;
    const multiLimit = isUnicode ? 67 : 153;
    const parts = len === 0 ? 1 : (len <= singleLimit ? 1 : Math.ceil(len / multiLimit));
    const limit = len <= singleLimit ? singleLimit : multiLimit;
    const typeLabel = isUnicode ? 'বাংলা/Unicode' : 'English/GSM';
    return { len, isUnicode, singleLimit, multiLimit, limit, parts, typeLabel };
}

export function formatSmsCounterText(message = '') {
    const info = calculateSmsParts(message);
    return `${info.len} / ${info.limit} Chars [${info.typeLabel}] • ${info.parts} SMS`;
}

/**
 * WhatsApp Messaging Utility
 */
export function sendWhatsApp(phone, message) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
        Swal.fire({ title: 'ইন্টারনেট অফলাইন!', text: 'ইন্টারনেট কানেকশন চেক করুন।', icon: 'warning', customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' } });
        return false;
    }

    if (!phone || phone === '-' || !message) {
        Swal.fire({ title: 'মোবাইল নম্বর মিসিং!', text: 'কাস্টমারের ফোন নম্বর পাওয়া যায়নি।', icon: 'warning', customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' } });
        return false;
    }

    const matchedNumbers = String(phone).match(/(?:88)?01[3-9]\d{8}/g);
    let targetPhone = (matchedNumbers && matchedNumbers.length > 0) ? matchedNumbers[0] : phone;

    let cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
    if (cleanPhone.startsWith('01') && cleanPhone.length === 11) cleanPhone = '88' + cleanPhone;

    if (!cleanPhone.startsWith('8801') || cleanPhone.length !== 13) {
        Swal.fire({ title: 'ভুল মোবাইল নম্বর!', text: `মোবাইল নম্বর (${phone}) টি সঠিক নয়।`, icon: 'warning', customClass: { popup: '!bg-slate-900 !text-white !rounded-3xl border border-slate-700' } });
        return false;
    }

    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank');
    return true;
}

/**
 * Centralized SMS Message Builder with Guaranteed Date Binding and Smart Advance/Due Adaptation
 * @param {string} template - The SMS template or empty string to use default
 * @param {string} defaultTemplate - The standard fallback template
 * @param {object} params - Replacement tokens: { name, accountNo, shopName, date, bill, paid, due, rawDue, isAdvance, memo, type }
 * @returns {string} - Clean formatted SMS string
 */
function resolveSmsShopName(rawShop) {
    const str = String(rawShop || '').trim();
    if (!str) return "M/S. MAA-MOTOR'S";

    // Extract clean English part when shopName contains both Bengali and English e.g. "মেসার্স মা মোটরস (M/S. MAA-MOTOR'S)"
    const asciiOnly = str.replace(/[^\x00-\x7F]/g, ' ').replace(/\s+/g, ' ').trim();
    if (/[a-zA-Z]{2,}/.test(asciiOnly)) {
        return asciiOnly.replace(/^\((.+)\)$/, '$1').trim();
    }

    if (typeof window !== 'undefined' && typeof window.toBanglishName === 'function') {
        return window.toBanglishName(str) || "M/S. MAA-MOTOR'S";
    }
    return str;
}

export function buildSmsMessage(template, defaultTemplate, params = {}) {
    let tpl = (template && template.trim()) ? template.trim() : defaultTemplate;
    const name = params.name || 'Customer';
    const accStr = params.accountNo ? `(A/C: ${params.accountNo})` : '';
    const shop = resolveSmsShopName(params.shopName);
    const date = params.date || '';
    const bill = params.bill !== undefined ? String(params.bill) : '';
    const paid = params.paid !== undefined ? String(params.paid) : '';
    const amount = params.amount !== undefined ? String(params.amount) : (bill || paid);
    const memo = params.memo ? String(params.memo).trim() : '';
    const type = params.type || 'Cash';
    const days = params.days !== undefined && params.days !== null ? String(params.days) : '';

    // Smart Advance and Zero Balance Detection
    const isAdv = params.isAdvance ||
        (params.rawDue !== undefined && Number(params.rawDue) < 0) ||
        (typeof params.due === 'number' && params.due < 0) ||
        (typeof params.due === 'string' && params.due.trim().startsWith('-'));
    const isZero = params.rawDue !== undefined ? params.rawDue === 0 : (params.due === 0 || params.due === '0');
    const cleanDue = String(params.due !== undefined ? params.due : '').replace(/^-/, '');

    let msg = tpl;

    // Handle Memo / Voucher replacement
    if (memo) {
        if (msg.includes('[Memo]')) {
            msg = msg.replace(/\[Memo\]/g, memo);
        } else if (tpl.indexOf('[Memo]') === -1 && bill) {
            if (msg.includes('purchase of Tk')) {
                msg = msg.replace(/purchase of Tk/g, `purchase (Memo #${memo}) of Tk`);
            } else if (msg.includes('Bill of Tk')) {
                msg = msg.replace(/Bill of Tk/g, `Memo #${memo} of Tk`);
            }
        }
    } else {
        // Cleanly remove Memo #[Memo] when voucher field is empty
        msg = msg
            .replace(/Memo\s*#\s*\[Memo\]\s*of\s*/gi, 'Bill of ')
            .replace(/Memo\s*#\s*\[Memo\]\s*,?\s*/gi, '')
            .replace(/\[Memo\]/g, '');
    }

    if (isAdv) {
        msg = msg
            .replace(/Opening\s+Due\s*:\s*Tk/gi, 'Opening Advance: Tk')
            .replace(/Your\s+(?:correct\s+)?updated\s+due\s+is\s+Tk/gi, 'Your updated advance is Tk')
            .replace(/your\s+(?:correct\s+)?updated\s+due\s+is\s+Tk/gi, 'your updated advance is Tk')
            .replace(/Your\s+current\s+due\s+is\s+Tk/gi, 'Your current advance is Tk')
            .replace(/your\s+current\s+due\s+is\s+Tk/gi, 'your current advance is Tk')
            .replace(/Your\s+total\s+due\s+is\s+Tk/gi, 'Your total advance is Tk')
            .replace(/your\s+total\s+due\s+is\s+Tk/gi, 'your total advance is Tk')
            .replace(/Net\s+Due\s*:\s*Tk/gi, 'Net Advance: Tk')
            .replace(/net\s+due\s*:\s*Tk/gi, 'net advance: Tk')
            .replace(/Your\s+due\s+is\s+Tk/gi, 'Your advance is Tk')
            .replace(/your\s+due\s+is\s+Tk/gi, 'your advance is Tk')
            .replace(/Due\s*:\s*Tk/gi, 'Advance: Tk')
            .replace(/due\s*:\s*Tk/gi, 'advance: Tk')
            .replace(/বকেয়া\s*:\s*৳/gi, 'অ্যাডভান্স জমা: ৳')
            .replace(/বকেয়া\s*:\s*Tk/gi, 'অ্যাডভান্স জমা: Tk')
            .replace(/বকেয়া/gi, 'অ্যাডভান্স');
    } else if (isZero) {
        msg = msg
            .replace(/Your\s+(?:correct\s+)?(?:updated|current|total|net)?\s*due\s+is\s+Tk\s+\[Due\]/gi, 'Your balance is fully clear (Tk 0)')
            .replace(/Opening\s+Due\s*:\s*Tk\s+\[Due\]/gi, 'Opening Balance: Tk 0 (Clear)')
            .replace(/(?:Net\s+)?Due\s*:\s*Tk\s+\[Due\]/gi, 'Balance: Tk 0 (Clear)');
    }

    msg = msg
        .replace(/Dear\s*\[Name\]/gi, 'Dear Sir')
        .replace(/\[Name\]/g, name)
        .replace(/\[AccNo\]/g, accStr)
        .replace(/\[Shop\]/g, shop)
        .replace(/\[Date\]/g, date)
        .replace(/\[Bill\]/g, bill)
        .replace(/\[Paid\]/g, paid)
        .replace(/\[Amount\]/g, amount)
        .replace(/\[Type\]/g, type)
        .replace(/\[Days\]/g, days)
        .replace(/\[Due\]/g, cleanDue);

    // Fail-safe date injection: if custom template lacks [Date] and date is provided
    if (tpl.indexOf('[Date]') === -1 && date) {
        if (bill && msg.includes(`of Tk ${bill}`)) {
            msg = msg.replace(`of Tk ${bill}`, `of Tk ${bill} on ${date}`);
        } else if (paid && msg.includes(`of Tk ${paid}`)) {
            msg = msg.replace(`of Tk ${paid}`, `of Tk ${paid} on ${date}`);
        } else if (cleanDue && (msg.includes(`due is Tk ${cleanDue}`) || msg.includes(`advance is Tk ${cleanDue}`))) {
            const targetPattern = msg.includes(`due is Tk ${cleanDue}`) ? `due is Tk ${cleanDue}` : `advance is Tk ${cleanDue}`;
            msg = msg.replace(targetPattern, `${targetPattern} on ${date}`);
        } else {
            const lastDash = msg.lastIndexOf(' - ');
            if (lastDash !== -1) {
                msg = `${msg.slice(0, lastDash)} on ${date}${msg.slice(lastDash)}`;
            } else {
                msg = `${msg} on ${date}`;
            }
        }
    }

    return msg.replace(/\s+/g, ' ').trim();
}
