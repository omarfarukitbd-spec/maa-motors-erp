import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../models/challan_model.dart';
import '../providers/counting_provider.dart';
import '../services/app_control_service.dart';
import '../services/customer_directory_service.dart';
import 'package:url_launcher/url_launcher.dart';
import '../utils/app_colors.dart';
import '../utils/bangla_tools.dart';
import 'challan_view_screen.dart';

/// M/S. MAA-MOTOR'S ERP Exclusive Godown Dashboard (v2.0)
class HomeDashboardScreen extends StatelessWidget {
  final VoidCallback onStartDelivery;
  final VoidCallback onStartUnloading;
  final VoidCallback onViewAllHistory;

  const HomeDashboardScreen({
    super.key,
    required this.onStartDelivery,
    required this.onStartUnloading,
    required this.onViewAllHistory,
  });

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<CountingProvider>();
    final ctrl = context.watch<AppControlService>();
    final recent = provider.sessionHistory.take(5).toList();
    final pendingCount = provider.pendingSyncCount;

    return SafeArea(
      child: RefreshIndicator(
        color: AppColors.primary,
        backgroundColor: AppColors.s1Dark,
        onRefresh: () async {
          await provider.syncPendingNow();
          await CustomerDirectoryService().syncFromErpCloud();
          await ctrl.syncWithErpCloud();
        },
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
          children: [
            // 1. Official MAA MOTORS ERP Header Card
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [Color(0xFF0F172A), Color(0xFF172554)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: AppColors.primary.withValues(alpha: 0.35),
                  width: 1.2,
                ),
              ),
              child: Row(
                children: [
                  Container(
                    width: 48,
                    height: 48,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: AppColors.primary, width: 1.5),
                    ),
                    padding: const EdgeInsets.all(4),
                    child: Image.asset(
                      'assets/images/shop_official_logo.png',
                      fit: BoxFit.contain,
                      errorBuilder: (_, __, ___) => const Icon(
                        Icons.directions_car_rounded,
                        color: AppColors.paperBanner,
                        size: 28,
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'মেসার্স মা মোটরস',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 18,
                            fontWeight: FontWeight.w900,
                            height: 1.15,
                          ),
                        ),
                        Text(
                          "M/S. MAA-MOTOR'S • v2.1 (${ctrl.activeStaffName})",
                          style: GoogleFonts.inter(
                            color: AppColors.primary,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),
                  InkWell(
                    onTap: () async {
                      final synced = await provider.syncPendingNow();
                      if (!context.mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          backgroundColor: AppColors.s2Dark,
                          content: Text(
                            synced > 0
                                ? '$synced টি চালান ERP ক্লাউডে সিঙ্ক হয়েছে'
                                : 'সব চালান ERP ক্লাউডের সাথে সিঙ্ক আছে',
                            style: const TextStyle(color: Colors.white),
                          ),
                        ),
                      );
                    },
                    borderRadius: BorderRadius.circular(12),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: pendingCount > 0
                            ? AppColors.amber.withValues(alpha: 0.18)
                            : AppColors.emerald.withValues(alpha: 0.18),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: pendingCount > 0 ? AppColors.amber : AppColors.emerald,
                          width: 1,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            provider.isSyncing
                                ? Icons.sync_rounded
                                : (pendingCount > 0
                                    ? Icons.cloud_upload_outlined
                                    : Icons.cloud_done_rounded),
                            size: 14,
                            color: pendingCount > 0 ? AppColors.amber : AppColors.emerald,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            pendingCount > 0 ? '$pendingCount বাকি' : 'ERP সিঙ্ক',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: pendingCount > 0 ? AppColors.amber : AppColors.emerald,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 12),

            if (ctrl.hasUpdateAvailable)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: AppColors.amber.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.amber),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.system_update_rounded, color: AppColors.amber),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'নতুন ভার্সন v${ctrl.config.latestVersion} পাওয়া গেছে!',
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12.5),
                      ),
                    ),
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.amber,
                        foregroundColor: AppColors.textOnAccent,
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      ),
                      onPressed: () async {
                        final uri = Uri.tryParse(ctrl.config.apkDownloadUrl);
                        if (uri != null) {
                          await launchUrl(uri, mode: LaunchMode.externalApplication);
                        }
                      },
                      child: const Text('আপডেট', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 12)),
                    ),
                  ],
                ),
              ),

            // 2. 4 ERP KPI Cards (2x2 Grid)
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 1.95,
              children: [
                _KpiCard(
                  label: 'আজকের চালান',
                  value: '${provider.todayChallans.length}',
                  unit: 'টি',
                  accent: AppColors.primary,
                  icon: Icons.receipt_long_rounded,
                ),
                _KpiCard(
                  label: 'আজ ডেলিভারি (লোডিং)',
                  value: '${provider.todayOutwardPcs}',
                  unit: 'পিস',
                  accent: AppColors.emerald,
                  icon: Icons.local_shipping_rounded,
                ),
                _KpiCard(
                  label: 'আজ আনলোডিং (খালাস)',
                  value: '${provider.todayInwardPcs}',
                  unit: 'পিস',
                  accent: AppColors.sky,
                  icon: Icons.inventory_2_rounded,
                ),
                _KpiCard(
                  label: 'মোট সংরক্ষিত চালান',
                  value: '${provider.sessionHistory.length}',
                  unit: 'টি',
                  accent: AppColors.purple,
                  icon: Icons.folder_copy_rounded,
                ),
              ],
            ),

            const SizedBox(height: 18),

            // 3. Primary Quick Action Buttons
            const Text(
              'নতুন চালান ও ভয়েস কাউন্টিং শুরু করুন',
              style: TextStyle(
                color: AppColors.txDark,
                fontSize: 14,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: _ActionTile(
                    title: 'ডেলিভারি চালান',
                    subtitle: 'গাড়িতে মাল তোলা (লোডিং)',
                    icon: Icons.upload_rounded,
                    color: AppColors.emerald,
                    onTap: onStartDelivery,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _ActionTile(
                    title: 'আনলোডিং চালান',
                    subtitle: 'গাড়ি থেকে মাল নামানো',
                    icon: Icons.download_rounded,
                    color: AppColors.sky,
                    onTap: onStartUnloading,
                  ),
                ),
              ],
            ),

            const SizedBox(height: 20),

            // 4. Recent Challans List
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'সাম্প্রতিক চালানসমূহ',
                  style: TextStyle(
                    color: AppColors.txDark,
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                TextButton(
                  onPressed: onViewAllHistory,
                  child: const Text(
                    'সব দেখুন →',
                    style: TextStyle(
                      color: AppColors.primary,
                      fontWeight: FontWeight.w700,
                      fontSize: 12.5,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            if (recent.isEmpty)
              Container(
                padding: const EdgeInsets.all(24),
                decoration: BoxDecoration(
                  color: AppColors.s1Dark,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: AppColors.s2Dark),
                ),
                child: const Column(
                  children: [
                    Icon(Icons.receipt_long_outlined, color: AppColors.muDark, size: 36),
                    SizedBox(height: 8),
                    Text(
                      'এখনো কোনো চালান তৈরি করা হয়নি',
                      style: TextStyle(color: AppColors.muDark, fontSize: 13),
                    ),
                  ],
                ),
              )
            else
              ...recent.map((c) => _RecentChallanTile(challan: c)),
          ],
        ),
      ),
    );
  }
}

