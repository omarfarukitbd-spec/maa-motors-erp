import { GodownAppControlDAO } from './godown-app-control-dao.js';
import { escapeHTML, showToast, promptSecurityPin, formatAppDate } from '../utils.js';

let _cfgCache = null;
let _devicesCache = [];

function getRoleBadge(role) {
    if (role === 'outward') return '<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">শুধু ডেলিভারি</span>';
    if (role === 'inward') return '<span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 text-[10px] font-bold">শুধু আনলোডিং</span>';
    return '<span class="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 text-[10px] font-bold">সব অনুমোদন</span>';
}

export async function renderGodownAppControlPanel(container) {
    if (!container) return;
    container.innerHTML = `<div class="p-8 text-center text-slate-400 font-bn"><i class="fa-solid fa-spinner fa-spin text-2xl text-cyan-400 mb-2"></i><div class="text-xs font-bold">অ্যাপ কন্ট্রোল ডাটা লোড হচ্ছে...</div></div>`;

    try {
        const [cfg, devices] = await Promise.all([
            GodownAppControlDAO.getConfig(),
            GodownAppControlDAO.getDevices()
        ]);
        _cfgCache = cfg;
        _devicesCache = devices;
        drawPanel(container);
    } catch (e) {
        console.error('renderGodownAppControlPanel error:', e);
        container.innerHTML = `<div class="p-6 text-center text-red-400 font-bn font-bold bg-slate-900/60 rounded-2xl border border-red-500/20">অ্যাপ কন্ট্রোল প্যানেল লোড করা যায়নি</div>`;
    }
}

