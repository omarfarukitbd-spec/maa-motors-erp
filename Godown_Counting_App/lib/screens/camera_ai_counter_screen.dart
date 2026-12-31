import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:provider/provider.dart';
import '../services/ai_vision_counter_service.dart';
import '../services/app_control_service.dart';
import '../services/audio_engine_service.dart';
import '../services/offline_vision_detector.dart';
import '../utils/app_colors.dart';

enum _ScanEngine {
  offlineCircle,
  offlineBlob,
  cloudAi,
  manualOnly,
}

class _ColoredPin {
  final double nx;
  final double ny;
  final int groupIdx; // 0 = Emerald, 1 = Cyan, 2 = Amber

  const _ColoredPin({
    required this.nx,
    required this.ny,
    this.groupIdx = 0,
  });
}

/// Pro Offline Computer Vision + Hybrid AI Numbered Camera Counter (v2.2.0)
/// - 100% Offline Sobel-Hough Circle Detector (Hubs, Discs, Cartridges, Bearings)
/// - 100% Offline Adaptive Blob/Box Detector (Cartons, Engines, Shock Absorbers)
/// - Optional Gemini Cloud AI Vision
/// - Real-Time Sensitivity & Item-Size Sliders (background Isolate)
/// - Stack / Layer Multiplier (×1..×5), Multi-Color Pin Groups, Low-Light Contrast Boost
/// - 1-Tap Annotated Numbered Proof Photo Export
class CameraAiCounterScreen extends StatefulWidget {
  final String partName;
  const CameraAiCounterScreen({super.key, required this.partName});

  @override
  State<CameraAiCounterScreen> createState() => _CameraAiCounterScreenState();
}

class _CameraAiCounterScreenState extends State<CameraAiCounterScreen> {
  final ImagePicker _picker = ImagePicker();
  final GlobalKey _proofBoundaryKey = GlobalKey();

  Uint8List? _imageBytes;
  double _imgAspectRatio = 4 / 3;
  List<_ColoredPin> _pins = [];

  _ScanEngine _engine = _ScanEngine.offlineCircle;
  double _sensitivity = 0.55;
  double _sizeScale = 0.45;
  int _stackLayers = 1;
  int _activeColorGroup = 0;
  bool _contrastBoost = false;
  bool _isAnalyzing = false;
  String? _statusMsg;
  Timer? _sliderDebounce;

  static const List<Color> _groupColors = [
    AppColors.emerald,
    AppColors.primary,
    AppColors.amber,
  ];
  static const List<String> _groupNames = ['সবুজ', 'নীল', 'হলুদ'];

