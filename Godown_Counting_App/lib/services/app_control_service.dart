import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';
import '../firebase_options.dart';
import 'parts_catalog_service.dart';

class StaffAccount {
  final String id;
  final String name;
  final String pin;
  final String role; // 'all' | 'outward' | 'inward'
  final bool active;

  const StaffAccount({
    required this.id,
    required this.name,
    required this.pin,
    this.role = 'all',
    this.active = true,
  });

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'pin': pin,
        'role': role,
        'active': active,
      };

  factory StaffAccount.fromJson(Map<String, dynamic> j) => StaffAccount(
        id: (j['id'] ?? '').toString(),
        name: (j['name'] ?? 'গোডাউন স্টাফ').toString(),
        pin: (j['pin'] ?? '1234').toString(),
        role: (j['role'] ?? 'all').toString(),
        active: j['active'] != false,
      );
}

class GodownAppConfig {
  final bool requirePinLogin;
  final bool maintenanceMode;
  final String maintenanceMessage;
  final bool enableAiCamera;
  final bool enableVoiceSearch;
  final bool enableCustomItems;
  final bool enableVolumeCounter;
  final String latestVersion;
  final String apkDownloadUrl;
  final String geminiApiKey;
  final List<StaffAccount> staffList;

  const GodownAppConfig({
    this.requirePinLogin = false,
    this.maintenanceMode = false,
    this.maintenanceMessage = 'সিস্টেম আপডেট চলছে, কিছুক্ষণ পর চেষ্টা করুন।',
    this.enableAiCamera = true,
    this.enableVoiceSearch = true,
    this.enableCustomItems = true,
    this.enableVolumeCounter = true,
    this.latestVersion = '2.1.0',
    this.apkDownloadUrl = '',
    this.geminiApiKey = '',
    this.staffList = const [
      StaffAccount(id: 'staff-1', name: 'গোডাউন ইনচার্জ', pin: '1234', role: 'all'),
    ],
  });

  Map<String, dynamic> toJson() => {
        'requirePinLogin': requirePinLogin,
        'maintenanceMode': maintenanceMode,
        'maintenanceMessage': maintenanceMessage,
        'enableAiCamera': enableAiCamera,
        'enableVoiceSearch': enableVoiceSearch,
        'enableCustomItems': enableCustomItems,
        'enableVolumeCounter': enableVolumeCounter,
        'latestVersion': latestVersion,
        'apkDownloadUrl': apkDownloadUrl,
        'geminiApiKey': geminiApiKey,
        'staffList': staffList.map((e) => e.toJson()).toList(),
      };

  factory GodownAppConfig.fromJson(Map<String, dynamic> j) {
    final rawStaff = j['staffList'] as List<dynamic>? ?? [];
    final staff = rawStaff
        .whereType<Map<String, dynamic>>()
        .map(StaffAccount.fromJson)
        .toList();
    return GodownAppConfig(
      requirePinLogin: j['requirePinLogin'] == true,
      maintenanceMode: j['maintenanceMode'] == true,
      maintenanceMessage: (j['maintenanceMessage'] ?? 'সিস্টেম আপডেট চলছে।').toString(),
      enableAiCamera: j['enableAiCamera'] != false,
      enableVoiceSearch: j['enableVoiceSearch'] != false,
      enableCustomItems: j['enableCustomItems'] != false,
      enableVolumeCounter: j['enableVolumeCounter'] != false,
      latestVersion: (j['latestVersion'] ?? '2.1.0').toString(),
      apkDownloadUrl: (j['apkDownloadUrl'] ?? '').toString(),
      geminiApiKey: (j['geminiApiKey'] ?? '').toString(),
      staffList: staff.isNotEmpty
          ? staff
          : const [StaffAccount(id: 'staff-1', name: 'গোডাউন ইনচার্জ', pin: '1234')],
    );
  }
}

/// Central MDM & App Control Service synced with Web ERP (`godown_app_config` & `godown_devices`)
class AppControlService with ChangeNotifier {
  static final AppControlService _instance = AppControlService._internal();
  factory AppControlService() => _instance;
  AppControlService._internal();

