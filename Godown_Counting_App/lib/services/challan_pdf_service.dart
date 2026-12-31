import 'dart:typed_data';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import '../models/challan_model.dart';

/// Official M/S. MAA-MOTOR'S ERP A4 Challan PDF Engine (v2.0)
/// Matches Web ERP Mother Print Header, Anek Bangla + Inter Typography, and 3-Seal Footer.
class ChallanPdfService {
  static Future<Uint8List> generateA4PdfBytes(ChallanDocument challan) async {
    final pdf = pw.Document();

    final fontAnekBold = await PdfGoogleFonts.anekBanglaBold();
    final fontAnekRegular = await PdfGoogleFonts.anekBanglaRegular();
    final fontInterBold = await PdfGoogleFonts.interBold();
    final fontInterRegular = await PdfGoogleFonts.interRegular();

    pw.ImageProvider? logoImage;
    try {
      logoImage = await imageFromAssetBundle('assets/images/shop_official_logo.png');
    } catch (_) {
      try {
        logoImage = await imageFromAssetBundle('assets/images/app_logo.png');
      } catch (_) {}
    }

    final isInward = challan.sessionType == 'inward';
    final badgeTitle = isInward ? 'আনলোডিং চালান (খালাস)' : 'ডেলিভারি চালান (গেটপাস)';
    final partyName = challan.customerName.isNotEmpty
        ? challan.customerName
        : (challan.productOwner.isNotEmpty ? challan.productOwner : 'মেসার্স মা মোটরস শোরুম');
    final partyAddress = challan.customerAddress.isNotEmpty
        ? challan.customerAddress
        : (challan.destinationFor.isNotEmpty ? challan.destinationFor : 'মুরাদপুর, চট্টগ্রাম');
    final partyPhone = challan.customerPhone.isNotEmpty ? challan.customerPhone : '---';
    final sealNo = challan.sealNo.isNotEmpty ? challan.sealNo : 'প্রযোজ্য নয়';

    pdf.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.fromLTRB(22, 18, 22, 20),
        footer: (context) => pw.Container(
          margin: const pw.EdgeInsets.only(top: 6),
          padding: const pw.EdgeInsets.only(top: 4),
          decoration: const pw.BoxDecoration(
            border: pw.Border(top: pw.BorderSide(color: PdfColor.fromInt(0xFFCBD5E1), width: 0.7)),
          ),
          child: pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text(
                'তারিখ: ${_formatDate(challan.date)} • যাচাই কোড: ${challan.verificationCode}',
                style: pw.TextStyle(font: fontAnekRegular, fontSize: 8.5, color: const PdfColor.fromInt(0xFF475569)),
              ),
              pw.Text(
                'পৃষ্ঠা ${context.pageNumber} / ${context.pagesCount}',
                style: pw.TextStyle(font: fontAnekBold, fontSize: 8.5, color: const PdfColor.fromInt(0xFF475569)),
              ),
            ],
          ),
        ),
        build: (context) => [
          // 1. Official MAA MOTORS ERP Mother Print Header
          _buildMotherHeader(
            challan: challan,
            badgeTitle: badgeTitle,
            fontAnekBold: fontAnekBold,
            fontAnekRegular: fontAnekRegular,
            fontInterBold: fontInterBold,
            logoImage: logoImage,
          ),
          pw.SizedBox(height: 6),

          // 2. Sub-Header Strip
          pw.Container(
            padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: pw.BoxDecoration(
              color: const PdfColor.fromInt(0xFFF8FAFC),
              border: pw.Border.all(color: const PdfColor.fromInt(0xFFCBD5E1), width: 0.8),
              borderRadius: pw.BorderRadius.circular(4),
            ),
            child: pw.Row(
              mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
              children: [
                pw.Text('চালানের ধরন: $badgeTitle',
                    style: pw.TextStyle(font: fontAnekBold, fontSize: 9, color: const PdfColor.fromInt(0xFF0F172A))),
                pw.Text('তারিখ: ${_formatDate(challan.date)}',
                    style: pw.TextStyle(font: fontAnekBold, fontSize: 9, color: const PdfColor.fromInt(0xFF0F172A))),
                pw.Text('ভেরিফিকেশন: ${challan.verificationCode}',
                    style: pw.TextStyle(font: fontInterBold, fontSize: 8.5, color: const PdfColor.fromInt(0xFF0284C7))),
              ],
            ),
          ),
          pw.SizedBox(height: 7),

          // 3. Party & Transport Two-Column Cards
          pw.Row(
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            children: [
              pw.Expanded(
                child: pw.Container(
                  padding: const pw.EdgeInsets.all(8),
                  decoration: pw.BoxDecoration(
                    color: const PdfColor.fromInt(0xFFF8FAFC),
                    borderRadius: pw.BorderRadius.circular(5),
                    border: pw.Border.all(color: const PdfColor.fromInt(0xFFCBD5E1), width: 0.8),
                  ),
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text(isInward ? 'মাল প্রেরণকারী / উৎস' : 'প্রাপক ও ডেলিভারির তথ্য',
                          style: pw.TextStyle(font: fontAnekBold, fontSize: 8.5, color: const PdfColor.fromInt(0xFF0284C7))),
                      pw.Divider(color: const PdfColor.fromInt(0xFF0284C7), thickness: 1, height: 6),
                      pw.Text(partyName,
                          style: pw.TextStyle(font: fontAnekBold, fontSize: 11, color: const PdfColor.fromInt(0xFF0F172A))),
                      pw.Text('মোবাইল: $partyPhone',
                          style: pw.TextStyle(font: fontAnekRegular, fontSize: 9, color: const PdfColor.fromInt(0xFF334155))),
                      pw.Text('ঠিকানা: $partyAddress',
                          style: pw.TextStyle(font: fontAnekRegular, fontSize: 8.5, color: const PdfColor.fromInt(0xFF475569))),
                    ],
                  ),
                ),
              ),
              pw.SizedBox(width: 8),
              pw.Expanded(
                child: pw.Container(
                  padding: const pw.EdgeInsets.all(8),
                  decoration: pw.BoxDecoration(
                    color: const PdfColor.fromInt(0xFFF8FAFC),
                    borderRadius: pw.BorderRadius.circular(5),
                    border: pw.Border.all(color: const PdfColor.fromInt(0xFFCBD5E1), width: 0.8),
                  ),
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text('পরিবহন ও গেটপাস তথ্য',
                          style: pw.TextStyle(font: fontAnekBold, fontSize: 8.5, color: const PdfColor.fromInt(0xFF0369A1))),
                      pw.Divider(color: const PdfColor.fromInt(0xFF0369A1), thickness: 1, height: 6),
                      pw.Text(challan.vehicleNo.isNotEmpty ? challan.vehicleNo : '---',
                          style: pw.TextStyle(font: fontAnekBold, fontSize: 11, color: const PdfColor.fromInt(0xFF0F172A))),
                      pw.Text('চালক: ${challan.driverName} ${challan.driverMobile}'.trim(),
                          style: pw.TextStyle(font: fontAnekRegular, fontSize: 9, color: const PdfColor.fromInt(0xFF334155))),
                      pw.Text('সিল: $sealNo • গেটপাস: ${challan.gatePassNo}',
                          style: pw.TextStyle(font: fontAnekRegular, fontSize: 8.5, color: const PdfColor.fromInt(0xFF475569))),
                    ],
                  ),
                ),
              ),
            ],
          ),
          pw.SizedBox(height: 8),

          // 4. Items Table (ERP Dark Header + Zebra Rows)
          pw.Table(
            border: pw.TableBorder.all(color: const PdfColor.fromInt(0xFFCBD5E1), width: 0.7),
            columnWidths: {
              0: const pw.FixedColumnWidth(30),
              1: const pw.FlexColumnWidth(3.2),
              2: const pw.FlexColumnWidth(1.5),
              3: const pw.FixedColumnWidth(72),
              4: const pw.FlexColumnWidth(1.3),
            },
            children: [
              pw.TableRow(
                decoration: const pw.BoxDecoration(color: PdfColor.fromInt(0xFF0F172A)),
                children: [
                  _pdfTh('নং', fontAnekBold, pw.TextAlign.center),
                  _pdfTh('মালামালের বিবরণ', fontAnekBold, pw.TextAlign.left),
                  _pdfTh('ক্যাটাগরি', fontAnekBold, pw.TextAlign.left),
                  _pdfTh('পরিমাণ', fontAnekBold, pw.TextAlign.right),
                  _pdfTh('মন্তব্য', fontAnekBold, pw.TextAlign.left),
                ],
              ),
              ...challan.items.asMap().entries.map((e) {
                final idx = e.key;
                final it = e.value;
                return pw.TableRow(
                  decoration: pw.BoxDecoration(
                    color: idx % 2 == 1 ? const PdfColor.fromInt(0xFFF8FAFC) : PdfColors.white,
                  ),
                  children: [
                    _pdfTd('${idx + 1}', fontInterRegular, pw.TextAlign.center),
                    _pdfTd(it.partNameBn, fontAnekBold, pw.TextAlign.left),
                    _pdfTd(it.rootGroup, fontAnekRegular, pw.TextAlign.left),
                    _pdfTd('${it.quantity} ${it.unit}', fontAnekBold, pw.TextAlign.right),
                    _pdfTd(it.remarks.isNotEmpty ? it.remarks : '—', fontAnekRegular, pw.TextAlign.left),
                  ],
                );
              }),
              pw.TableRow(
                decoration: const pw.BoxDecoration(color: PdfColor.fromInt(0xFFF0FDF4)),
                children: [
                  _pdfTd('', fontAnekBold, pw.TextAlign.center),
                  _pdfTd('সর্বমোট মালামাল (${challan.items.length} টি আইটেম)', fontAnekBold, pw.TextAlign.right),
                  _pdfTd('', fontAnekBold, pw.TextAlign.left),
                  _pdfTd('${challan.totalPcs} পিস', fontAnekBold, pw.TextAlign.right, color: const PdfColor.fromInt(0xFF15803D)),
                  _pdfTd('১০০% গণনাকৃত', fontAnekBold, pw.TextAlign.center, color: const PdfColor.fromInt(0xFF15803D)),
                ],
              ),
            ],
          ),

          pw.SizedBox(height: 36),

          // 5. Official 3-Column Signature & Seal Footer
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              _sigBlock('কাউন্টার কর্মী', challan.countedByUserName, fontAnekBold, fontAnekRegular),
              _sigBlock('মাল প্রাপক / ড্রাইভার', 'স্বাক্ষর ও তারিখ', fontAnekBold, fontAnekRegular),
              _sigBlock('ইনচার্জ / অফিস বস', 'মেসার্স মা মোটরস', fontAnekBold, fontAnekRegular),
            ],
          ),
        ],
      ),
    );

    return pdf.save();
  }

  static pw.Widget _buildMotherHeader({
    required ChallanDocument challan,
    required String badgeTitle,
    required pw.Font fontAnekBold,
    required pw.Font fontAnekRegular,
    required pw.Font fontInterBold,
    pw.ImageProvider? logoImage,
  }) {
    return pw.Container(
      decoration: pw.BoxDecoration(
        color: const PdfColor.fromInt(0xFF0F172A),
        borderRadius: pw.BorderRadius.circular(8),
      ),
      child: pw.Column(
        children: [
          pw.Padding(
            padding: const pw.EdgeInsets.fromLTRB(12, 10, 12, 8),
            child: pw.Row(
              crossAxisAlignment: pw.CrossAxisAlignment.center,
              children: [
                if (logoImage != null)
                  pw.Container(
                    width: 46,
                    height: 46,
                    decoration: pw.BoxDecoration(
                      color: PdfColors.white,
                      shape: pw.BoxShape.circle,
                      border: pw.Border.all(color: const PdfColor.fromInt(0xFF38BDF8), width: 1.5),
                    ),
                    padding: const pw.EdgeInsets.all(4),
                    child: pw.Image(logoImage, fit: pw.BoxFit.contain),
                  ),
                pw.SizedBox(width: 10),
                pw.Expanded(
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text(
                        "মেসার্স মা মোটরস (M/S. MAA-MOTOR'S)",
                        style: pw.TextStyle(font: fontAnekBold, fontSize: 15, color: const PdfColor.fromInt(0xFFFACC15)),
                      ),
                      pw.Text(
                        'জাতীয় জাপানি কার ও মাইক্রোবাসের রিকন্ডিশন ইঞ্জিন ও পার্টস বিক্রয় করা হয়।',
                        style: pw.TextStyle(font: fontAnekRegular, fontSize: 8.5, color: const PdfColor.fromInt(0xFFE2E8F0)),
                      ),
                      pw.Text(
                        'প্রোপ্রাইটর: মোহাম্মদ এমরান (Mohammed Amran)',
                        style: pw.TextStyle(font: fontAnekBold, fontSize: 9, color: PdfColors.white),
                      ),
                    ],
                  ),
                ),
                pw.Container(
                  padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: pw.BoxDecoration(
                    color: PdfColors.white,
                    borderRadius: pw.BorderRadius.circular(6),
                  ),
                  child: pw.Column(
                    children: [
                      pw.Text(badgeTitle,
                          style: pw.TextStyle(font: fontAnekBold, fontSize: 8.5, color: const PdfColor.fromInt(0xFF0F172A))),
                      pw.SizedBox(height: 2),
                      pw.Container(
                        padding: const pw.EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: pw.BoxDecoration(
                          color: const PdfColor.fromInt(0xFFFACC15),
                          borderRadius: pw.BorderRadius.circular(4),
                        ),
                        child: pw.Text(
                          '#${challan.challanNo}',
                          style: pw.TextStyle(font: fontInterBold, fontSize: 9, color: const PdfColor.fromInt(0xFF0F172A)),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            decoration: const pw.BoxDecoration(
              color: PdfColor.fromInt(0xFFE0F2FE),
              borderRadius: pw.BorderRadius.vertical(bottom: pw.Radius.circular(8)),
            ),
            child: pw.Row(
              mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
              children: [
                pw.Text(
                  'দোকান নং-২২, রহমান টাওয়ার, ১ নং রেল গেইট, মুরাদপুর, হাটহাজারী রোড, চট্টগ্রাম।',
                  style: pw.TextStyle(font: fontAnekBold, fontSize: 8, color: const PdfColor.fromInt(0xFF0F172A)),
                ),
                pw.Text(
                  'মোবাইল: 01819-397669, 01815-707934',
                  style: pw.TextStyle(font: fontAnekBold, fontSize: 8, color: const PdfColor.fromInt(0xFF0F172A)),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  static pw.Widget _pdfTh(String text, pw.Font font, pw.TextAlign align) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(horizontal: 6, vertical: 5),
      child: pw.Text(
        text,
        textAlign: align,
        style: pw.TextStyle(font: font, fontSize: 9, color: PdfColors.white),
      ),
    );
  }

  static pw.Widget _pdfTd(String text, pw.Font font, pw.TextAlign align, {PdfColor? color}) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(horizontal: 6, vertical: 4.5),
      child: pw.Text(
        text,
        textAlign: align,
        style: pw.TextStyle(font: font, fontSize: 9.5, color: color ?? const PdfColor.fromInt(0xFF0F172A)),
      ),
    );
  }

  static pw.Widget _sigBlock(String title, String subtitle, pw.Font bold, pw.Font regular) {
    return pw.Container(
      width: 145,
      child: pw.Column(
        children: [
          pw.Container(
            height: 30,
            margin: const pw.EdgeInsets.only(bottom: 5),
            decoration: pw.BoxDecoration(
              border: pw.Border.all(color: const PdfColor.fromInt(0xFF94A3B8), width: 0.8),
              borderRadius: pw.BorderRadius.circular(4),
            ),
          ),
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.only(top: 4),
            decoration: const pw.BoxDecoration(
              border: pw.Border(top: pw.BorderSide(color: PdfColor.fromInt(0xFF475569), width: 1)),
            ),
            child: pw.Column(
              children: [
                pw.Text(title, style: pw.TextStyle(font: bold, fontSize: 9.5, color: const PdfColor.fromInt(0xFF0F172A))),
                pw.Text(subtitle, style: pw.TextStyle(font: regular, fontSize: 8, color: const PdfColor.fromInt(0xFF64748B))),
              ],
            ),
          ),
        ],
      ),
    );
  }

  static String _formatDate(DateTime dt) {
    final d = dt.day.toString().padLeft(2, '0');
    final m = dt.month.toString().padLeft(2, '0');
    return '$d/$m/${dt.year}';
  }

  static Future<void> printA4Challan(ChallanDocument challan) async {
    final bytes = await generateA4PdfBytes(challan);
    await Printing.layoutPdf(
      name: 'MAA_MOTORS_Challan_${challan.challanNo}.pdf',
      onLayout: (_) async => bytes,
    );
  }

  static Future<void> shareA4ChallanPdf(ChallanDocument challan) async {
    final bytes = await generateA4PdfBytes(challan);
    await Printing.sharePdf(
      bytes: bytes,
      filename: 'MAA_MOTORS_Challan_${challan.challanNo}.pdf',
    );
  }
}
