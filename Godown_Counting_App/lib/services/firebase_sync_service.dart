import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/challan_model.dart';
import '../firebase_options.dart';

/// Direct Firebase Cloud Sync Service for M/S. MAA-MOTOR'S ERP (Exclusive v2.0).
/// 1. Pushes completed godown challans directly into `godown_challans` in `maa-motors-erp`.
/// 2. Pulls real ERP customers (`customers`) for offline-first autocomplete.
/// 3. Maintains an automatic offline retry queue for patchy warehouse connectivity.
class FirebaseSyncService {
  static final FirebaseSyncService _instance = FirebaseSyncService._internal();
  factory FirebaseSyncService() => _instance;
  FirebaseSyncService._internal();

  static const String _kCloudProjectName = DefaultFirebaseOptions.projectId;
  static const String _kApiKey = DefaultFirebaseOptions.apiKey;
  static const String _kLastSyncTimestampKey = 'maa_godown_last_sync_v2';
  static const String _kPendingSyncQueueKey = 'maa_godown_pending_queue_v2';

  bool _isOnline = false;
  DateTime? _lastSyncTime;
  int _pendingCount = 0;

  bool get isOnline => _isOnline;
  DateTime? get lastSyncTime => _lastSyncTime;
  int get pendingCount => _pendingCount;
  String get cloudProjectName => _kCloudProjectName;

  Future<void> init() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final lastSyncStr = prefs.getString(_kLastSyncTimestampKey);
      if (lastSyncStr != null) {
        _lastSyncTime = DateTime.tryParse(lastSyncStr);
      }
      final queue = prefs.getStringList(_kPendingSyncQueueKey) ?? [];
      _pendingCount = queue.length;

