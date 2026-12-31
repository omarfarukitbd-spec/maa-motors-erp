import 'dart:math' as math;
import 'dart:typed_data';
import 'package:flutter/foundation.dart';
import 'package:image/image.dart' as img;
import 'ai_vision_counter_service.dart';

enum OfflineCvMode {
  circleParts, // Hubs, Brake Discs, Cartridges, Bearings, Pipes (Gradient Hough Circle)
  blobBoxes,   // Cartons, Engines, Shock Absorbers, General Shapes (Adaptive Blob/Peak)
}

class OfflineCvRequest {
  final Uint8List imageBytes;
  final OfflineCvMode mode;
  final double sensitivity; // 0.15 (strict) to 0.95 (sensitive)
  final double sizeScale;   // 0.0 (small) to 1.0 (large)

  const OfflineCvRequest({
    required this.imageBytes,
    required this.mode,
    this.sensitivity = 0.55,
    this.sizeScale = 0.45,
  });
}

/// 100% Offline, Zero-Cost Industrial Computer Vision Object Counter
/// Runs in a dedicated background Isolate via `compute()` for smooth 60fps UI.
/// - Mode 1 (`circleParts`): Sobel Gradient-Guided Multi-Scale Hough Circle Accumulator + NMS.
/// - Mode 2 (`blobBoxes`): Adaptive Local Contrast + Connected-Component Centroid / Local Maxima + NMS.
class OfflineVisionDetector {
  static Future<List<DetectedItemPin>> detectOffline(OfflineCvRequest req) async {
    return compute(_runCvInIsolate, req);
  }

  static List<DetectedItemPin> _runCvInIsolate(OfflineCvRequest req) {
    final decoded = img.decodeImage(req.imageBytes);
    if (decoded == null) return const [];

    // Downscale to fast working resolution (~320px max side)
    const int targetMaxDim = 320;
    final img.Image work = (decoded.width >= decoded.height)
        ? img.copyResize(decoded, width: math.min(targetMaxDim, decoded.width))
        : img.copyResize(decoded, height: math.min(targetMaxDim, decoded.height));

    final int w = work.width;
    final int h = work.height;
    if (w < 20 || h < 20) return const [];

    // Convert to grayscale luminance [0..255] + 3x3 Gaussian smoothing
    final rawGray = Float32List(w * h);
    for (int y = 0; y < h; y++) {
      for (int x = 0; x < w; x++) {
        final px = work.getPixel(x, y);
        rawGray[y * w + x] = (0.299 * px.r + 0.587 * px.g + 0.114 * px.b).toDouble();
      }
    }
    final gray = _gaussianBlur3x3(rawGray, w, h);

    final List<DetectedItemPin> rawPins = req.mode == OfflineCvMode.circleParts
        ? _detectCirclesHough(gray, w, h, req.sensitivity, req.sizeScale)
        : _detectBlobsConnected(gray, w, h, req.sensitivity, req.sizeScale);

    // Sort naturally top-to-bottom (in 10 bands), then left-to-right
    rawPins.sort((a, b) {
      final rowA = (a.ny * 10).floor();
      final rowB = (b.ny * 10).floor();
      if (rowA != rowB) return rowA.compareTo(rowB);
      return a.nx.compareTo(b.nx);
    });

    return rawPins;
  }

  /// 3x3 Gaussian Blur to suppress metallic specular noise
  static Float32List _gaussianBlur3x3(Float32List src, int w, int h) {
    final out = Float32List(w * h);
    for (int y = 1; y < h - 1; y++) {
      final rowOff = y * w;
      for (int x = 1; x < w - 1; x++) {
        final sum = src[rowOff - w + x - 1] * 1 +
            src[rowOff - w + x] * 2 +
            src[rowOff - w + x + 1] * 1 +
            src[rowOff + x - 1] * 2 +
            src[rowOff + x] * 4 +
            src[rowOff + x + 1] * 2 +
            src[rowOff + w + x - 1] * 1 +
            src[rowOff + w + x] * 2 +
            src[rowOff + w + x + 1] * 1;
        out[rowOff + x] = sum / 16.0;
      }
    }
    return out;
  }

