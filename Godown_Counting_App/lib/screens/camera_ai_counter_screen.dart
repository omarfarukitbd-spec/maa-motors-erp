import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import '../services/ai_vision_counter_service.dart';
import '../services/app_control_service.dart';
import '../services/audio_engine_service.dart';
import '../utils/app_colors.dart';

/// Flagship AI Precision Numbered Camera Counter (v2.1.0)
/// Draws crystal-clear #1, #2, #3... badges directly over every detected auto part
/// with pinch-to-zoom and 1-tap add/remove verification for 100% zero-error accuracy.
class CameraAiCounterScreen extends StatefulWidget {
  final String partName;
  const CameraAiCounterScreen({super.key, required this.partName});

  @override
  State<CameraAiCounterScreen> createState() => _CameraAiCounterScreenState();
}

class _CameraAiCounterScreenState extends State<CameraAiCounterScreen> {
  final ImagePicker _picker = ImagePicker();
  Uint8List? _imageBytes;
  double _imgAspectRatio = 4 / 3;
  List<DetectedItemPin> _pins = [];
  bool _isAnalyzing = false;
  String? _statusMsg;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _captureAndCount(ImageSource.camera);
    });
  }

  Future<void> _captureAndCount(ImageSource source) async {
    try {
      final XFile? file = await _picker.pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 1600,
      );
      if (file == null) return;

      final bytes = await file.readAsBytes();
      final decodedImg = await _decodeImageSize(bytes);

      setState(() {
        _imageBytes = bytes;
        _imgAspectRatio = decodedImg;
        _pins = [];
        _isAnalyzing = true;
        _statusMsg = 'AI প্রতিটি আইটেম শনাক্ত ও নাম্বারিং করছে...';
      });

      if (!mounted) return;
      final apiKey = context.read<AppControlService>().config.geminiApiKey;
      final result = await AiVisionCounterService.detectItems(
        imageBytes: bytes,
        apiKey: apiKey,
        partHint: widget.partName,
      );

      if (!mounted) return;
      setState(() {
        _pins = List.from(result.pins);
        _isAnalyzing = false;
        _statusMsg = result.errorMessage ??
            'AI মোট ${_pins.length} টি আইটেম শনাক্ত করেছে। প্রয়োজনে ট্যাপ করে যোগ বা বাদ দিন।';
      });

      if (_pins.isNotEmpty) {
        AudioEngineService().playCountVoice(_pins.length);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isAnalyzing = false;
        _statusMsg = 'ক্যামেরা ওপেন করতে সমস্যা হয়েছে: $e';
      });
    }
  }

  Future<double> _decodeImageSize(Uint8List bytes) async {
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
      _pins.add(DetectedItemPin(
        nx: nx.clamp(0.02, 0.98),
        ny: ny.clamp(0.02, 0.98),
        manual: true,
      ));
    });
    AudioEngineService().playCountVoice(_pins.length);
  }

  void _removePinAt(int idx) {
    setState(() {
      _pins.removeAt(idx);
    });
    AudioEngineService().playUndoSound();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.bgDark,
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'AI ক্যামেরা নাম্বারিং কাউন্টার',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900),
            ),
            Text(
              widget.partName,
              style: const TextStyle(fontSize: 11, color: AppColors.primary),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'গ্যালারি থেকে ছবি',
            icon: const Icon(Icons.photo_library_outlined, color: AppColors.primary),
            onPressed: _isAnalyzing ? null : () => _captureAndCount(ImageSource.gallery),
          ),
          IconButton(
            tooltip: 'নতুন ছবি তুলুন',
            icon: const Icon(Icons.camera_alt_rounded, color: AppColors.emerald),
            onPressed: _isAnalyzing ? null : () => _captureAndCount(ImageSource.camera),
          ),
        ],
      ),
      body: Column(
        children: [
          // Live Status & Count Strip
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            color: AppColors.s1Dark,
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    _statusMsg ?? 'ছবি তুলুন — প্রতিটি আইটেমের ওপর নম্বর (#1, #2...) উঠে যাবে',
                    style: const TextStyle(color: AppColors.muDark, fontSize: 11.5),
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                  decoration: BoxDecoration(
                    color: AppColors.emerald.withValues(alpha: 0.2),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppColors.emerald),
                  ),
                  child: Text(
                    'মোট: ${_pins.length}',
                    style: GoogleFonts.inter(
                      color: AppColors.emerald,
                      fontWeight: FontWeight.w900,
                      fontSize: 15,
                    ),
                  ),
                ),
              ],
            ),
          ),

          // Interactive Zoomable Numbered Image Canvas
          Expanded(
            child: _imageBytes == null
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.center_focus_strong_rounded, color: AppColors.primary, size: 64),
                        const SizedBox(height: 12),
                        const Text(
                          'পার্টসগুলোর ওপর ক্যামেরা ধরে ছবি তুলুন',
                          style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 14),
                        ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            foregroundColor: AppColors.textOnAccent,
                            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                          ),
                          onPressed: () => _captureAndCount(ImageSource.camera),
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
                          child: AspectRatio(
                            aspectRatio: _imgAspectRatio,
                            child: LayoutBuilder(
                              builder: (ctx, constraints) {
                                final w = constraints.maxWidth;
                                final h = constraints.maxHeight;
                                return GestureDetector(
                                  onTapUp: (details) {
                                    if (_isAnalyzing) return;
                                    final dx = details.localPosition.dx;
                                    final dy = details.localPosition.dy;
                                    _addPinAt(dx / w, dy / h);
                                  },
                                  child: Stack(
                                    fit: StackFit.expand,
                                    children: [
                                      Image.memory(_imageBytes!, fit: BoxFit.fill),
                                      // High-Contrast Glowing Numbered Pins (#1, #2, #3...)
                                      ..._pins.asMap().entries.map((entry) {
                                        final idx = entry.key;
                                        final pin = entry.value;
                                        final badgeColor = pin.manual ? AppColors.primary : AppColors.emerald;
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
                                                color: badgeColor,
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
                      if (_isAnalyzing)
                        Container(
                          color: Colors.black54,
                          alignment: Alignment.center,
                          child: const Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              CircularProgressIndicator(color: AppColors.primary),
                              SizedBox(height: 12),
                              Text(
                                'AI প্রতিটি আইটেম গুনছে ও নাম্বার বসাচ্ছে...',
                                style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
          ),

          // Bottom Action Bar
          SafeArea(
            child: Container(
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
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
                    onPressed: _pins.isEmpty
                        ? null
                        : () => setState(() => _pins.clear()),
                    icon: const Icon(Icons.delete_sweep_rounded, size: 18),
                    label: const Text('রিসেট', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: SizedBox(
                      height: 46,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.emerald,
                          foregroundColor: AppColors.textOnAccent,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        onPressed: _pins.isEmpty || _isAnalyzing
                            ? null
                            : () => Navigator.pop(context, _pins.length),
                        icon: const Icon(Icons.check_circle_rounded),
                        label: Text(
                          'নিশ্চিত করুন (${_pins.length} পিস)',
                          style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15),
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
