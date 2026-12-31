import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../providers/counting_provider.dart';
import '../utils/app_colors.dart';
import '../utils/bangla_tools.dart';
import 'challan_view_screen.dart';

/// M/S. MAA-MOTOR'S ERP v2.0 — Challan History Book
class ChallanHistoryScreen extends StatefulWidget {
  const ChallanHistoryScreen({super.key});

  @override
  State<ChallanHistoryScreen> createState() => _ChallanHistoryScreenState();
}

class _ChallanHistoryScreenState extends State<ChallanHistoryScreen> {
  final TextEditingController _searchCtrl = TextEditingController();
  String _filterType = 'all'; // 'all' | 'outward' | 'inward'

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<CountingProvider>();
    final query = _searchCtrl.text.trim().toLowerCase();

    final filtered = provider.sessionHistory.where((c) {
      if (_filterType != 'all' && c.sessionType != _filterType) return false;
      if (query.isEmpty) return true;
      return c.challanNo.toLowerCase().contains(query) ||
          c.customerName.toLowerCase().contains(query) ||
          c.vehicleNo.toLowerCase().contains(query) ||
          c.driverName.toLowerCase().contains(query);
    }).toList();

    return SafeArea(
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'চালান রেজিস্টার বুক',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 18,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    Text(
                      'মেসার্স মা মোটরস • গোডাউন-১',
                      style: TextStyle(color: AppColors.primary, fontSize: 11.5, fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(
                    color: AppColors.s1Dark,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppColors.s2Dark),
                  ),
                  child: Text(
                    'মোট ${filtered.length} টি',
                    style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.w800, fontSize: 12),
                  ),
                ),
              ],
            ),
          ),

          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: TextField(
              controller: _searchCtrl,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                hintText: 'চালান নং, পার্টি নাম বা গাড়ি নম্বর খুঁজুন...',
                prefixIcon: Icon(Icons.search_rounded, color: AppColors.primary),
              ),
            ),
          ),

          const SizedBox(height: 8),

          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(
              children: [
                _FilterChipBtn(
                  label: 'সব চালান',
                  selected: _filterType == 'all',
                  color: AppColors.primary,
                  onTap: () => setState(() => _filterType = 'all'),
                ),
                const SizedBox(width: 6),
                _FilterChipBtn(
                  label: 'ডেলিভারি',
                  selected: _filterType == 'outward',
                  color: AppColors.emerald,
                  onTap: () => setState(() => _filterType = 'outward'),
                ),
                const SizedBox(width: 6),
                _FilterChipBtn(
                  label: 'আনলোডিং',
                  selected: _filterType == 'inward',
                  color: AppColors.sky,
                  onTap: () => setState(() => _filterType = 'inward'),
                ),
              ],
            ),
          ),

          const SizedBox(height: 10),

          Expanded(
            child: filtered.isEmpty
                ? const Center(
                    child: Text(
                      'কোনো চালান পাওয়া যায়নি',
                      style: TextStyle(color: AppColors.muDark, fontSize: 13.5),
                    ),
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 2, 16, 20),
                    itemCount: filtered.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 8),
                    itemBuilder: (_, idx) {
                      final c = filtered[idx];
                      final isInward = c.sessionType == 'inward';
                      final color = isInward ? AppColors.sky : AppColors.emerald;
                      final party = c.customerName.isNotEmpty ? c.customerName : c.productOwner;

                      return InkWell(
                        onTap: () {
                          Navigator.push(
                            context,
                            MaterialPageRoute(builder: (_) => ChallanViewScreen(challan: c)),
                          );
                        },
                        borderRadius: BorderRadius.circular(14),
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: AppColors.s1Dark,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: AppColors.s2Dark),
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 42,
                                height: 42,
                                decoration: BoxDecoration(
                                  color: color.withValues(alpha: 0.16),
                                  borderRadius: BorderRadius.circular(11),
                                ),
                                child: Icon(
                                  isInward ? Icons.download_rounded : Icons.upload_rounded,
                                  color: color,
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
                                          '#${c.challanNo}',
                                          style: GoogleFonts.inter(
                                            color: AppColors.primary,
                                            fontWeight: FontWeight.w900,
                                            fontSize: 13,
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Text(
                                          BanglaTools.formatBanglaDate(c.date),
                                          style: const TextStyle(color: AppColors.muDark, fontSize: 11),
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
                                        fontWeight: FontWeight.w700,
                                        fontSize: 14,
                                      ),
                                    ),
                                    if (c.vehicleNo.isNotEmpty && c.vehicleNo != '—')
                                      Text(
                                        'গাড়ি: ${c.vehicleNo}',
                                        style: const TextStyle(color: AppColors.muDark, fontSize: 11),
                                      ),
                                  ],
                                ),
                              ),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(
                                    '${c.totalPcs} পিস',
                                    style: GoogleFonts.inter(
                                      color: color,
                                      fontWeight: FontWeight.w900,
                                      fontSize: 14.5,
                                    ),
                                  ),
                                  Text(
                                    '${c.items.length} আইটেম',
                                    style: const TextStyle(color: AppColors.muDark, fontSize: 11),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _FilterChipBtn extends StatelessWidget {
  final String label;
  final bool selected;
  final Color color;
  final VoidCallback onTap;

  const _FilterChipBtn({
    required this.label,
    required this.selected,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: selected ? color : AppColors.s1Dark,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: selected ? color : AppColors.s2Dark),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: selected ? AppColors.textOnAccent : AppColors.muDark,
            fontWeight: FontWeight.w800,
            fontSize: 12,
          ),
        ),
      ),
    );
  }
}
