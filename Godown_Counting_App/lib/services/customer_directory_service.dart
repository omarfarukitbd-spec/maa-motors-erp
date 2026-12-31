import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'firebase_sync_service.dart';

class CustomerEntry {
  final String name;
  final String phone;
  final String address;
  final String accountNo;
  final String vehicleNo;
  final String driverName;
  final String driverMobile;

  const CustomerEntry({
    required this.name,
    this.phone = '',
    this.address = '',
    this.accountNo = '',
    this.vehicleNo = '',
    this.driverName = '',
    this.driverMobile = '',
  });

  Map<String, dynamic> toJson() => {
        'name': name,
        'phone': phone,
        'address': address,
        'accountNo': accountNo,
        'vehicleNo': vehicleNo,
        'driverName': driverName,
        'driverMobile': driverMobile,
      };

  factory CustomerEntry.fromJson(Map<String, dynamic> json) => CustomerEntry(
        name: json['name'] ?? '',
        phone: json['phone'] ?? '',
        address: json['address'] ?? '',
        accountNo: json['accountNo'] ?? '',
        vehicleNo: json['vehicleNo'] ?? '',
        driverName: json['driverName'] ?? '',
        driverMobile: json['driverMobile'] ?? '',
      );
}

class CustomerDirectoryService {
  static final CustomerDirectoryService _instance =
      CustomerDirectoryService._internal();
  factory CustomerDirectoryService() => _instance;
  CustomerDirectoryService._internal();

  static const String _kCachedCustomersKey = 'maa_motors_erp_customers_v2';

  static const List<CustomerEntry> defaultMaaCustomers = [
    CustomerEntry(
      name: 'মেসার্স মা মোটরস প্রধান শো-রুম',
      phone: '01819-397669',
      address: 'দোকান নং-২২, রহমান টাওয়ার, ১ নং রেল গেইট, মুরাদপুর, চট্টগ্রাম',
      accountNo: 'SHOWROOM',
    ),
    CustomerEntry(
      name: 'ক্যাশ সেইল (শোরুম)',
      phone: '01815-707934',
      address: 'মুরাদপুর, চট্টগ্রাম',
      accountNo: '000002',
    ),
  ];

  List<CustomerEntry> _customers = [];
  bool _isLoaded = false;

  Future<void> init() async {
    if (_isLoaded) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_kCachedCustomersKey);
      if (raw != null && raw.isNotEmpty) {
        final List decoded = jsonDecode(raw);
        _customers = decoded.map((e) => CustomerEntry.fromJson(e)).toList();
      } else {
        _customers = List.from(defaultMaaCustomers);
        await saveCustomers();
      }
    } catch (e) {
      debugPrint('CustomerDirectoryService init fallback: $e');
      _customers = List.from(defaultMaaCustomers);
    }
    _isLoaded = true;
    // Background refresh from MAA MOTORS ERP Firestore
    syncFromErpCloud();
  }

  /// Merge real customers from MAA MOTORS ERP Firestore into local offline cache
  Future<int> syncFromErpCloud() async {
    try {
      final cloudList = await FirebaseSyncService().fetchErpCustomers();
      if (cloudList.isEmpty) return 0;

      int addedOrUpdated = 0;
      for (final item in cloudList) {
        final name = (item['name'] ?? '').trim();
        if (name.isEmpty) continue;
        final idx = _customers.indexWhere(
          (c) => c.name.trim().toLowerCase() == name.toLowerCase(),
        );
        if (idx == -1) {
          _customers.add(CustomerEntry(
            name: name,
            phone: item['phone'] ?? '',
            address: item['address'] ?? '',
            accountNo: item['accountNo'] ?? '',
          ));
          addedOrUpdated++;
        } else {
          final existing = _customers[idx];
          _customers[idx] = CustomerEntry(
            name: existing.name,
            phone: (item['phone'] ?? '').isNotEmpty ? item['phone']! : existing.phone,
            address: (item['address'] ?? '').isNotEmpty ? item['address']! : existing.address,
            accountNo: (item['accountNo'] ?? '').isNotEmpty ? item['accountNo']! : existing.accountNo,
            vehicleNo: existing.vehicleNo,
            driverName: existing.driverName,
            driverMobile: existing.driverMobile,
          );
          addedOrUpdated++;
        }
      }
      await saveCustomers();
      return addedOrUpdated;
    } catch (e) {
      debugPrint('syncFromErpCloud error: $e');
      return 0;
    }
  }

  Future<void> saveCustomers() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = jsonEncode(_customers.map((c) => c.toJson()).toList());
      await prefs.setString(_kCachedCustomersKey, raw);
    } catch (e) {
      debugPrint('CustomerDirectoryService save error: $e');
    }
  }

  Future<List<CustomerEntry>> getAllCustomers() async {
    await init();
    return List.unmodifiable(_customers);
  }

  List<CustomerEntry> search(String query) {
    if (query.trim().isEmpty) return _customers;
    final q = query.trim().toLowerCase();
    return _customers.where((c) {
      return c.name.toLowerCase().contains(q) ||
          c.phone.toLowerCase().contains(q) ||
          c.address.toLowerCase().contains(q) ||
          c.accountNo.toLowerCase().contains(q) ||
          c.vehicleNo.toLowerCase().contains(q);
    }).toList();
  }

  Future<void> addCustomer(CustomerEntry customer) async {
    if (customer.name.trim().isEmpty) return;
    final idx = _customers.indexWhere(
      (c) => c.name.trim().toLowerCase() == customer.name.trim().toLowerCase(),
    );
    if (idx != -1) {
      _customers[idx] = customer;
    } else {
      _customers.insert(0, customer);
    }
    await saveCustomers();
  }
}