function drawPanel(container) {
    const cfg = _cfgCache;
    const devices = _devicesCache;

    const staffRowsHtml = (cfg.staffList || []).map((st, idx) => `
        <tr class="border-b border-slate-800/80 text-xs">
            <td class="py-2.5 px-3 font-bold text-white">${escapeHTML(st.name)}</td>
            <td class="py-2.5 px-3 font-mono font-black text-cyan-400">${escapeHTML(st.pin)}</td>
            <td class="py-2.5 px-3">${getRoleBadge(st.role)}</td>
            <td class="py-2.5 px-3 text-right">
                <button data-del-staff="${idx}" class="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-400 border border-red-500/30 text-[11px] font-bold cursor-pointer">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </td>
        </tr>
    `).join('') || `<tr><td colspan="4" class="py-4 text-center text-slate-500 text-xs">কোনো স্টাফ যুক্ত নেই</td></tr>`;

    const deviceRowsHtml = devices.map(dev => {
        const isBlocked = Boolean(dev.blocked);
        const lastSeenStr = dev.lastSeen ? formatAppDate(dev.lastSeen) : '—';
        return `
            <tr class="border-b border-slate-800/80 text-xs">
                <td class="py-2.5 px-3">
                    <div class="font-bold text-white">${escapeHTML(dev.deviceName || dev.id)}</div>
                    <div class="text-[10px] font-mono text-slate-400">ID: ${escapeHTML(dev.id)} • v${escapeHTML(dev.appVersion || '2.0')}</div>
                </td>
                <td class="py-2.5 px-3 text-slate-300 font-bold">${escapeHTML(dev.staffName || '—')}</td>
                <td class="py-2.5 px-3 font-mono text-slate-400">${escapeHTML(lastSeenStr)}</td>
                <td class="py-2.5 px-3">
                    ${isBlocked
                        ? '<span class="px-2 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/30 text-[10px] font-bold"><i class="fa-solid fa-ban mr-1"></i>ব্লকড</span>'
                        : '<span class="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold"><i class="fa-solid fa-circle-check mr-1"></i>সক্রিয়</span>'}
                </td>
                <td class="py-2.5 px-3 text-right space-x-1">
                    <button data-toggle-dev="${escapeHTML(dev.id)}" data-blocked="${isBlocked ? '1' : '0'}" class="px-2.5 py-1 rounded-lg ${isBlocked ? 'bg-emerald-600/20 text-emerald-400 border-emerald-500/30' : 'bg-red-600/20 text-red-400 border-red-500/30'} border text-[11px] font-bold cursor-pointer">
                        ${isBlocked ? '<i class="fa-solid fa-unlock mr-1"></i>আনব্লক' : '<i class="fa-solid fa-lock mr-1"></i>ব্লক'}
                    </button>
                </td>
            </tr>
        `;
    }).join('') || `<tr><td colspan="5" class="py-5 text-center text-slate-500 text-xs">এখনো কোনো গোডাউন মোবাইল ডিভাইস যুক্ত হয়নি (v2.1 অ্যাপ ওপেন করলে অটোমেটিক দেখা যাবে)</td></tr>`;

    const extraPartsChips = (cfg.extraParts || []).map((p, idx) => `
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 font-bold">
            <span>${escapeHTML(p.nameBn || p)}</span>
            <span class="text-[10px] text-cyan-400">(${escapeHTML(p.unit || 'পিস')})</span>
            <button data-del-part="${idx}" class="text-red-400 hover:text-red-300 cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
        </span>
    `).join('') || `<span class="text-xs text-slate-500">কোনো অতিরিক্ত OTA পার্টস যুক্ত নেই</span>`;

    container.innerHTML = `
        <div class="space-y-5 font-bn">
            <!-- Section 1: Feature Flags, AI Vision Key & App Update -->
            <div class="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div class="flex items-center justify-between flex-wrap gap-2">
                    <div class="flex items-center gap-2 text-cyan-400 font-black text-base">
                        <i class="fa-solid fa-sliders"></i>
                        <span>মোবাইল অ্যাপ রিমোট ফিচার ও আপডেট কন্ট্রোল</span>
                    </div>
                    <button id="btn-save-app-ctrl" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer shadow-lg">
                        <i class="fa-solid fa-floppy-disk mr-1"></i> সেটিংস সেভ ও পুশ করুন
                    </button>
                </div>

                <div class="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                    ${renderToggleBox('ctrl-pin-req', 'স্টাফ PIN লগইন বাধ্যতামূলক', cfg.requirePinLogin)}
                    ${renderToggleBox('ctrl-ai-cam', 'AI ক্যামেরা নাম্বারিং কাউন্টার', cfg.enableAiCamera)}
                    ${renderToggleBox('ctrl-voice', 'বাংলা ভয়েস পার্টস সার্চ', cfg.enableVoiceSearch)}
                    ${renderToggleBox('ctrl-custom', 'কাস্টম আইটেম নাম এন্ট্রি', cfg.enableCustomItems)}
                    ${renderToggleBox('ctrl-vol', 'ভলিউম বাটন কাউন্টার', cfg.enableVolumeCounter)}
                    ${renderToggleBox('ctrl-maint', 'মেইনটেন্যান্স লক মোড', cfg.maintenanceMode, true)}
                </div>

                <div class="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-800">
                    <div>
                        <label class="block text-[11px] font-bold text-slate-400 mb-1">Gemini AI Vision API Key (ক্যামেরা কাউন্টারের জন্য)</label>
                        <input type="password" id="ctrl-gemini-key" value="${escapeHTML(cfg.geminiApiKey || '')}" placeholder="AIzaSy..." class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-cyan-500">
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-400 mb-1">সর্বশেষ APK ভার্সন</label>
                        <input type="text" id="ctrl-latest-ver" value="${escapeHTML(cfg.latestVersion || '2.1.0')}" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-cyan-500">
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-400 mb-1">APK ডাউনলোড URL</label>
                        <input type="text" id="ctrl-apk-url" value="${escapeHTML(cfg.apkDownloadUrl || '')}" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-cyan-500">
                    </div>
                </div>
            </div>

            <!-- Section 2: Staff PIN & Role Manager + OTA Extra Parts -->
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div class="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 space-y-3">
                    <div class="flex items-center justify-between">
                        <div class="text-sm font-black text-white"><i class="fa-solid fa-user-shield text-cyan-400 mr-1.5"></i>গোডাউন স্টাফ PIN ও রোল</div>
                        <button id="btn-add-staff" class="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer">
                            <i class="fa-solid fa-plus mr-1"></i> নতুন স্টাফ
                        </button>
                    </div>
                    <div class="overflow-x-auto rounded-xl border border-slate-800">
                        <table class="w-full text-left border-collapse">
                            <thead class="bg-slate-950 text-[11px] text-slate-400">
                                <tr><th class="py-2 px-3">স্টাফ নাম</th><th class="py-2 px-3">PIN</th><th class="py-2 px-3">রোল</th><th class="py-2 px-3 text-right">অ্যাকশন</th></tr>
                            </thead>
                            <tbody>${staffRowsHtml}</tbody>
                        </table>
                    </div>
                </div>

                <div class="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 space-y-3">
                    <div class="text-sm font-black text-white"><i class="fa-solid fa-boxes-stacked text-emerald-400 mr-1.5"></i>OTA কাস্টম পার্টস পুশ (সব ফোনে সিঙ্ক)</div>
                    <div class="flex gap-2">
                        <input type="text" id="ctrl-new-part-name" placeholder="নতুন পার্টসের নাম লিখুন..." class="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500">
                        <select id="ctrl-new-part-unit" class="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white outline-none">
                            <option value="পিস">পিস</option>
                            <option value="সেট">সেট</option>
                            <option value="জোড়া">জোড়া</option>
                            <option value="কার্টন">কার্টন</option>
                        </select>
                        <button id="btn-add-ota-part" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer">
                            <i class="fa-solid fa-plus"></i>
                        </button>
                    </div>
                    <div class="flex flex-wrap gap-1.5 pt-1">${extraPartsChips}</div>
                </div>
            </div>

            <!-- Section 3: Connected Devices & Remote Kill Switch -->
            <div class="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 space-y-3">
                <div class="flex items-center justify-between">
                    <div class="text-sm font-black text-white"><i class="fa-solid fa-mobile-screen-button text-purple-400 mr-1.5"></i>সংযুক্ত গোডাউন ডিভাইস ও রিমোট লক (${devices.length} টি)</div>
                    <button id="btn-refresh-devices" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer">
                        <i class="fa-solid fa-rotate mr-1"></i> রিফ্রেশ
                    </button>
                </div>
                <div class="overflow-x-auto rounded-xl border border-slate-800">
                    <table class="w-full text-left border-collapse">
                        <thead class="bg-slate-950 text-[11px] text-slate-400">
                            <tr><th class="py-2 px-3">ডিভাইস</th><th class="py-2 px-3">সর্বশেষ স্টাফ</th><th class="py-2 px-3">সর্বশেষ সক্রিয়</th><th class="py-2 px-3">স্ট্যাটাস</th><th class="py-2 px-3 text-right">নিয়ন্ত্রণ</th></tr>
                        </thead>
                        <tbody>${deviceRowsHtml}</tbody>
                    </table>
                </div>
            </div>
        </div>
    `;

    bindControlEvents(container);
}

