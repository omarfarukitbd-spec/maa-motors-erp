import 'package:flutter/foundation.dart';
import '../models/part_item_model.dart';
import '../models/challan_model.dart';
import '../services/offline_storage_service.dart';
import '../services/category_classifier.dart';
import '../services/firebase_sync_service.dart';
import '../utils/bangla_tools.dart';

class CountingProvider with ChangeNotifier {
  List<PartItem> _catalog = [];
  bool _isLoading = true;
  bool _isSyncing = false;

  /// Active session mode: 'outward' (ডেলিভারি/লোডিং) or 'inward' (আনলোডিং/খালাস)
  String sessionType = 'outward';

  /// Live cart items ready to become a Challan
  final List<ChallanItem> _cartItems = [];

  /// Saved Challan history (offline + synced)
  List<ChallanDocument> _sessionHistory = [];

  List<PartItem> get catalog => _catalog;
  bool get isLoading => _isLoading;
  bool get isSyncing => _isSyncing;
  List<ChallanItem> get cartItems => List.unmodifiable(_cartItems);
  List<ChallanDocument> get sessionHistory => List.unmodifiable(_sessionHistory);

  int get cartTotalPcs => _cartItems.fold(0, (sum, i) => sum + i.quantity);
  int get pendingSyncCount => FirebaseSyncService().pendingCount;

  // Today's ERP Dashboard Metrics
  List<ChallanDocument> get todayChallans {
    final now = DateTime.now();
    return _sessionHistory.where((c) {
      return c.date.year == now.year &&
          c.date.month == now.month &&
          c.date.day == now.day;
    }).toList();
  }

  int get todayOutwardPcs => todayChallans
      .where((c) => c.sessionType == 'outward')
      .fold(0, (sum, c) => sum + c.totalPcs);

  int get todayInwardPcs => todayChallans
      .where((c) => c.sessionType == 'inward')
      .fold(0, (sum, c) => sum + c.totalPcs);

  Future<void> initialize() async {
    _isLoading = true;
    notifyListeners();

    _catalog = await OfflineStorageService.loadEmbeddedCatalog();
    _sessionHistory = await OfflineStorageService.getAllChallans();

    // Crash recovery: restore unsaved live cart draft if any
    final draft = await OfflineStorageService.getLiveSessionDraft();
    if (draft != null) {
      final mode = draft['mode'] as String?;
      if (mode == 'inward' || mode == 'outward') {
        sessionType = mode!;
      }
      final rawItems = draft['items'] as List<dynamic>? ?? [];
      _cartItems.clear();
      for (final raw in rawItems) {
        if (raw is Map<String, dynamic>) {
          final item = ChallanItem.fromJson(raw);
          if (item.quantity > 0) _cartItems.add(item);
        }
      }
    }

    _isLoading = false;
    notifyListeners();
  }

  void setSessionType(String mode) {
    if (mode != 'inward' && mode != 'outward') return;
    sessionType = mode;
    _persistDraft();
    notifyListeners();
  }

  void addOrMergeCartItem(ChallanItem item) {
    if (item.quantity <= 0) return;
    final idx = _cartItems.indexWhere(
      (e) => e.partNameBn.trim().toLowerCase() == item.partNameBn.trim().toLowerCase(),
    );
    if (idx != -1) {
      _cartItems[idx].quantity += item.quantity;
    } else {
      _cartItems.add(item);
    }
    _persistDraft();
    notifyListeners();
  }

  void updateCartItemQty(int index, int newQty) {
    if (index < 0 || index >= _cartItems.length) return;
    if (newQty <= 0) {
      _cartItems.removeAt(index);
    } else {
      _cartItems[index].quantity = newQty;
    }
    _persistDraft();
    notifyListeners();
  }

  void removeCartItem(int index) {
    if (index < 0 || index >= _cartItems.length) return;
    _cartItems.removeAt(index);
    _persistDraft();
    notifyListeners();
  }

  Future<void> clearCart() async {
    _cartItems.clear();
    await OfflineStorageService.clearLiveSessionDraft();
    notifyListeners();
  }

  void _persistDraft() {
    OfflineStorageService.saveLiveSessionDraft(
      sessionType,
      _cartItems.map((e) => e.toJson()).toList(),
    );
  }