  int get _grandTotal => _pins.length * _stackLayers;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _captureImage(ImageSource.camera);
    });
  }

  @override
  void dispose() {
    _sliderDebounce?.cancel();
    super.dispose();
  }

  Future<void> _captureImage(ImageSource source) async {
    try {
      final XFile? file = await _picker.pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 1600,
      );
      if (file == null) return;

      final bytes = await file.readAsBytes();
      final ratio = await _decodeAspectRatio(bytes);

      setState(() {
        _imageBytes = bytes;
        _imgAspectRatio = ratio;
        _pins = [];
      });

      await _runActiveEngine();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isAnalyzing = false;
        _statusMsg = 'ক্যামেরা ওপেন করতে সমস্যা হয়েছে: $e';
      });
    }
  }

  Future<void> _runActiveEngine() async {
    if (_imageBytes == null) return;

    if (_engine == _ScanEngine.manualOnly) {
      setState(() {
        _isAnalyzing = false;
        _statusMsg = 'ম্যানুয়াল মোড: প্রতিটি আইটেমের ওপর ট্যাপ করে #1, #2, #3... পিন বসান।';
      });
      return;
    }

    setState(() {
      _isAnalyzing = true;
      _statusMsg = _engine == _ScanEngine.cloudAi
          ? 'ক্লাউড AI প্রতিটি আইটেম শনাক্ত করছে...'
          : 'অফলাইন ভিশন ইঞ্জিন প্রতিটি আইটেম গুনছে...';
    });

    if (_engine == _ScanEngine.cloudAi) {
      final apiKey = context.read<AppControlService>().config.geminiApiKey;
      final res = await AiVisionCounterService.detectItems(
        imageBytes: _imageBytes!,
        apiKey: apiKey,
        partHint: widget.partName,
      );
      if (!mounted) return;
      setState(() {
        _pins = res.pins
            .map((p) => _ColoredPin(nx: p.nx, ny: p.ny, groupIdx: _activeColorGroup))
            .toList();
        _isAnalyzing = false;
        _statusMsg = res.errorMessage ??
            'AI মোট ${_pins.length} টি শনাক্ত করেছে। জুম করে ট্যাপে যোগ/বাদ দিন।';
      });
    } else {
      final cvMode = _engine == _ScanEngine.offlineCircle
          ? OfflineCvMode.circleParts
          : OfflineCvMode.blobBoxes;
      final detected = await OfflineVisionDetector.detectOffline(
        OfflineCvRequest(
          imageBytes: _imageBytes!,
          mode: cvMode,
          sensitivity: _sensitivity,
          sizeScale: _sizeScale,
        ),
      );
      if (!mounted) return;
      setState(() {
        _pins = detected
            .map((p) => _ColoredPin(nx: p.nx, ny: p.ny, groupIdx: _activeColorGroup))
            .toList();
        _isAnalyzing = false;
        _statusMsg =
            'অফলাইন CV মোট ${_pins.length} টি শনাক্ত করেছে। স্লাইডার বা ট্যাপ দিয়ে নিখুঁত করুন।';
      });
    }

    if (_pins.isNotEmpty) {
      AudioEngineService().playCountVoice(_grandTotal);
    }
  }

  void _scheduleOfflineReDetect() {
    if (_engine != _ScanEngine.offlineCircle && _engine != _ScanEngine.offlineBlob) return;
    _sliderDebounce?.cancel();
    _sliderDebounce = Timer(const Duration(milliseconds: 220), () {
      if (mounted && _imageBytes != null) {
        _runActiveEngine();
      }
    });
  }

  Future<double> _decodeAspectRatio(Uint8List bytes) async {
    try {
      final codec = await ui.instantiateImageCodec(bytes);
      final frame = await codec.getNextFrame();
      final w = frame.image.width.toDouble();
      final h = frame.image.height.toDouble();
      frame.image.dispose();
      return (w > 0 && h > 0) ? (w / h) : (4 / 3);
    } catch (_) {
      return 4 / 3;
    }
  }

  void _addPinAt(double nx, double ny) {
    setState(() {
      _pins.add(_ColoredPin(
        nx: nx.clamp(0.02, 0.98),
        ny: ny.clamp(0.02, 0.98),
        groupIdx: _activeColorGroup,
      ));
    });
    AudioEngineService().playCountVoice(_grandTotal);
  }

  void _removePinAt(int idx) {
    setState(() {
      _pins.removeAt(idx);
    });
    AudioEngineService().playUndoSound();
  }

  /// Export annotated numbered photo with MAA MOTORS proof stamp as shareable PDF
  Future<void> _exportNumberedProof() async {
    if (_imageBytes == null || _pins.isEmpty) return;
    try {
      final boundary =
          _proofBoundaryKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) return;

      final ui.Image captured = await boundary.toImage(pixelRatio: 2.5);
      final byteData = await captured.toByteData(format: ui.ImageByteFormat.png);
      captured.dispose();
      if (byteData == null) return;

      final pngBytes = byteData.buffer.asUint8List();
      final pdf = pw.Document();
      final fontBold = await PdfGoogleFonts.anekBanglaBold();
      final fontReg = await PdfGoogleFonts.anekBanglaRegular();
      final memImg = pw.MemoryImage(pngBytes);
      final now = DateTime.now();
      final dtStr =
          '${now.day.toString().padLeft(2, '0')}/${now.month.toString().padLeft(2, '0')}/${now.year}';

      pdf.addPage(
        pw.Page(
          pageFormat: PdfPageFormat.a4,
          margin: const pw.EdgeInsets.all(18),
          build: (_) => pw.Column(
            crossAxisAlignment: pw.CrossAxisAlignment.stretch,
            children: [
              pw.Container(
                padding: const pw.EdgeInsets.all(10),
                decoration: pw.BoxDecoration(
                  color: const PdfColor.fromInt(0xFF0F172A),
                  borderRadius: pw.BorderRadius.circular(6),
                ),
                child: pw.Row(
                  mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                  children: [
                    pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        pw.Text(
                          "মেসার্স মা মোটরস (M/S. MAA-MOTOR'S)",
                          style: pw.TextStyle(
                            font: fontBold,
                            fontSize: 13,
                            color: const PdfColor.fromInt(0xFFFACC15),
                          ),
                        ),
                        pw.Text(
                          'ভিজ্যুয়াল নাম্বার্ড কাউন্টিং প্রুফ • পার্টস: ${widget.partName}',
                          style: pw.TextStyle(font: fontReg, fontSize: 9.5, color: PdfColors.white),
                        ),
                      ],
                    ),
                    pw.Container(
                      padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                      decoration: pw.BoxDecoration(
                        color: const PdfColor.fromInt(0xFF10B981),
                        borderRadius: pw.BorderRadius.circular(5),
                      ),
                      child: pw.Text(
                        'মোট: $_grandTotal পিস',
                        style: pw.TextStyle(font: fontBold, fontSize: 12, color: PdfColors.black),
                      ),
                    ),
                  ],
                ),
              ),
              pw.SizedBox(height: 8),
              pw.Text(
                'তারিখ: $dtStr • শনাক্তকৃত পিন: ${_pins.length} টি • স্তর (Stack): ×$_stackLayers • সর্বমোট: $_grandTotal পিস',
                style: pw.TextStyle(
                  font: fontBold,
                  fontSize: 9.5,
                  color: const PdfColor.fromInt(0xFF334155),
                ),
              ),
              pw.SizedBox(height: 8),
              pw.Expanded(
                child: pw.Container(
                  decoration: pw.BoxDecoration(
                    border: pw.Border.all(color: const PdfColor.fromInt(0xFFCBD5E1), width: 1),
                  ),
                  child: pw.Center(child: pw.Image(memImg, fit: pw.BoxFit.contain)),
                ),
              ),
            ],
          ),
        ),
      );

      final pdfBytes = await pdf.save();
      await Printing.sharePdf(
        bytes: pdfBytes,
        filename: 'MAA_MOTORS_Photo_Count_${_grandTotal}pcs.pdf',
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(backgroundColor: AppColors.danger, content: Text('প্রুফ এক্সপোর্ট এরর: $e')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool isOfflineCv =
        _engine == _ScanEngine.offlineCircle || _engine == _ScanEngine.offlineBlob;

    // High-contrast color matrix for oily/dark metal parts
    const List<double> contrastMatrix = <double>[
      1.35, 0, 0, 0, -25,
      0, 1.35, 0, 0, -25,
      0, 0, 1.35, 0, -25,
      0, 0, 0, 1, 0,
    ];

    return Scaffold(
      backgroundColor: AppColors.bgDark,
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'অ্যাডভান্সড ক্যামেরা কাউন্টার',
              style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900),
            ),
            Text(
              widget.partName,
              style: const TextStyle(fontSize: 11, color: AppColors.primary),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'কন্ট্রাস্ট বুস্ট (অন্ধকার গোডাউনের জন্য)',
            icon: Icon(
              Icons.contrast_rounded,
              color: _contrastBoost ? AppColors.amber : AppColors.muDark,
            ),
            onPressed: () => setState(() => _contrastBoost = !_contrastBoost),
          ),
          IconButton(
            tooltip: 'নাম্বার্ড প্রুফ শেয়ার',
            icon: const Icon(Icons.share_rounded, color: AppColors.emerald),
            onPressed: (_pins.isEmpty || _isAnalyzing) ? null : _exportNumberedProof,
          ),
          IconButton(
            tooltip: 'গ্যালারি',
            icon: const Icon(Icons.photo_library_outlined, color: AppColors.primary),
            onPressed: _isAnalyzing ? null : () => _captureImage(ImageSource.gallery),
          ),
          IconButton(
            tooltip: 'নতুন ছবি',
            icon: const Icon(Icons.camera_alt_rounded, color: AppColors.emerald),
            onPressed: _isAnalyzing ? null : () => _captureImage(ImageSource.camera),
          ),
        ],
      ),
      body: Column(
        children: [
          // 1. 4-Engine Mode Selector Bar (Offline Circle / Offline Blob / Cloud AI / Manual)
          Container(
            color: AppColors.s1Dark,
            padding: const EdgeInsets.fromLTRB(10, 6, 10, 6),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _EngineChip(
                    label: 'গোল পার্টস (অফলাইন)',
                    icon: Icons.radio_button_checked_rounded,
                    selected: _engine == _ScanEngine.offlineCircle,
                    color: AppColors.emerald,
                    onTap: () {
                      setState(() => _engine = _ScanEngine.offlineCircle);
                      _runActiveEngine();
                    },
                  ),
                  const SizedBox(width: 6),
                  _EngineChip(
                    label: 'বক্স/সাধারণ (অফলাইন)',
                    icon: Icons.grid_view_rounded,
                    selected: _engine == _ScanEngine.offlineBlob,
                    color: AppColors.primary,
                    onTap: () {
                      setState(() => _engine = _ScanEngine.offlineBlob);
                      _runActiveEngine();
                    },
                  ),
                  const SizedBox(width: 6),
                  _EngineChip(
                    label: 'AI ভিশন',
                    icon: Icons.auto_awesome_rounded,
                    selected: _engine == _ScanEngine.cloudAi,
                    color: AppColors.purple,
                    onTap: () {
                      setState(() => _engine = _ScanEngine.cloudAi);
                      _runActiveEngine();
                    },
                  ),
                  const SizedBox(width: 6),
                  _EngineChip(
                    label: 'ম্যানুয়াল ট্যাপ',
                    icon: Icons.touch_app_rounded,
                    selected: _engine == _ScanEngine.manualOnly,
                    color: AppColors.amber,
                    onTap: () {
                      setState(() => _engine = _ScanEngine.manualOnly);
                      _runActiveEngine();
                    },
                  ),
                ],
              ),
            ),
          ),

          // 2. Live Count + Stack Multiplier + Color Group Strip
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: const BoxDecoration(
              color: AppColors.bgDark,
              border: Border(bottom: BorderSide(color: AppColors.s2Dark)),
            ),
            child: Row(
              children: [
                // Color group selector
                ...List.generate(_groupColors.length, (i) {
                  final active = _activeColorGroup == i;
                  return Padding(
                    padding: const EdgeInsets.only(right: 5),
                    child: InkWell(
                      onTap: () => setState(() => _activeColorGroup = i),
                      borderRadius: BorderRadius.circular(20),
                      child: Container(
                        width: 24,
                        height: 24,
                        decoration: BoxDecoration(
                          color: _groupColors[i],
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: active ? Colors.white : Colors.transparent,
                            width: 2.5,
                          ),
                        ),
                        child: active
                            ? const Icon(Icons.check, size: 13, color: Colors.black)
                            : null,
                      ),
                    ),
                  );
                }),
                const SizedBox(width: 4),
                // Stack Layer Multiplier
                InkWell(
                  onTap: () {
                    setState(() {
                      _stackLayers = _stackLayers >= 5 ? 1 : _stackLayers + 1;
                    });
                    if (_pins.isNotEmpty) AudioEngineService().playCountVoice(_grandTotal);
                  },
                  borderRadius: BorderRadius.circular(9),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                    decoration: BoxDecoration(
                      color: _stackLayers > 1
                          ? AppColors.amber.withValues(alpha: 0.2)
                          : AppColors.s1Dark,
                      borderRadius: BorderRadius.circular(9),
                      border: Border.all(
                        color: _stackLayers > 1 ? AppColors.amber : AppColors.s2Dark,
                      ),
                    ),
                    child: Text(
                      'স্তর ×$_stackLayers',
                      style: TextStyle(
                        color: _stackLayers > 1 ? AppColors.amber : AppColors.muDark,
                        fontWeight: FontWeight.w900,
                        fontSize: 11.5,
                      ),
                    ),
                  ),
                ),
                const Spacer(),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: AppColors.emerald.withValues(alpha: 0.18),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppColors.emerald),
                  ),
                  child: Text(
                    _stackLayers > 1
                        ? '${_pins.length} × $_stackLayers = $_grandTotal পিস'
                        : 'মোট: $_grandTotal পিস',
                    style: GoogleFonts.inter(
                      color: AppColors.emerald,
                      fontWeight: FontWeight.w900,
                      fontSize: 13.5,
                    ),
                  ),
                ),
              ],
            ),
          ),

          // 3. Real-Time Offline CV Tuning Sliders (Sensitivity & Size)
          if (isOfflineCv && _imageBytes != null)
            Container(
              color: AppColors.s1Dark,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
              child: Row(
                children: [
                  const Text('সেন্সিটিভিটি', style: TextStyle(color: AppColors.muDark, fontSize: 10.5)),
                  Expanded(
                    child: Slider(
                      value: _sensitivity,
                      min: 0.15,
                      max: 0.92,
                      activeColor: AppColors.emerald,
                      onChanged: (v) {
                        setState(() => _sensitivity = v);
                        _scheduleOfflineReDetect();
                      },
                    ),
                  ),
                  const Text('সাইজ', style: TextStyle(color: AppColors.muDark, fontSize: 10.5)),
                  Expanded(
                    child: Slider(
                      value: _sizeScale,
                      min: 0.0,
                      max: 1.0,
                      activeColor: AppColors.primary,
                      onChanged: (v) {
                        setState(() => _sizeScale = v);
                        _scheduleOfflineReDetect();
                      },
                    ),
                  ),
                ],
              ),
            ),

          // 4. Interactive Zoomable Numbered Image Canvas
          Expanded(
            child: _imageBytes == null
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.center_focus_strong_rounded, color: AppColors.emerald, size: 64),
                        const SizedBox(height: 12),
                        const Text(
                          'অফলাইন কম্পিউটার ভিশন ক্যামেরা কাউন্টার',
                          style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          'কোনো ইন্টারনেট ছাড়াই ছবি তুলে #1, #2, #3... নাম্বারিং করুন',
                          style: TextStyle(color: AppColors.muDark, fontSize: 12),
                        ),
                        const SizedBox(height: 16),
                        ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.emerald,
                            foregroundColor: AppColors.textOnAccent,
                            padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 12),
                          ),
                          onPressed: () => _captureImage(ImageSource.camera),
                          icon: const Icon(Icons.camera_alt_rounded),
                          label: const Text('ক্যামেরা ওপেন করুন', style: TextStyle(fontWeight: FontWeight.w900)),
                        ),
                      ],
                    ),
                  )
                : Stack(
                    alignment: Alignment.center,
                    children: [
                      InteractiveViewer(
                        minScale: 1.0,
                        maxScale: 5.0,
                        child: Center(
                          child: RepaintBoundary(
                            key: _proofBoundaryKey,
                            child: AspectRatio(
                              aspectRatio: _imgAspectRatio,
                              child: LayoutBuilder(
                                builder: (ctx, constraints) {
                                  final w = constraints.maxWidth;
                                  final h = constraints.maxHeight;
                                  Widget imgWidget = Image.memory(_imageBytes!, fit: BoxFit.fill);
                                  if (_contrastBoost) {
                                    imgWidget = ColorFiltered(
                                      colorFilter: const ColorFilter.matrix(contrastMatrix),
                                      child: imgWidget,
                                    );
                                  }

                                  return GestureDetector(
                                    onTapUp: (details) {
                                      if (_isAnalyzing) return;
                                      _addPinAt(
                                        details.localPosition.dx / w,
                                        details.localPosition.dy / h,
                                      );
                                    },
                                    child: Stack(
                                      fit: StackFit.expand,
                                      children: [
                                        imgWidget,
                                        ..._pins.asMap().entries.map((entry) {
                                          final idx = entry.key;
                                          final pin = entry.value;
                                          final color = _groupColors[pin.groupIdx % _groupColors.length];
                                          const double size = 24;
                                          return Positioned(
                                            left: (pin.nx * w) - (size / 2),
                                            top: (pin.ny * h) - (size / 2),
                                            child: GestureDetector(
                                              onTap: () => _removePinAt(idx),
                                              child: Container(
                                                width: size,
                                                height: size,
                                                decoration: BoxDecoration(
                                                  color: color,
                                                  shape: BoxShape.circle,
                                                  border: Border.all(color: Colors.white, width: 2),
                                                  boxShadow: const [
                                                    BoxShadow(
                                                      color: Colors.black87,
                                                      blurRadius: 4,
                                                      offset: Offset(0, 1),
                                                    ),
                                                  ],
                                                ),
                                                alignment: Alignment.center,
                                                child: Text(
                                                  '${idx + 1}',
                                                  style: GoogleFonts.inter(
                                                    color: Colors.black,
                                                    fontSize: 10.5,
                                                    fontWeight: FontWeight.w900,
                                                  ),
                                                ),
                                              ),
                                            ),
                                          );
                                        }),
                                      ],
                                    ),
                                  );
                                },
                              ),
                            ),
                          ),
                        ),
                      ),
                      if (_isAnalyzing)
                        Container(
                          color: Colors.black54,
                          alignment: Alignment.center,
                          child: const Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              CircularProgressIndicator(color: AppColors.emerald),
                              SizedBox(height: 10),
                              Text(
                                'প্রতিটি আইটেম শনাক্ত ও নাম্বারিং হচ্ছে...',
                                style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
          ),

          // Status Hint Line
          if (_statusMsg != null)
            Container(
              width: double.infinity,
              color: AppColors.s1Dark,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: Text(
                '$_statusMsg (পিন রং: ${_groupNames[_activeColorGroup]})',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: AppColors.muDark, fontSize: 10.5),
              ),
            ),

          // 5. Bottom Action Bar
          SafeArea(
            child: Container(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
              decoration: const BoxDecoration(
                color: AppColors.s1Dark,
                border: Border(top: BorderSide(color: AppColors.s2Dark)),
              ),
              child: Row(
                children: [
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.danger,
                      side: const BorderSide(color: AppColors.danger),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: _pins.isEmpty ? null : () => setState(() => _pins.clear()),
                    icon: const Icon(Icons.delete_sweep_rounded, size: 18),
                    label: const Text('রিসেট', style: TextStyle(fontWeight: FontWeight.w800)),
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
                        onPressed: (_pins.isEmpty || _isAnalyzing)
                            ? null
                            : () => Navigator.pop(context, _grandTotal),
                        icon: const Icon(Icons.check_circle_rounded),
                        label: Text(
                          'কার্টে যোগ করুন ($_grandTotal পিস)',
                          style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14.5),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _EngineChip extends StatelessWidget {
  final String label;
  final IconData icon;
  final bool selected;
  final Color color;
  final VoidCallback onTap;

  const _EngineChip({
    required this.label,
    required this.icon,
    required this.selected,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: selected ? color : AppColors.bgDark,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: selected ? color : AppColors.s2Dark),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 14, color: selected ? AppColors.textOnAccent : color),
            const SizedBox(width: 4),
            Text(
              label,
              style: TextStyle(
                color: selected ? AppColors.textOnAccent : AppColors.txDark,
                fontWeight: FontWeight.w800,
                fontSize: 11,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