  static const String currentAppVersion = '2.1.0';
  static const String _kConfigCacheKey = 'maa_godown_ctrl_cfg_v21';
  static const String _kDeviceIdKey = 'maa_godown_device_id_v21';
  static const String _kDeviceBlockedKey = 'maa_godown_device_blocked_v21';
  static const String _kActiveStaffKey = 'maa_godown_active_staff_v21';

  GodownAppConfig _config = const GodownAppConfig();
  String _deviceId = '';
  bool _isDeviceBlocked = false;
  StaffAccount? _activeStaff;

  GodownAppConfig get config => _config;
  String get deviceId => _deviceId;
  bool get isDeviceBlocked => _isDeviceBlocked;
  StaffAccount? get activeStaff => _activeStaff;

  bool get needsPinLogin => _config.requirePinLogin && _activeStaff == null;
  bool get hasUpdateAvailable =>
      _config.latestVersion.isNotEmpty &&
      _config.latestVersion != currentAppVersion &&
      _config.apkDownloadUrl.isNotEmpty;

  String get activeStaffName => _activeStaff?.name ?? 'গোডাউন ইনচার্জ';
  bool get canDoOutward => _activeStaff == null || _activeStaff!.role != 'inward';
  bool get canDoInward => _activeStaff == null || _activeStaff!.role != 'outward';

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    _deviceId = prefs.getString(_kDeviceIdKey) ?? '';
    if (_deviceId.isEmpty) {
      _deviceId = 'DEV-${const Uuid().v4().substring(0, 8).toUpperCase()}';
      await prefs.setString(_kDeviceIdKey, _deviceId);
    }

    _isDeviceBlocked = prefs.getBool(_kDeviceBlockedKey) ?? false;

    final cachedCfg = prefs.getString(_kConfigCacheKey);
    if (cachedCfg != null && cachedCfg.isNotEmpty) {
      try {
        _config = GodownAppConfig.fromJson(jsonDecode(cachedCfg) as Map<String, dynamic>);
      } catch (e) {
        debugPrint('AppControlService cache decode: $e');
      }
    }

    final cachedStaff = prefs.getString(_kActiveStaffKey);
    if (cachedStaff != null && cachedStaff.isNotEmpty) {
      try {
        _activeStaff = StaffAccount.fromJson(jsonDecode(cachedStaff) as Map<String, dynamic>);
      } catch (_) {}
    }