class _KpiCard extends StatelessWidget {
  final String label;
  final String value;
  final String unit;
  final Color accent;
  final IconData icon;

  const _KpiCard({
    required this.label,
    required this.value,
    required this.unit,
    required this.accent,
    required this.icon,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: AppColors.s1Dark,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: accent.withValues(alpha: 0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            children: [
              Icon(icon, size: 15, color: accent),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: AppColors.muDark,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(
                value,
                style: GoogleFonts.inter(
                  color: accent,
                  fontSize: 22,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(width: 4),
              Text(
                unit,
                style: const TextStyle(
                  color: AppColors.muDark,
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ActionTile extends StatelessWidget {
  final String title;
  final String subtitle;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;

  const _ActionTile({
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.14),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: color.withValues(alpha: 0.55), width: 1.3),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: color,
                borderRadius: BorderRadius.circular(11),
              ),
              child: Icon(icon, color: AppColors.textOnAccent, size: 22),
            ),
            const SizedBox(height: 10),
            Text(
              title,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 15,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              subtitle,
              style: const TextStyle(
                color: AppColors.muDark,
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _RecentChallanTile extends StatelessWidget {
  final ChallanDocument challan;
  const _RecentChallanTile({required this.challan});

  @override
  Widget build(BuildContext context) {
    final isInward = challan.sessionType == 'inward';
    final badgeColor = isInward ? AppColors.sky : AppColors.emerald;
    final party = challan.customerName.isNotEmpty
        ? challan.customerName
        : challan.productOwner;

    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: InkWell(
        onTap: () {
          Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => ChallanViewScreen(challan: challan),
            ),
          );
        },
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            color: AppColors.s1Dark,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppColors.s2Dark),
          ),
          child: Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: badgeColor.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(11),
                ),
                child: Icon(
                  isInward ? Icons.download_rounded : Icons.upload_rounded,
                  color: badgeColor,
                  size: 20,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          '#${challan.challanNo}',
                          style: GoogleFonts.inter(
                            color: AppColors.primary,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(width: 6),
                        Text(
                          BanglaTools.formatBanglaDate(challan.date),
                          style: const TextStyle(
                            color: AppColors.muDark,
                            fontSize: 11,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 2),
                    Text(
                      party,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    '${challan.totalPcs} পিস',
                    style: GoogleFonts.inter(
                      color: badgeColor,
                      fontSize: 14,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  Text(
                    '${challan.items.length} আইটেম',
                    style: const TextStyle(color: AppColors.muDark, fontSize: 10.5),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
