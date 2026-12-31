import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../services/app_control_service.dart';
import '../utils/app_colors.dart';

/// Remote Lock / Maintenance / Staff PIN Gate Screen (v2.1.0)
class StaffPinLockScreen extends StatefulWidget {
  const StaffPinLockScreen({super.key});

  @override
  State<StaffPinLockScreen> createState() => _StaffPinLockScreenState();
}

class _StaffPinLockScreenState extends State<StaffPinLockScreen> {
  final TextEditingController _pinCtrl = TextEditingController();
  String _errorMsg = '';
  bool _checking = false;

  Future<void> _submitPin() async {
    setState(() {
      _checking = true;
      _errorMsg = '';
    });
    final ok = await context.read<AppControlService>().verifyAndLoginPin(_pinCtrl.text);
    if (!mounted) return;
    setState(() {
      _checking = false;
      if (!ok) _errorMsg = 'ভুল স্টাফ PIN! Web ERP অ্যাডমিনের সাথে যোগাযোগ করুন।';
    });
  }

  @override
  void dispose() {
    _pinCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<AppControlService>();
    final isBlocked = ctrl.isDeviceBlocked;
    final isMaint = ctrl.config.maintenanceMode;

    return Scaffold(
      backgroundColor: AppColors.bgDark,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Container(
              constraints: const BoxConstraints(maxWidth: 380),
              padding: const EdgeInsets.all(22),
              decoration: BoxDecoration(
                color: AppColors.s1Dark,
                borderRadius: BorderRadius.circular(22),
                border: Border.all(
                  color: (isBlocked || isMaint ? AppColors.danger : AppColors.primary).withValues(alpha: 0.45),
                  width: 1.4,
                ),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 60,
                    height: 60,
                    decoration: BoxDecoration(
                      color: (isBlocked || isMaint ? AppColors.danger : AppColors.primary).withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(18),
                    ),
                    child: Icon(
                      isBlocked
                          ? Icons.block_rounded
                          : (isMaint ? Icons.engineering_rounded : Icons.lock_person_rounded),
                      color: isBlocked || isMaint ? AppColors.danger : AppColors.primary,
                      size: 32,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    isBlocked
                        ? 'ডিভাইস লক করা হয়েছে'
                        : (isMaint ? 'সিস্টেম মেইনটেন্যান্স' : 'মেসার্স মা মোটরস • স্টাফ লগইন'),
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 18,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    isBlocked
                        ? 'অ্যাডমিন Web ERP থেকে এই ডিভাইসটি (${ctrl.deviceId}) ব্লক করেছেন।'
                        : (isMaint
                            ? ctrl.config.maintenanceMessage
                            : 'আপনার ৪-ডিজিট গোডাউন স্টাফ PIN দিন'),
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: AppColors.muDark, fontSize: 12.5),
                  ),
                  const SizedBox(height: 18),
                  if (!isBlocked && !isMaint) ...[
                    TextField(
                      controller: _pinCtrl,
                      keyboardType: TextInputType.number,
                      obscureText: true,
                      maxLength: 6,
                      textAlign: TextAlign.center,
                      style: GoogleFonts.inter(
                        color: Colors.white,
                        fontSize: 22,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 6,
                      ),
                      decoration: const InputDecoration(
                        hintText: '••••',
                        counterText: '',
                      ),
                      onSubmitted: (_) => _submitPin(),
                    ),
                    if (_errorMsg.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text(
                        _errorMsg,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: AppColors.danger, fontSize: 12, fontWeight: FontWeight.w700),
                      ),
                    ],
                    const SizedBox(height: 14),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          foregroundColor: AppColors.textOnAccent,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        onPressed: _checking ? null : _submitPin,
                        icon: const Icon(Icons.login_rounded),
                        label: const Text('লগইন করুন', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
                      ),
                    ),
                  ] else ...[
                    SizedBox(
                      width: double.infinity,
                      height: 46,
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: AppColors.primary,
                          side: const BorderSide(color: AppColors.primary),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        onPressed: () => ctrl.syncWithErpCloud(),
                        icon: const Icon(Icons.refresh_rounded),
                        label: const Text('স্ট্যাটাস রিফ্রেশ করুন', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