  /// Algorithm 1: Sobel Gradient-Guided Multi-Scale Hough Circle Transform + NMS
  /// Ideal for hubs, brake discs, cartridges, bearings, shock tops, pipes.
  static List<DetectedItemPin> _detectCirclesHough(
    Float32List gray,
    int w,
    int h,
    double sensitivity,
    double sizeScale,
  ) {
    final gx = Float32List(w * h);
    final gy = Float32List(w * h);
    final mag = Float32List(w * h);
    double maxMag = 1.0;

    for (int y = 1; y < h - 1; y++) {
      final row = y * w;
      for (int x = 1; x < w - 1; x++) {
        final dx = -gray[row - w + x - 1] +
            gray[row - w + x + 1] -
            2 * gray[row + x - 1] +
            2 * gray[row + x + 1] -
            gray[row + w + x - 1] +
            gray[row + w + x + 1];
        final dy = -gray[row - w + x - 1] -
            2 * gray[row - w + x] -
            gray[row - w + x + 1] +
            gray[row + w + x - 1] +
            2 * gray[row + w + x] +
            gray[row + w + x + 1];
        final m = math.sqrt(dx * dx + dy * dy);
        gx[row + x] = dx;
        gy[row + x] = dy;
        mag[row + x] = m;
        if (m > maxMag) maxMag = m;
      }
    }

    // Dynamic radius range based on sizeScale (0.0 = small ~8px, 1.0 = large ~42px on 320px grid)
    final minDim = math.min(w, h).toDouble();
    final int rMin = (minDim * (0.032 + sizeScale * 0.055)).round().clamp(6, 36);
    final int rMax = (rMin * 1.85).round().clamp(rMin + 4, (minDim * 0.24).round());
    final int rStep = math.max(2, ((rMax - rMin) / 6).round());

    final double edgeThresh = maxMag * (0.28 - sensitivity * 0.16).clamp(0.08, 0.28);
    final accum = Float32List(w * h);

    // Vote along both inward & outward gradient rays (handles dark-on-light & light-on-dark metal)
    for (int y = 2; y < h - 2; y++) {
      final row = y * w;
      for (int x = 2; x < w - 2; x++) {
        final m = mag[row + x];
        if (m < edgeThresh) continue;
        final nx = gx[row + x] / m;
        final ny = gy[row + x] / m;

        for (int r = rMin; r <= rMax; r += rStep) {
          final cx1 = (x + r * nx).round();
          final cy1 = (y + r * ny).round();
          if (cx1 >= 2 && cx1 < w - 2 && cy1 >= 2 && cy1 < h - 2) {
            accum[cy1 * w + cx1] += 1.0;
          }
          final cx2 = (x - r * nx).round();
          final cy2 = (y - r * ny).round();
          if (cx2 >= 2 && cx2 < w - 2 && cy2 >= 2 && cy2 < h - 2) {
            accum[cy2 * w + cx2] += 1.0;
          }
        }
      }
    }

    // Smooth accumulator to merge nearby votes into crisp peaks
    final smoothAccum = _gaussianBlur3x3(accum, w, h);
    double peakMax = 0;
    for (int i = 0; i < smoothAccum.length; i++) {
      if (smoothAccum[i] > peakMax) peakMax = smoothAccum[i];
    }
    if (peakMax <= 0) return const [];

    // Candidate threshold controlled by sensitivity slider
    final double scoreThresh = peakMax * (0.68 - sensitivity * 0.42).clamp(0.18, 0.70);
    final candidates = <_ScoredPoint>[];

    for (int y = 4; y < h - 4; y++) {
      final row = y * w;
      for (int x = 4; x < w - 4; x++) {
        final val = smoothAccum[row + x];
        if (val < scoreThresh) continue;
        // Strict 3x3 local maximum check
        if (val >= smoothAccum[row - w + x - 1] &&
            val >= smoothAccum[row - w + x] &&
            val >= smoothAccum[row - w + x + 1] &&
            val >= smoothAccum[row + x - 1] &&
            val >= smoothAccum[row + x + 1] &&
            val >= smoothAccum[row + w + x - 1] &&
            val >= smoothAccum[row + w + x] &&
            val >= smoothAccum[row + w + x + 1]) {
          candidates.add(_ScoredPoint(x.toDouble(), y.toDouble(), val));
        }
      }
    }

    // Non-Maximum Suppression (minimum spacing = 1.35 * rMin)
    final double minDist = rMin * 1.35;
    return _applyNms(candidates, minDist, w, h, maxPins: 120);
  }