  /// Build category roll-up summaries for ERP Challan PDF
  List<ChallanCategorySummary> buildCategorySummaries(List<ChallanItem> items) {
    final Map<String, List<ChallanItem>> grouped = {};
    for (final it in items) {
      final grp = it.rootGroup.isNotEmpty
          ? it.rootGroup
          : CategoryClassifier.detectRootGroup(it.partNameBn);
      grouped.putIfAbsent(grp, () => []).add(it);
    }

    final summaries = <ChallanCategorySummary>[];
    grouped.forEach((groupName, list) {
      final totalQty = list.fold<int>(0, (s, i) => s + i.quantity);
      final breakdown = list.map((i) => '${i.partNameBn} (${i.quantity})').join(', ');
      summaries.add(ChallanCategorySummary(
        rootGroup: groupName,
        totalQuantity: totalQty,
        unit: CategoryClassifier.getUnitForGroup(groupName),
        distinctModelsCount: list.length,
        modelsBreakdown: breakdown,
      ));
    });

    summaries.sort((a, b) => b.totalQuantity.compareTo(a.totalQuantity));
    return summaries;
  }

  /// Finalize active cart into an official M/S. MAA-MOTOR'S Challan & sync to ERP Firestore
  Future<ChallanDocument> finalizeAndSaveChallan({
    required String customerName,
    required String customerPhone,
    required String customerAddress,
    required String vehicleNo,
    required String driverName,
    required String driverMobile,
    required String sealNo,
    required String staffName,
  }) async {
    final now = DateTime.now();
    final serialNo = await OfflineStorageService.getNextDeviceSerial();
    final paddedSerial = serialNo.toString().padLeft(4, '0');
    final prefix = sessionType == 'inward' ? 'MM-IN' : 'MM-DL';
    final challanNo = '$prefix-$paddedSerial';
    final itemsSnapshot = _cartItems
        .map((e) => ChallanItem(
              partId: e.partId,
              partNameBn: e.partNameBn,
              rootGroup: e.rootGroup,
              quantity: e.quantity,
              unit: e.unit,
              remarks: e.remarks,
            ))
        .toList();

    final totalPcs = itemsSnapshot.fold<int>(0, (sum, i) => sum + i.quantity);
    final verificationCode = BanglaTools.generateVerificationCode(
      challanNo,
      0,
      itemsSnapshot,
    );

    final doc = ChallanDocument(
      id: 'CHLN-${now.millisecondsSinceEpoch}',
      challanNo: challanNo,
      devicePrefix: prefix,
      deviceSerialNo: serialNo,
      sessionType: sessionType,
      countedByUserId: 'MAA-GODOWN-01',
      countedByUserName: staffName.trim().isNotEmpty ? staffName.trim() : 'গোডাউন ইনচার্জ',
      productOwner: 'মেসার্স মা মোটরস',
      destinationFor: customerAddress.trim().isNotEmpty
          ? customerAddress.trim()
          : 'মুরাদপুর, চট্টগ্রাম',
      customerName: customerName.trim().isNotEmpty
          ? customerName.trim()
          : 'মেসার্স মা মোটরস শোরুম',
      customerAddress: customerAddress.trim(),
      customerPhone: customerPhone.trim(),
      vehicleNo: vehicleNo.trim().isNotEmpty ? vehicleNo.trim() : '—',
      driverName: driverName.trim().isNotEmpty ? driverName.trim() : '—',
      driverMobile: driverMobile.trim(),
      sealNo: sealNo.trim(),
      gatePassNo: 'GP-$paddedSerial',
      godownLocation: 'গোডাউন-১, মুরাদপুর, চট্টগ্রাম',
      date: now,
      items: itemsSnapshot,
      categorySummaries: buildCategorySummaries(itemsSnapshot),
      totalPcs: totalPcs,
      isLocked: true,
      revisionNumber: 0,
      verificationCode: verificationCode,
    );

    _sessionHistory.insert(0, doc);
    _cartItems.clear();
    await OfflineStorageService.saveChallan(doc);
    await OfflineStorageService.clearLiveSessionDraft();
    notifyListeners();

    // Background cloud sync to MAA MOTORS ERP Firestore
    FirebaseSyncService().backupChallanToCloud(doc).then((_) {
      notifyListeners();
    });

    return doc;
  }

  /// Manually trigger pending queue sync to MAA MOTORS ERP Firestore
  Future<int> syncPendingNow() async {
    _isSyncing = true;
    notifyListeners();
    final synced = await FirebaseSyncService().syncPendingQueue();
    _isSyncing = false;
    notifyListeners();
    return synced;
  }
}
