import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/counting_provider.dart';
import '../services/app_control_service.dart';
import '../services/customer_directory_service.dart';
import '../utils/app_colors.dart';

/// M/S. MAA-MOTOR'S ERP Challan Finalize Modal Sheet
/// Supports live ERP Customer Autocomplete + Vehicle/Driver/Seal metadata.
class ChallanFinalizeSheet extends StatefulWidget {
  const ChallanFinalizeSheet({super.key});

  @override
  State<ChallanFinalizeSheet> createState() => _ChallanFinalizeSheetState();
}

class _ChallanFinalizeSheetState extends State<ChallanFinalizeSheet> {
  final _customerCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _addressCtrl = TextEditingController();
  final _vehicleCtrl = TextEditingController();
  final _driverCtrl = TextEditingController();
  final _driverPhoneCtrl = TextEditingController();
  final _sealCtrl = TextEditingController();
  final _staffCtrl = TextEditingController(text: AppControlService().activeStaffName);

  List<CustomerEntry> _suggestions = [];
  bool _isSaving = false;

  @override
  void initState() {
    super.initState();
    CustomerDirectoryService().init();
  }

  void _onCustomerChanged(String query) {
    setState(() {
      _suggestions = query.trim().isEmpty
          ? []
          : CustomerDirectoryService().search(query).take(5).toList();
    });
  }

  void _selectCustomer(CustomerEntry c) {
    setState(() {
      _customerCtrl.text = c.name;
      if (c.phone.isNotEmpty) _phoneCtrl.text = c.phone;
      if (c.address.isNotEmpty) _addressCtrl.text = c.address;
      if (c.vehicleNo.isNotEmpty) _vehicleCtrl.text = c.vehicleNo;
      if (c.driverName.isNotEmpty) _driverCtrl.text = c.driverName;
      if (c.driverMobile.isNotEmpty) _driverPhoneCtrl.text = c.driverMobile;
      _suggestions = [];
    });
  }

  Future<void> _saveChallan() async {
    if (_isSaving) return;
    setState(() => _isSaving = true);

    try {
      final custName = _customerCtrl.text.trim();
      if (custName.isNotEmpty) {
        await CustomerDirectoryService().addCustomer(
          CustomerEntry(
            name: custName,
            phone: _phoneCtrl.text.trim(),
            address: _addressCtrl.text.trim(),
            vehicleNo: _vehicleCtrl.text.trim(),
            driverName: _driverCtrl.text.trim(),
            driverMobile: _driverPhoneCtrl.text.trim(),
          ),
        );
      }

      if (!mounted) return;
      final doc = await context.read<CountingProvider>().finalizeAndSaveChallan(
            customerName: custName,
            customerPhone: _phoneCtrl.text.trim(),
            customerAddress: _addressCtrl.text.trim(),
            vehicleNo: _vehicleCtrl.text.trim(),
            driverName: _driverCtrl.text.trim(),
            driverMobile: _driverPhoneCtrl.text.trim(),
            sealNo: _sealCtrl.text.trim(),
            staffName: _staffCtrl.text.trim(),
          );

      if (!mounted) return;
      Navigator.pop(context, doc);
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  @override
  void dispose() {
    _customerCtrl.dispose();
    _phoneCtrl.dispose();
    _addressCtrl.dispose();
    _vehicleCtrl.dispose();
    _driverCtrl.dispose();
    _driverPhoneCtrl.dispose();
    _sealCtrl.dispose();
    _staffCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final prov = context.watch<CountingProvider>();
    final isInward = prov.sessionType == 'inward';
    final accent = isInward ? AppColors.sky : AppColors.emerald;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        decoration: BoxDecoration(
          color: AppColors.s1Dark,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
          border: Border(top: BorderSide(color: accent, width: 1.5)),
        ),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isInward ? 'আনলোডিং চালান চূড়ান্ত করুন' : 'ডেলিভারি চালান চূড়ান্ত করুন',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      Text(
                        '${prov.cartItems.length} টি আইটেম • সর্বমোট ${prov.cartTotalPcs} পিস',
                        style: TextStyle(color: accent, fontSize: 12, fontWeight: FontWeight.w700),
                      ),
                    ],
                  ),
                  IconButton(
                    icon: const Icon(Icons.close_rounded, color: AppColors.muDark),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
              const Divider(color: AppColors.s2Dark),
              const SizedBox(height: 6),

              // Customer Autocomplete Field
              TextField(
                controller: _customerCtrl,
                onChanged: _onCustomerChanged,
                decoration: InputDecoration(
                  labelText: isInward ? 'মাল প্রেরণকারী / উৎস' : 'পার্টি / কাস্টমার নাম (ERP সার্চ)',
                  prefixIcon: const Icon(Icons.person_search_rounded, color: AppColors.primary, size: 20),
                ),
              ),
              if (_suggestions.isNotEmpty)
                Container(
                  margin: const EdgeInsets.only(top: 4),
                  decoration: BoxDecoration(
                    color: AppColors.bgDark,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.primary.withValues(alpha: 0.4)),
                  ),
                  child: Column(
                    children: _suggestions.map((c) {
                      return ListTile(
                        dense: true,
                        title: Text(c.name, style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w700)),
                        subtitle: Text(
                          '${c.phone} ${c.address}'.trim(),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: AppColors.muDark, fontSize: 11),
                        ),
                        onTap: () => _selectCustomer(c),
                      );
                    }).toList(),
                  ),
                ),
              const SizedBox(height: 10),

              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _phoneCtrl,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(
                        labelText: 'পার্টির মোবাইল',
                        prefixIcon: Icon(Icons.phone_outlined, size: 18),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _vehicleCtrl,
                      decoration: const InputDecoration(
                        labelText: 'গাড়ির নম্বর',
                        prefixIcon: Icon(Icons.local_shipping_outlined, size: 18),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),

              TextField(
                controller: _addressCtrl,
                decoration: const InputDecoration(
                  labelText: 'ডেলিভারি ঠিকানা / গন্তব্য',
                  prefixIcon: Icon(Icons.location_on_outlined, size: 18),
                ),
              ),
              const SizedBox(height: 10),

              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _driverCtrl,
                      decoration: const InputDecoration(
                        labelText: 'ড্রাইভারের নাম',
                        prefixIcon: Icon(Icons.badge_outlined, size: 18),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _driverPhoneCtrl,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(
                        labelText: 'ড্রাইভার মোবাইল',
                        prefixIcon: Icon(Icons.call_outlined, size: 18),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),

              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _sealCtrl,
                      decoration: const InputDecoration(
                        labelText: 'সিল নং (ঐচ্ছিক)',
                        prefixIcon: Icon(Icons.lock_outline_rounded, size: 18),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _staffCtrl,
                      decoration: const InputDecoration(
                        labelText: 'কাউন্টার কর্মী',
                        prefixIcon: Icon(Icons.engineering_outlined, size: 18),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),

              SizedBox(
                width: double.infinity,
                height: 50,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: accent,
                    foregroundColor: AppColors.textOnAccent,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  onPressed: _isSaving ? null : _saveChallan,
                  icon: _isSaving
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.textOnAccent),
                        )
                      : const Icon(Icons.check_circle_rounded),
                  label: Text(
                    _isSaving ? 'সেভ ও সিঙ্ক হচ্ছে...' : 'চালান সেভ ও প্রিভিউ দেখুন',
                    style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