      if (queue.isNotEmpty) {
        await syncPendingQueue();
      }
      _isOnline = true;
    } catch (e) {
      debugPrint('FirebaseSyncService init warning: $e');
      _isOnline = false;
    }
  }

  static Map<String, dynamic> _toFirestoreFields(Map<String, dynamic> data) {
    final Map<String, dynamic> fields = {};
    data.forEach((key, value) {
      final converted = _toFirestoreValue(value);
      if (converted != null) {
        fields[key] = converted;
      }
    });
    return {'fields': fields};
  }

  static dynamic _toFirestoreValue(dynamic value) {
    if (value == null) return {'nullValue': null};
    if (value is String) return {'stringValue': value};
    if (value is int) return {'integerValue': value.toString()};
    if (value is double) return {'doubleValue': value};
    if (value is bool) return {'booleanValue': value};
    if (value is DateTime) return {'timestampValue': value.toUtc().toIso8601String()};
    if (value is List) {
      final List<dynamic> listValues = [];
      for (final item in value) {
        final conv = _toFirestoreValue(item);
        if (conv != null) listValues.add(conv);
      }
      return {'arrayValue': {'values': listValues}};
    }
    if (value is Map<String, dynamic>) {
      final Map<String, dynamic> mapFields = {};
      value.forEach((k, v) {
        final conv = _toFirestoreValue(v);
        if (conv != null) mapFields[k] = conv;
      });
      return {'mapValue': {'fields': mapFields}};
    }
    return {'stringValue': value.toString()};
  }

  /// Sync Completed Challan to M/S. MAA-MOTOR'S ERP Firestore
  Future<bool> backupChallanToCloud(ChallanDocument challan) async {
    final rawJson = challan.toJson();
    rawJson['tenant_id'] = 'MAA-MOTORS-ERP';
    rawJson['app_version'] = '2.0.0';
    rawJson['synced_at'] = DateTime.now().toIso8601String();
    rawJson['erp_project'] = _kCloudProjectName;

    final documentId = challan.id.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '_');
    final url =
        'https://firestore.googleapis.com/v1/projects/$_kCloudProjectName/databases/(default)/documents/godown_challans/$documentId?key=$_kApiKey';

    try {
      final payload = jsonEncode(_toFirestoreFields(rawJson));
      final client = HttpClient()..connectionTimeout = const Duration(seconds: 8);
      final request = await client.patchUrl(Uri.parse(url));
      request.headers.contentType = ContentType.json;
      request.write(payload);

      final response = await request.close();
      await response.transform(utf8.decoder).join();
      client.close();

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final prefs = await SharedPreferences.getInstance();
        _lastSyncTime = DateTime.now();
        await prefs.setString(_kLastSyncTimestampKey, _lastSyncTime!.toIso8601String());
        _isOnline = true;
        return true;
      } else {
        await _enqueuePendingChallan(rawJson);
        return false;
      }
    } catch (e) {
      debugPrint('Challan cloud sync offline/error: $e');
      _isOnline = false;
      await _enqueuePendingChallan(rawJson);
      return false;
    }
  }

  Future<void> _enqueuePendingChallan(Map<String, dynamic> rawJson) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final queue = prefs.getStringList(_kPendingSyncQueueKey) ?? [];
      final docId = (rawJson['id'] ?? '').toString();
      queue.removeWhere((item) {
        try {
          final parsed = jsonDecode(item) as Map<String, dynamic>;
          return parsed['id'] == docId;
        } catch (_) {
          return false;
        }
      });
      queue.add(jsonEncode(rawJson));
      await prefs.setStringList(_kPendingSyncQueueKey, queue);
      _pendingCount = queue.length;
    } catch (e) {
      debugPrint('Pending queue write error: $e');
    }
  }

  Future<int> syncPendingQueue() async {
    final prefs = await SharedPreferences.getInstance();
    final queue = prefs.getStringList(_kPendingSyncQueueKey) ?? [];
    if (queue.isEmpty) {
      _pendingCount = 0;
      return 0;
    }

    int synced = 0;
    final remaining = <String>[];

    for (final rawStr in queue) {
      try {
        final rawJson = jsonDecode(rawStr) as Map<String, dynamic>;
        final docId = (rawJson['id'] ?? DateTime.now().millisecondsSinceEpoch.toString())
            .toString()
            .replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '_');
        final url =
            'https://firestore.googleapis.com/v1/projects/$_kCloudProjectName/databases/(default)/documents/godown_challans/$docId?key=$_kApiKey';

        final payload = jsonEncode(_toFirestoreFields(rawJson));
        final client = HttpClient()..connectionTimeout = const Duration(seconds: 8);
        final request = await client.patchUrl(Uri.parse(url));
        request.headers.contentType = ContentType.json;
        request.write(payload);

        final response = await request.close();
        await response.transform(utf8.decoder).join();
        client.close();

        if (response.statusCode >= 200 && response.statusCode < 300) {
          synced++;
        } else {
          remaining.add(rawStr);
        }
      } catch (e) {
        debugPrint('Pending queue retry error: $e');
        remaining.add(rawStr);
      }
    }

    await prefs.setStringList(_kPendingSyncQueueKey, remaining);
    _pendingCount = remaining.length;
    if (synced > 0) {
      _lastSyncTime = DateTime.now();
      await prefs.setString(_kLastSyncTimestampKey, _lastSyncTime!.toIso8601String());
      _isOnline = true;
    }
    return synced;
  }

  /// Fetch real customers from `maa-motors-erp` Firestore `customers` collection
  Future<List<Map<String, String>>> fetchErpCustomers() async {
    final url =
        'https://firestore.googleapis.com/v1/projects/$_kCloudProjectName/databases/(default)/documents/customers?pageSize=250&key=$_kApiKey';
    try {
      final client = HttpClient()..connectionTimeout = const Duration(seconds: 8);
      final request = await client.getUrl(Uri.parse(url));
      final response = await request.close();
      final body = await response.transform(utf8.decoder).join();
      client.close();

      if (response.statusCode < 200 || response.statusCode >= 300) return [];
      final decoded = jsonDecode(body) as Map<String, dynamic>;
      final docs = decoded['documents'] as List<dynamic>? ?? [];

      final results = <Map<String, String>>[];
      for (final d in docs) {
        final fields = (d as Map<String, dynamic>)['fields'] as Map<String, dynamic>? ?? {};
        final name = _readStr(fields, 'name').trim();
        if (name.isEmpty) continue;
        results.add({
          'name': name,
          'phone': _readStr(fields, 'phone').trim(),
          'address': _readStr(fields, 'address').trim(),
          'accountNo': _readStr(fields, 'accountNo').trim(),
        });
      }
      _isOnline = true;
      return results;
    } catch (e) {
      debugPrint('fetchErpCustomers offline/error: $e');
      return [];
    }
  }

  static String _readStr(Map<String, dynamic> fields, String key) {
    final val = fields[key];
    if (val is Map<String, dynamic>) {
      return (val['stringValue'] ?? val['integerValue'] ?? '').toString();
    }
    return '';
  }
}