    notifyListeners();
    await syncWithErpCloud();
  }

  Future<bool> verifyAndLoginPin(String pin) async {
    final clean = pin.trim();
    for (final s in _config.staffList) {
      if (s.active && s.pin == clean) {
        _activeStaff = s;
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString(_kActiveStaffKey, jsonEncode(s.toJson()));
        notifyListeners();
        sendHeartbeat();
        return true;
      }
    }
    return false;
  }

  Future<void> logoutStaff() async {
    _activeStaff = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_kActiveStaffKey);
    notifyListeners();
  }

  Future<void> syncWithErpCloud() async {
    await _fetchRemoteConfig();
    await _checkDeviceBlockStatus();
    await sendHeartbeat();
  }

  Future<void> _fetchRemoteConfig() async {
    const project = DefaultFirebaseOptions.projectId;
    const apiKey = DefaultFirebaseOptions.apiKey;
    final url =
        'https://firestore.googleapis.com/v1/projects/$project/databases/(default)/documents/godown_app_config/master?key=$apiKey';

    try {
      final client = HttpClient()..connectionTimeout = const Duration(seconds: 7);
      final req = await client.getUrl(Uri.parse(url));
      final res = await req.close();
      final body = await res.transform(utf8.decoder).join();
      client.close();

      if (res.statusCode < 200 || res.statusCode >= 300) return;
      final decoded = jsonDecode(body) as Map<String, dynamic>;
      final fields = decoded['fields'] as Map<String, dynamic>? ?? {};
      final plain = _fromFirestoreFields(fields);

      _config = GodownAppConfig.fromJson(plain);
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kConfigCacheKey, jsonEncode(_config.toJson()));

      // Merge OTA Extra Parts into local PartsCatalogService
      final extraParts = plain['extraParts'] as List<dynamic>? ?? [];
      for (final raw in extraParts) {
        if (raw is Map<String, dynamic>) {
          final nameBn = (raw['nameBn'] ?? '').toString().trim();
          final unit = (raw['unit'] ?? 'পিস').toString().trim();
          if (nameBn.isNotEmpty) {
            final exists = PartsCatalogService().allParts.any(
              (p) => p.nameBn.trim().toLowerCase() == nameBn.toLowerCase(),
            );
            if (!exists) {
              await PartsCatalogService().addCustomPart(nameBn: nameBn, unit: unit);
            }
          }
        }
      }
      notifyListeners();
    } catch (e) {
      debugPrint('AppControlService remote config offline: $e');
    }
  }

  Future<void> _checkDeviceBlockStatus() async {
    if (_deviceId.isEmpty) return;
    const project = DefaultFirebaseOptions.projectId;
    const apiKey = DefaultFirebaseOptions.apiKey;
    final url =
        'https://firestore.googleapis.com/v1/projects/$project/databases/(default)/documents/godown_devices/$_deviceId?key=$apiKey';

    try {
      final client = HttpClient()..connectionTimeout = const Duration(seconds: 6);
      final req = await client.getUrl(Uri.parse(url));
      final res = await req.close();
      final body = await res.transform(utf8.decoder).join();
      client.close();

      if (res.statusCode >= 200 && res.statusCode < 300) {
        final decoded = jsonDecode(body) as Map<String, dynamic>;
        final fields = decoded['fields'] as Map<String, dynamic>? ?? {};
        final plain = _fromFirestoreFields(fields);
        _isDeviceBlocked = plain['blocked'] == true;
        final prefs = await SharedPreferences.getInstance();
        await prefs.setBool(_kDeviceBlockedKey, _isDeviceBlocked);
        notifyListeners();
      }
    } catch (_) {}
  }

  Future<void> sendHeartbeat() async {
    if (_deviceId.isEmpty) return;
    const project = DefaultFirebaseOptions.projectId;
    const apiKey = DefaultFirebaseOptions.apiKey;
    final url =
        'https://firestore.googleapis.com/v1/projects/$project/databases/(default)/documents/godown_devices/$_deviceId?updateMask.fieldPaths=deviceName&updateMask.fieldPaths=appVersion&updateMask.fieldPaths=staffName&updateMask.fieldPaths=lastSeen&key=$apiKey';

    try {
      final payload = jsonEncode({
        'fields': {
          'deviceName': {'stringValue': 'Android (${Platform.operatingSystemVersion.split(' ').first})'},
          'appVersion': {'stringValue': currentAppVersion},
          'staffName': {'stringValue': activeStaffName},
          'lastSeen': {'stringValue': DateTime.now().toIso8601String()},
        }
      });
      final client = HttpClient()..connectionTimeout = const Duration(seconds: 6);
      final req = await client.patchUrl(Uri.parse(url));
      req.headers.contentType = ContentType.json;
      req.write(payload);
      final res = await req.close();
      await res.transform(utf8.decoder).join();
      client.close();
    } catch (_) {}
  }

  static Map<String, dynamic> _fromFirestoreFields(Map<String, dynamic> fields) {
    final out = <String, dynamic>{};
    fields.forEach((k, v) {
      out[k] = _fromFirestoreVal(v);
    });
    return out;
  }

  static dynamic _fromFirestoreVal(dynamic v) {
    if (v is! Map<String, dynamic>) return v;
    if (v.containsKey('stringValue')) return v['stringValue'];
    if (v.containsKey('booleanValue')) return v['booleanValue'];
    if (v.containsKey('integerValue')) return int.tryParse(v['integerValue'].toString()) ?? 0;
    if (v.containsKey('doubleValue')) return v['doubleValue'];
    if (v.containsKey('arrayValue')) {
      final vals = (v['arrayValue'] as Map<String, dynamic>?)?['values'] as List<dynamic>? ?? [];
      return vals.map(_fromFirestoreVal).toList();
    }
    if (v.containsKey('mapValue')) {
      final mf = (v['mapValue'] as Map<String, dynamic>?)?['fields'] as Map<String, dynamic>? ?? {};
      return _fromFirestoreFields(mf);
    }
    return null;
  }
}