function renderToggleBox(id, label, checked, isDanger = false) {
    return `
        <label class="flex items-center justify-between gap-2 bg-slate-950/80 border ${isDanger ? 'border-red-500/30' : 'border-slate-800'} rounded-xl px-3 py-2.5 cursor-pointer">
            <span class="font-bold ${isDanger ? 'text-red-400' : 'text-slate-200'}">${label}</span>
            <input type="checkbox" id="${id}" ${checked ? 'checked' : ''} class="w-4 h-4 accent-cyan-500 cursor-pointer">
        </label>
    `;
}

function bindControlEvents(container) {
    container.querySelector('#btn-save-app-ctrl')?.addEventListener('click', async () => {
        const pinOk = await promptSecurityPin();
        if (!pinOk) return;
        _cfgCache.requirePinLogin = Boolean(container.querySelector('#ctrl-pin-req')?.checked);
        _cfgCache.enableAiCamera = Boolean(container.querySelector('#ctrl-ai-cam')?.checked);
        _cfgCache.enableVoiceSearch = Boolean(container.querySelector('#ctrl-voice')?.checked);
        _cfgCache.enableCustomItems = Boolean(container.querySelector('#ctrl-custom')?.checked);
        _cfgCache.enableVolumeCounter = Boolean(container.querySelector('#ctrl-vol')?.checked);
        _cfgCache.maintenanceMode = Boolean(container.querySelector('#ctrl-maint')?.checked);
        _cfgCache.geminiApiKey = (container.querySelector('#ctrl-gemini-key')?.value || '').trim();
        _cfgCache.latestVersion = (container.querySelector('#ctrl-latest-ver')?.value || '2.1.0').trim();
        _cfgCache.apkDownloadUrl = (container.querySelector('#ctrl-apk-url')?.value || '').trim();
        try {
            await GodownAppControlDAO.saveConfig(_cfgCache);
            showToast('অ্যাপ কন্ট্রোল সেটিংস সফলভাবে সেভ ও পুশ হয়েছে', 'success');
        } catch (e) {
            console.error(e);
            showToast('সেটিংস সেভ করতে সমস্যা হয়েছে', 'error');
        }
    });

    container.querySelector('#btn-add-staff')?.addEventListener('click', async () => {
        const { value: formValues } = await Swal.fire({
            title: 'নতুন গোডাউন স্টাফ যোগ করুন',
            background: '#0F172A',
            color: '#F8FAFC',
            html: `
                <div class="space-y-3 text-left font-bn">
                    <input id="sw-staff-name" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white" placeholder="স্টাফের নাম (যেমন: মোঃ রানা)">
                    <input id="sw-staff-pin" maxlength="6" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white font-mono" placeholder="৪-ডিজিট PIN (যেমন: 4521)">
                    <select id="sw-staff-role" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white">
                        <option value="all">সব অনুমোদন (ডেলিভারি + আনলোডিং)</option>
                        <option value="outward">শুধু ডেলিভারি চালান</option>
                        <option value="inward">শুধু আনলোডিং চালান</option>
                    </select>
                </div>
            `,
            showCancelButton: true,
            confirmButtonText: 'যুক্ত করুন',
            cancelButtonText: 'বাতিল',
            preConfirm: () => {
                const name = (document.getElementById('sw-staff-name')?.value || '').trim();
                const pin = (document.getElementById('sw-staff-pin')?.value || '').trim();
                const role = document.getElementById('sw-staff-role')?.value || 'all';
                if (!name || pin.length < 4) {
                    Swal.showValidationMessage('সঠিক নাম এবং কমপক্ষে ৪-ডিজিট PIN দিন');
                    return false;
                }
                return { id: `staff-${Date.now()}`, name, pin, role, active: true };
            }
        });
        if (!formValues) return;
        _cfgCache.staffList = [...(_cfgCache.staffList || []), formValues];
        await GodownAppControlDAO.saveConfig(_cfgCache);
        showToast('নতুন স্টাফ যুক্ত হয়েছে', 'success');
        drawPanel(container);
    });

    container.querySelectorAll('[data-del-staff]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const idx = Number(btn.getAttribute('data-del-staff'));
            _cfgCache.staffList = (_cfgCache.staffList || []).filter((_, i) => i !== idx);
            await GodownAppControlDAO.saveConfig(_cfgCache);
            showToast('স্টাফ অপসারণ করা হয়েছে', 'success');
            drawPanel(container);
        });
    });

    container.querySelector('#btn-add-ota-part')?.addEventListener('click', async () => {
        const nameBn = (container.querySelector('#ctrl-new-part-name')?.value || '').trim();
        const unit = container.querySelector('#ctrl-new-part-unit')?.value || 'পিস';
        if (!nameBn) return showToast('পার্টসের নাম লিখুন', 'error');
        _cfgCache.extraParts = [...(_cfgCache.extraParts || []), { nameBn, unit }];
        await GodownAppControlDAO.saveConfig(_cfgCache);
        showToast('নতুন OTA পার্টস পুশ করা হয়েছে', 'success');
        drawPanel(container);
    });

    container.querySelectorAll('[data-del-part]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const idx = Number(btn.getAttribute('data-del-part'));
            _cfgCache.extraParts = (_cfgCache.extraParts || []).filter((_, i) => i !== idx);
            await GodownAppControlDAO.saveConfig(_cfgCache);
            drawPanel(container);
        });
    });

    container.querySelectorAll('[data-toggle-dev]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const pinOk = await promptSecurityPin();
            if (!pinOk) return;
            const devId = btn.getAttribute('data-toggle-dev');
            const currentlyBlocked = btn.getAttribute('data-blocked') === '1';
            await GodownAppControlDAO.setDeviceBlocked(devId, !currentlyBlocked);
            showToast(currentlyBlocked ? 'ডিভাইস আনব্লক করা হয়েছে' : 'ডিভাইস রিমোটভাবে ব্লক করা হয়েছে', 'success');
            renderGodownAppControlPanel(container);
        });
    });

    container.querySelector('#btn-refresh-devices')?.addEventListener('click', () => {
        renderGodownAppControlPanel(container);
    });
}
