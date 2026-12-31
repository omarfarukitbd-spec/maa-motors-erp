import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../models/challan_model.dart';
import '../services/challan_pdf_service.dart';
import '../services/firebase_sync_service.dart';
import '../services/whatsapp_memo_service.dart';
import '../utils/app_colors.dart';
import '../utils/bangla_tools.dart';

/// Official M/S. MAA-MOTOR'S ERP On-Screen Challan Preview & A4 Print Screen
class ChallanViewScreen extends StatefulWidget {
  final ChallanDocument challan;
  const ChallanViewScreen({super.key, required this.challan});

  @override
  State<ChallanViewScreen> createState() => _ChallanViewScreenState();
}

class _ChallanViewScreenState extends State<ChallanViewScreen> {
  bool _isBusy = false;

  Future<void> _printA4() async {
    setState(() => _isBusy = true);
    try {
      await ChallanPdfService.printA4Challan(widget.challan);
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _sharePdf() async {
    setState(() => _isBusy = true);
    try {
      await ChallanPdfService.shareA4ChallanPdf(widget.challan);
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  void _copyWhatsappText() {
    final text = WhatsappMemoService.generateTextMemo(widget.challan);
    WhatsappMemoService.copyToClipboard(context, text);
  }

  Future<void> _syncNow() async {
    setState(() => _isBusy = true);
    final ok = await FirebaseSyncService().backupChallanToCloud(widget.challan);
    if (!mounted) return;
    setState(() => _isBusy = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: ok ? AppColors.emerald : AppColors.amber,
        content: Text(
          ok
              ? 'চালান সফলভাবে MAA MOTORS ERP ক্লাউডে সিঙ্ক হয়েছে'
              : 'ইন্টারনেট নেই — অফলাইন কিউতে রাখা হয়েছে',
          style: const TextStyle(color: AppColors.textOnAccent, fontWeight: FontWeight.w800),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.challan;
    final isInward = c.sessionType == 'inward';
    final badgeText = isInward ? 'আনলোডিং চালান (খালাস)' : 'ডেলিভারি চালান (গেটপাস)';
    final party = c.customerName.isNotEmpty ? c.customerName : c.productOwner;

    return Scaffold(
      backgroundColor: AppColors.bgDark,
      appBar: AppBar(
        title: Text(
          'চালান #${c.challanNo}',
          style: GoogleFonts.inter(fontWeight: FontWeight.w900, fontSize: 16),
        ),
        actions: [
          IconButton(
            tooltip: 'ERP ক্লাউডে সিঙ্ক',
            icon: const Icon(Icons.cloud_upload_rounded, color: AppColors.primary),
            onPressed: _isBusy ? null : _syncNow,
          ),
          IconButton(
            tooltip: 'হোয়াটসঅ্যাপ টেক্সট কপি',
            icon: const Icon(Icons.copy_rounded, color: AppColors.emerald),
            onPressed: _copyWhatsappText,
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 96),
        children: [
          // Official White A4 Paper Sheet Preview (Exact Web ERP Mother Header Style)
          Container(
            decoration: BoxDecoration(
              color: AppColors.paperBg,
              borderRadius: BorderRadius.circular(14),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.35),
                  blurRadius: 16,
                  offset: const Offset(0, 6),
                ),
              ],
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // 1. Deep Navy Mother Header Banner
                Container(
                  color: AppColors.paperBanner,
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          color: Colors.white,
                          shape: BoxShape.circle,
                          border: Border.all(color: AppColors.primary, width: 1.5),
                        ),
                        padding: const EdgeInsets.all(4),
                        child: Image.asset(
                          'assets/images/shop_official_logo.png',
                          fit: BoxFit.contain,
                          errorBuilder: (_, __, ___) => const Icon(
                            Icons.directions_car,
                            color: AppColors.paperBanner,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              "মেসার্স মা মোটরস (M/S. MAA-MOTOR'S)",
                              style: TextStyle(
                                color: Color(0xFFFACC15),
                                fontSize: 13.5,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            Text(
                              'প্রোপ্রাইটর: মোহাম্মদ এমরান (Mohammed Amran)',
                              style: TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w600),
                            ),
                            Text(
                              'দোকান নং-২২, রহমান টাওয়ার, ১ নং রেল গেইট, মুরাদপুর, চট্টগ্রাম',
                              style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 9),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),

                // 2. Sub-Header Strip
                Container(
                  color: AppColors.paperSubBg,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        badgeText,
                        style: const TextStyle(
                          color: AppColors.primaryDark,
                          fontWeight: FontWeight.w900,
                          fontSize: 11.5,
                        ),
                      ),
                      Text(
                        'তারিখ: ${BanglaTools.formatBanglaDate(c.date)}',
                        style: const TextStyle(
                          color: AppColors.paperText,
                          fontWeight: FontWeight.w700,
                          fontSize: 11,
                        ),
                      ),
                    ],
                  ),
                ),

                // 3. Party & Transport Details
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.paperSubBg,
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: AppColors.paperBorder),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            _PaperMetaRow('প্রাপক / পার্টি:', party),
                            if (c.customerPhone.isNotEmpty) _PaperMetaRow('মোবাইল:', c.customerPhone),
                            if (c.customerAddress.isNotEmpty) _PaperMetaRow('ঠিকানা:', c.customerAddress),
                            _PaperMetaRow('গাড়ি নং:', c.vehicleNo),
                            _PaperMetaRow(
                              'চালক:',
                              '${c.driverName} ${c.driverMobile}'.trim(),
                            ),
                            if (c.sealNo.isNotEmpty) _PaperMetaRow('সিল নং:', c.sealNo),
                          ],
                        ),
                      ),
                      const SizedBox(height: 10),

                      // 4. Items Table
                      Table(
                        border: TableBorder.all(color: AppColors.paperBorder, width: 0.9),
                        columnWidths: const {
                          0: FixedColumnWidth(32),
                          1: FlexColumnWidth(3),
                          2: FlexColumnWidth(1.5),
                          3: FixedColumnWidth(68),
                        },
                        children: [
                          const TableRow(
                            decoration: BoxDecoration(color: AppColors.paperBanner),
                            children: [
                              _ThCell('নং', TextAlign.center),
                              _ThCell('মালামালের বিবরণ', TextAlign.left),
                              _ThCell('ক্যাটাগরি', TextAlign.left),
                              _ThCell('পরিমাণ', TextAlign.right),
                            ],
                          ),
                          ...c.items.asMap().entries.map((entry) {
                            final idx = entry.key;
                            final it = entry.value;
                            return TableRow(
                              decoration: BoxDecoration(
                                color: idx % 2 == 1 ? AppColors.paperSubBg : Colors.white,
                              ),
                              children: [
                                _TdCell('${idx + 1}', TextAlign.center, isNum: true),
                                _TdCell(it.partNameBn, TextAlign.left, bold: true),
                                _TdCell(it.rootGroup, TextAlign.left),
                                _TdCell('${it.quantity} ${it.unit}', TextAlign.right, bold: true, isNum: true),
                              ],
                            );
                          }),
                        ],
                      ),

                      const SizedBox(height: 10),

                      // 5. Total Highlight Bar
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0FDF4),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xFF86EFAC)),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              'মোট আইটেম: ${c.items.length} টি • কোড: ${c.verificationCode}',
                              style: const TextStyle(
                                color: Color(0xFF166534),
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            Text(
                              'সর্বমোট: ${c.totalPcs} পিস',
                              style: GoogleFonts.inter(
                                color: const Color(0xFF15803D),
                                fontSize: 14,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Container(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
          decoration: const BoxDecoration(
            color: AppColors.s1Dark,
            border: Border(top: BorderSide(color: AppColors.s2Dark)),
          ),
          child: Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: 46,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primaryDark,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: _isBusy ? null : _printA4,
                    icon: const Icon(Icons.print_rounded, size: 19),
                    label: const Text('A4 প্রিন্ট', style: TextStyle(fontWeight: FontWeight.w900)),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: SizedBox(
                  height: 46,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.emerald,
                      foregroundColor: AppColors.textOnAccent,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: _isBusy ? null : _sharePdf,
                    icon: const Icon(Icons.share_rounded, size: 19),
                    label: const Text('PDF শেয়ার', style: TextStyle(fontWeight: FontWeight.w900)),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PaperMetaRow extends StatelessWidget {
  final String label;
  final String value;
  const _PaperMetaRow(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 88,
            child: Text(
              label,
              style: const TextStyle(color: AppColors.paperMuted, fontSize: 11, fontWeight: FontWeight.w700),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(color: AppColors.paperText, fontSize: 11.5, fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ),
    );
  }
}

class _ThCell extends StatelessWidget {
  final String text;
  final TextAlign align;
  const _ThCell(this.text, this.align);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
      child: Text(
        text,
        textAlign: align,
        style: const TextStyle(color: Colors.white, fontSize: 10.5, fontWeight: FontWeight.w800),
      ),
    );
  }
}

class _TdCell extends StatelessWidget {
  final String text;
  final TextAlign align;
  final bool bold;
  final bool isNum;
  const _TdCell(this.text, this.align, {this.bold = false, this.isNum = false});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
      child: Text(
        text,
        textAlign: align,
        style: isNum
            ? GoogleFonts.inter(
                color: AppColors.paperText,
                fontSize: 11,
                fontWeight: bold ? FontWeight.w800 : FontWeight.w600,
              )
            : TextStyle(
                color: AppColors.paperText,
                fontSize: 11,
                fontWeight: bold ? FontWeight.w800 : FontWeight.w500,
              ),
      ),
    );
  }
}