  /// Algorithm 2: Adaptive Local Contrast + Connected-Component Centroid Detection
  /// Ideal for cartons, boxes, engines, gearboxes, shock absorbers, and general parts.
  static List<DetectedItemPin> _detectBlobsConnected(
    Float32List gray,
    int w,
    int h,
    double sensitivity,
    double sizeScale,
  ) {
    // Compute integral image for fast O(1) local mean box filter
    final integral = Float64List((w + 1) * (h + 1));
    for (int y = 0; y < h; y++) {
      double rowSum = 0;
      for (int x = 0; x < w; x++) {
        rowSum += gray[y * w + x];
        integral[(y + 1) * (w + 1) + (x + 1)] =
            integral[y * (w + 1) + (x + 1)] + rowSum;
      }
    }

    final minDim = math.min(w, h);
    final int winR = (minDim * (0.06 + sizeScale * 0.08)).round().clamp(8, 34);
    final double contrastDelta = (26.0 - sensitivity * 18.0).clamp(5.0, 26.0);

    // Binary foreground mask: pixels distinctly brighter OR darker than local neighborhood
    final mask = Uint8List(w * h);
    for (int y = 2; y < h - 2; y++) {
      final y0 = math.max(0, y - winR);
      final y1 = math.min(h - 1, y + winR);
      for (int x = 2; x < w - 2; x++) {
        final x0 = math.max(0, x - winR);
        final x1 = math.min(w - 1, x + winR);
        final area = (x1 - x0 + 1) * (y1 - y0 + 1);
        final sum = integral[(y1 + 1) * (w + 1) + (x1 + 1)] -
            integral[y0 * (w + 1) + (x1 + 1)] -
            integral[(y1 + 1) * (w + 1) + x0] +
            integral[y0 * (w + 1) + x0];
        final localMean = sum / area;
        if ((gray[y * w + x] - localMean).abs() > contrastDelta) {
          mask[y * w + x] = 1;
        }
      }
    }

    // 1-pass 3x3 morphological erosion to separate lightly touching items
    final eroded = Uint8List(w * h);
    for (int y = 2; y < h - 2; y++) {
      final row = y * w;
      for (int x = 2; x < w - 2; x++) {
        if (mask[row + x] == 1 &&
            mask[row - w + x] == 1 &&
            mask[row + w + x] == 1 &&
            mask[row + x - 1] == 1 &&
            mask[row + x + 1] == 1) {
          eroded[row + x] = 1;
        }
      }
    }

    // Connected-Component BFS Flood-Fill
    final visited = Uint8List(w * h);
    final int minArea = ((minDim * (0.025 + sizeScale * 0.045)) *
            (minDim * (0.025 + sizeScale * 0.045)))
        .round()
        .clamp(22, 900);
    final int maxArea = (w * h * 0.28).round();

    final candidates = <_ScoredPoint>[];
    final queue = <int>[];

    for (int y = 2; y < h - 2; y++) {
      for (int x = 2; x < w - 2; x++) {
        final start = y * w + x;
        if (eroded[start] == 0 || visited[start] == 1) continue;

        visited[start] = 1;
        queue.clear();
        queue.add(start);
        int head = 0;
        int count = 0;
        double sumX = 0;
        double sumY = 0;

        while (head < queue.length) {
          final curr = queue[head++];
          final cx = curr % w;
          final cy = curr ~/ w;
          count++;
          sumX += cx;
          sumY += cy;

          final neighbors = [curr - 1, curr + 1, curr - w, curr + w];
          for (final nb in neighbors) {
            if (nb >= 0 && nb < w * h && eroded[nb] == 1 && visited[nb] == 0) {
              visited[nb] = 1;
              queue.add(nb);
            }
          }
        }

        if (count >= minArea && count <= maxArea) {
          candidates.add(_ScoredPoint(sumX / count, sumY / count, count.toDouble()));
        }
      }
    }

    final double minDist = (minDim * (0.045 + sizeScale * 0.055)).clamp(10.0, 48.0);
    return _applyNms(candidates, minDist, w, h, maxPins: 120);
  }

  static List<DetectedItemPin> _applyNms(
    List<_ScoredPoint> candidates,
    double minDist,
    int w,
    int h, {
    int maxPins = 120,
  }) {
    candidates.sort((a, b) => b.score.compareTo(a.score));
    final kept = <_ScoredPoint>[];
    final minDistSq = minDist * minDist;

    for (final c in candidates) {
      if (kept.length >= maxPins) break;
      bool tooClose = false;
      for (final k in kept) {
        final dx = c.x - k.x;
        final dy = c.y - k.y;
        if (dx * dx + dy * dy < minDistSq) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) kept.add(c);
    }

    return kept
        .map((p) => DetectedItemPin(
              nx: (p.x / w).clamp(0.02, 0.98),
              ny: (p.y / h).clamp(0.02, 0.98),
            ))
        .toList();
  }
}

class _ScoredPoint {
  final double x;
  final double y;
  final double score;
  const _ScoredPoint(this.x, this.y, this.score);
}
