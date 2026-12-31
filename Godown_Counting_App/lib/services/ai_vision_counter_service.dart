import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/foundation.dart';

class DetectedItemPin {
  /// Normalized coordinates (0.0 to 1.0) relative to image width/height
  final double nx;
  final double ny;
  final bool manual;

  const DetectedItemPin({
    required this.nx,
    required this.ny,
    this.manual = false,
  });
}

class AiVisionResult {
  final List<DetectedItemPin> pins;
  final String? errorMessage;

  const AiVisionResult({required this.pins, this.errorMessage});
}

/// High-Precision Spatial Object Counting Service using Gemini 2.5 Flash Vision
/// Returns normalized center points [y, x] for every individual auto part in frame.
class AiVisionCounterService {
  static Future<AiVisionResult> detectItems({
    required Uint8List imageBytes,
    required String apiKey,
    required String partHint,
  }) async {
    final cleanKey = apiKey.trim();
    if (cleanKey.isEmpty) {
      return const AiVisionResult(
        pins: [],
        errorMessage: 'Web ERP-এর "অ্যাপ কন্ট্রোল প্যানেল"-এ Gemini API Key সেট করুন (অথবা নিচে ট্যাপ করে ম্যানুয়ালি পিন বসান)।',
      );
    }

    final base64Img = base64Encode(imageBytes);
    final url =
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$cleanKey';

    final prompt = '''
You are a precision industrial warehouse inventory counter for an automobile spare parts business (hubs, cartridges, engines, brake discs, shock absorbers, gearboxes, boxes).
Target item hint: "$partHint".
Carefully locate EVERY SINGLE individual physical item/unit visible in the image (do NOT miss partially occluded items, do NOT double-count the same unit, do NOT mark background floor/walls).
Return ONLY valid JSON with this exact schema:
{"points":[{"y":500,"x":500}]}
where y and x are integer center coordinates of each distinct item normalized to 0..1000 (0 = top/left, 1000 = bottom/right).
No markdown, no explanation, JSON only.
''';

    try {
      final body = jsonEncode({
        'contents': [
          {
            'parts': [
              {'text': prompt},
              {
                'inline_data': {
                  'mime_type': 'image/jpeg',
                  'data': base64Img,
                }
              }
            ]
          }
        ],
        'generationConfig': {
          'temperature': 0.0,
          'responseMimeType': 'application/json',
        }
      });

      final client = HttpClient()..connectionTimeout = const Duration(seconds: 25);
      final req = await client.postUrl(Uri.parse(url));
      req.headers.contentType = ContentType.json;
      req.write(body);

      final res = await req.close();
      final respText = await res.transform(utf8.decoder).join();
      client.close();

      if (res.statusCode < 200 || res.statusCode >= 300) {
        return AiVisionResult(
          pins: const [],
          errorMessage: 'AI সার্ভার এরর (${res.statusCode}) — ম্যানুয়ালি ট্যাপ করে পিন বসাতে পারবেন।',
        );
      }

      final decoded = jsonDecode(respText) as Map<String, dynamic>;
      final candidates = decoded['candidates'] as List<dynamic>? ?? [];
      if (candidates.isEmpty) {
        return const AiVisionResult(pins: [], errorMessage: 'কোনো আইটেম শনাক্ত হয়নি।');
      }

      final parts = ((candidates.first as Map<String, dynamic>)['content']
              as Map<String, dynamic>?)?['parts'] as List<dynamic>? ??
          [];
      final rawJsonText = parts.isNotEmpty ? ((parts.first as Map<String, dynamic>)['text'] ?? '').toString() : '';
      final cleaned = rawJsonText
          .replaceAll(RegExp(r'^```json\s*', multiLine: true), '')
          .replaceAll(RegExp(r'^```\s*', multiLine: true), '')
          .replaceAll(RegExp(r'```$', multiLine: true), '')
          .trim();

      final parsed = jsonDecode(cleaned) as Map<String, dynamic>;
      final rawPoints = parsed['points'] as List<dynamic>? ?? [];

      final pins = <DetectedItemPin>[];
      for (final p in rawPoints) {
        if (p is Map<String, dynamic>) {
          final py = (p['y'] as num?)?.toDouble();
          final px = (p['x'] as num?)?.toDouble();
          if (py != null && px != null) {
            pins.add(DetectedItemPin(
              nx: (px / 1000.0).clamp(0.02, 0.98),
              ny: (py / 1000.0).clamp(0.02, 0.98),
            ));
          }
        }
      }

      // Sort naturally top-to-bottom (in 8% bands), then left-to-right
      pins.sort((a, b) {
        final rowA = (a.ny * 12).floor();
        final rowB = (b.ny * 12).floor();
        if (rowA != rowB) return rowA.compareTo(rowB);
        return a.nx.compareTo(b.nx);
      });

      return AiVisionResult(pins: pins);
    } catch (e) {
      debugPrint('AiVisionCounterService error: $e');
      return const AiVisionResult(
        pins: [],
        errorMessage: 'ইন্টারনেট বা AI বিশ্লেষণে সমস্যা হয়েছে — ছবিতে ট্যাপ করে ম্যানুয়ালি পিন বসাতে পারবেন।',
      );
    }
  }
}
