/**
 * Maa Motors ERP - Read-only Dues Lookup API (Firebase Cloud Function)
 *
 * Deploy this in the maa-motors-erp Firebase project. It implements the spec in
 * read-only-api-spec.md exactly. READ-ONLY: it only runs Firestore .get()
 * queries. It never writes, edits, or deletes anything.
 *
 * Deploy steps (run on your own machine, inside your Firebase project folder):
 *   1. npm install firebase-functions firebase-admin
 *   2. Put this file as functions/duesSearch.js and require it from functions/index.js:
 *        const { duesSearch } = require("./duesSearch");
 *        exports.duesSearch = duesSearch;
 *      Or paste the whole file into functions/index.js.
 *   3. Set the API key as a secret (never hard-code it):
 *        firebase functions:secrets:set DUES_API_KEY
 *      Then deploy:
 *        firebase deploy --only functions:duesSearch
 *   4. Your endpoint will be:
 *        https://<region>-maa-motors-erp.cloudfunctions.net/duesSearch?q=<clue>
 *      Tell Muse that host URL, and share the API key only through Muse's
 *      secure API-key flow (never in chat).
 *
 * Test after deploy (replace KEY and URL):
 *   curl -H "Authorization: Bearer KEY" "https://<URL>/duesSearch?q=10017"
 *   -> মোঃ মোস্তফা, totalDue 547300, lastPaymentDate 2026-11-10, 9 days (as of 19 Nov 2026)
 */

const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

if (!admin.apps.length) {
  admin.initializeApp();
}
const db = admin.firestore();

// Today's date in Asia/Dhaka as "YYYY-MM-DD".
function todayDhaka() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Whole days between a "YYYY-MM-DD" date string and today ("YYYY-MM-DD").
// Returns null when the input is blank or invalid. Never returns 0 for unknown.
function daysSince(dateStr, todayStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  const a = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const t = todayStr.split("-").map(Number);
  const b = Date.UTC(t[0], t[1] - 1, t[2]);
  const days = Math.floor((b - a) / 86400000);
  return days < 0 ? 0 : days;
}

function normPhone(s) {
  return String(s || "").replace(/[\s\-()]/g, "");
}

exports.duesSearch = onRequest(
  { region: "asia-south1", secrets: ["DUES_API_KEY"] },
  async (req, res) => {
    // GET only.
    if (req.method !== "GET") {
      return res.status(405).json({ error: "Method not allowed, use GET." });
    }

    // Single API key, Bearer header.
    const auth = req.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token || token !== process.env.DUES_API_KEY) {
      return res.status(401).json({ error: "Missing or wrong API key." });
    }

    const qRaw = String(req.query.q || "").trim();
    if (qRaw.length < 2) {
      return res
        .status(400)
        .json({ error: "Query param q is required (min 2 characters)." });
    }
    const limit = Math.min(
      10,
      Math.max(1, parseInt(String(req.query.limit || "10"), 10) || 10)
    );
    const q = qRaw.toLowerCase();
    const qPhone = normPhone(qRaw);

    try {
      // Firestore has no substring/contains query on name, so fetch customers
      // and filter server-side. Read-only .get() only.
      const snap = await db.collection("customers").get();
      const scored = [];

      snap.forEach((doc) => {
        const d = doc.data() || {};
        const name = String(d.name || "");
        const accountNo = String(d.accountNo || "");
        const phone = String(d.phone || "");
        let score = -1;
        if (accountNo && accountNo === qRaw) score = 0; // exact accountNo first
        else if (name && name.toLowerCase().includes(q)) score = 1;
        else if (accountNo && accountNo.includes(qRaw)) score = 2;
        else if (phone && qPhone && normPhone(phone).includes(qPhone)) score = 3;
        if (score >= 0) scored.push({ score, docId: doc.id, data: d });
      });

      scored.sort((a, b) => a.score - b.score);
      const picked = scored.slice(0, limit);
      const today = todayDhaka();
      const results = [];

      for (const { docId, data: d } of picked) {
        let lastPaymentDate =
          typeof d.lastPaymentDate === "string" && d.lastPaymentDate.trim()
            ? d.lastPaymentDate.trim()
            : null;
        let lastPaymentAmount =
          typeof d.lastPaymentAmount === "number" ? d.lastPaymentAmount : null;
        let source = lastPaymentDate ? "customers" : null;

        // Fallback: last paid transaction, when the customer doc has no date.
        // Do NOT use lastTxnDate: it can be a bill/sale, not a payment.
        if (!lastPaymentDate) {
          const txSnap = await db
            .collection("transactions")
            .where("customerId", "==", docId)
            .orderBy("date", "desc")
            .limit(20)
            .get();
          for (const tx of txSnap.docs) {
            const t = tx.data() || {};
            if (typeof t.paid === "number" && t.paid > 0 &&
                typeof t.date === "string" && t.date.trim()) {
              lastPaymentDate = t.date.trim();
              lastPaymentAmount = t.paid;
              source = "transactions";
              break;
            }
          }
        }

        results.push({
          customerId: docId,
          name: String(d.name || ""),
          accountNo: String(d.accountNo || ""),
          phone: String(d.phone || ""),
          zone: String(d.zone || ""),
          totalDue: typeof d.totalDue === "number" ? d.totalDue : null,
          lastPaymentAmount,
          lastPaymentDate,
          lastPaymentSource: source,
          daysSinceLastPayment: lastPaymentDate
            ? daysSince(lastPaymentDate, today)
            : null,
        });
      }

      return res.json({ query: qRaw, count: results.length, asOf: today, results });
    } catch (e) {
      console.error("duesSearch failed:", e);
      return res.status(500).json({ error: "Firestore read failed." });
    }
  }
);
