import { db } from '../firebase-config.js';

const DEFAULT_APP_CONFIG = {
    requirePinLogin: false,
    maintenanceMode: false,
    maintenanceMessage: 'সিস্টেম আপডেট চলছে, কিছুক্ষণ পর চেষ্টা করুন।',
    enableAiCamera: true,
    enableVoiceSearch: true,
    enableCustomItems: true,
    enableVolumeCounter: true,
    latestVersion: '2.2.0',
    apkDownloadUrl: 'https://github.com/omarfarukitbd-spec/maa-motors-erp/releases/download/v2.2.0-godown/Maa-Motors-Godown-App.apk',
    geminiApiKey: '',
    staffList: [
        { id: 'staff-1', name: 'গোডাউন ইনচার্জ', pin: '1234', role: 'all', active: true }
    ],
    extraParts: []
};

export const GodownAppControlDAO = {
    configDoc: db.collection('godown_app_config').doc('master'),
    devicesCol: db.collection('godown_devices'),

    async getConfig() {
        try {
            const snap = await this.configDoc.get();
            if (!snap.exists) {
                return { ...DEFAULT_APP_CONFIG };
            }
            const data = snap.data() || {};
            return {
                ...DEFAULT_APP_CONFIG,
                ...data,
                staffList: Array.isArray(data.staffList) ? data.staffList : DEFAULT_APP_CONFIG.staffList,
                extraParts: Array.isArray(data.extraParts) ? data.extraParts : []
            };
        } catch (e) {
            console.error('GodownAppControlDAO.getConfig error:', e);
            return { ...DEFAULT_APP_CONFIG };
        }
    },

    async saveConfig(config) {
        try {
            const payload = {
                ...DEFAULT_APP_CONFIG,
                ...config,
                updatedAt: new Date().toISOString()
            };
            await this.configDoc.set(payload, { merge: true });
            return true;
        } catch (e) {
            console.error('GodownAppControlDAO.saveConfig error:', e);
            throw e;
        }
    },

    async getDevices() {
        try {
            const snap = await this.devicesCol.orderBy('lastSeen', 'desc').limit(50).get();
            return snap.docs.map(doc => ({ id: doc.id, ...(doc.data() || {}) }));
        } catch (e) {
            console.error('GodownAppControlDAO.getDevices fallback:', e);
            try {
                const snap = await this.devicesCol.limit(50).get();
                return snap.docs.map(doc => ({ id: doc.id, ...(doc.data() || {}) }));
            } catch (err) {
                console.error('GodownAppControlDAO.getDevices error:', err);
                return [];
            }
        }
    },

    async setDeviceBlocked(deviceId, blocked) {
        if (!deviceId) return;
        try {
            await this.devicesCol.doc(deviceId).set({
                blocked: Boolean(blocked),
                updatedAt: new Date().toISOString()
            }, { merge: true });
        } catch (e) {
            console.error('GodownAppControlDAO.setDeviceBlocked error:', e);
            throw e;
        }
    },

    async deleteDevice(deviceId) {
        if (!deviceId) return;
        try {
            await this.devicesCol.doc(deviceId).delete();
        } catch (e) {
            console.error('GodownAppControlDAO.deleteDevice error:', e);
            throw e;
        }
    }
};
