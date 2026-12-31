import 'package:flutter/services.dart';

/// Native Android Volume Key Bridge for Hands-Free Godown Counting
class VolumeButtonService {
  static final VolumeButtonService _instance = VolumeButtonService._internal();
  factory VolumeButtonService() => _instance;
  VolumeButtonService._internal() {
    _channel.setMethodCallHandler(_handleNativeCall);
  }

  static const MethodChannel _channel = MethodChannel('com.maamotors.godown/volume_keys');

  VoidCallback? onVolumeUp;
  VoidCallback? onVolumeDown;
  bool _enabled = false;

  bool get isEnabled => _enabled;

  Future<void> setEnabled(bool enabled) async {
    _enabled = enabled;
    try {
      await _channel.invokeMethod('setIntercept', {'enabled': enabled});
    } catch (_) {
      // Safe fallback on platforms without native handler
    }
  }

  Future<dynamic> _handleNativeCall(MethodCall call) async {
    if (!_enabled) return;
    if (call.method == 'volumeUp') {
      onVolumeUp?.call();
    } else if (call.method == 'volumeDown') {
      onVolumeDown?.call();
    }
  }
}
