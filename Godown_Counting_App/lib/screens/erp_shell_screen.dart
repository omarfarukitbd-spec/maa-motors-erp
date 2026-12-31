import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/counting_provider.dart';
import '../utils/app_colors.dart';
import 'home_dashboard_screen.dart';
import 'main_counter_screen.dart';
import 'challan_history_screen.dart';

/// Main 3-Tab ERP Navigation Shell for M/S. MAA-MOTOR'S Godown App v2.0
class ErpShellScreen extends StatefulWidget {
  const ErpShellScreen({super.key});

  @override
  State<ErpShellScreen> createState() => _ErpShellScreenState();
}

class _ErpShellScreenState extends State<ErpShellScreen> {
  int _selectedIndex = 0;

  void _openCounterWithMode(String mode) {
    final provider = context.read<CountingProvider>();
    provider.setSessionType(mode);
    setState(() {
      _selectedIndex = 1;
    });
  }

  void _switchTab(int index) {
    setState(() {
      _selectedIndex = index;
    });
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<CountingProvider>();
    final cartCount = provider.cartItems.length;

    final pages = [
      HomeDashboardScreen(
        onStartDelivery: () => _openCounterWithMode('outward'),
        onStartUnloading: () => _openCounterWithMode('inward'),
        onViewAllHistory: () => _switchTab(2),
      ),
      MainCounterScreen(
        onChallanCreated: () => _switchTab(2),
      ),
      const ChallanHistoryScreen(),
    ];

    return Scaffold(
      backgroundColor: AppColors.bgDark,
      body: IndexedStack(
        index: _selectedIndex,
        children: pages,
      ),
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(
          color: AppColors.s1Dark,
          border: Border(
            top: BorderSide(color: AppColors.s2Dark, width: 1),
          ),
        ),
        child: NavigationBar(
          height: 66,
          backgroundColor: AppColors.s1Dark,
          indicatorColor: AppColors.primary.withValues(alpha: 0.18),
          selectedIndex: _selectedIndex,
          onDestinationSelected: _switchTab,
          labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
          destinations: [
            const NavigationDestination(
              icon: Icon(Icons.dashboard_outlined, color: AppColors.muDark),
              selectedIcon: Icon(Icons.dashboard_rounded, color: AppColors.primary),
              label: 'ড্যাশবোর্ড',
            ),
            NavigationDestination(
              icon: Badge(
                isLabelVisible: cartCount > 0,
                backgroundColor: AppColors.emerald,
                label: Text(
                  '$cartCount',
                  style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800),
                ),
                child: const Icon(Icons.touch_app_outlined, color: AppColors.muDark),
              ),
              selectedIcon: Badge(
                isLabelVisible: cartCount > 0,
                backgroundColor: AppColors.emerald,
                label: Text(
                  '$cartCount',
                  style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800),
                ),
                child: const Icon(Icons.touch_app_rounded, color: AppColors.primary),
              ),
              label: 'ভয়েস কাউন্টার',
            ),
            const NavigationDestination(
              icon: Icon(Icons.receipt_long_outlined, color: AppColors.muDark),
              selectedIcon: Icon(Icons.receipt_long_rounded, color: AppColors.primary),
              label: 'চালান বুক',
            ),
          ],
        ),
      ),
    );
  }
}
