import 'package:flutter/material.dart';
import '../models/part_item_model.dart';
import '../services/parts_catalog_service.dart';
import '../utils/app_colors.dart';

/// M/S. MAA-MOTOR'S ERP Dark Navy 609-Item Instant Search Sheet
class PartSearchOverlay extends StatefulWidget {
  const PartSearchOverlay({super.key});

  @override
  State<PartSearchOverlay> createState() => _PartSearchOverlayState();
}

class _PartSearchOverlayState extends State<PartSearchOverlay> {
  final TextEditingController _searchCtrl = TextEditingController();
  final PartsCatalogService _catalog = PartsCatalogService();
  String _selectedCat = 'সব';
  List<PartItem> _results = [];

  @override
  void initState() {
    super.initState();
    _runSearch();
  }

  void _runSearch() {
    setState(() {
      _results = _catalog.search(_searchCtrl.text, categoryFilter: _selectedCat);
    });
  }

  Future<void> _addCustomPart() async {
    final name = _searchCtrl.text.trim();
    if (name.isEmpty) return;
    final created = await _catalog.addCustomPart(nameBn: name);
    if (!mounted) return;
    Navigator.pop(context, created);
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return DraggableScrollableSheet(
      initialChildSize: 0.85,
      maxChildSize: 0.95,
      minChildSize: 0.5,
      builder: (_, scrollCtrl) {
        return Container(
          decoration: const BoxDecoration(
            color: AppColors.s1Dark,
            borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
            border: Border(top: BorderSide(color: AppColors.primary, width: 1.2)),
          ),
          child: Column(
            children: [
              const SizedBox(height: 10),
              Container(
                width: 42,
                height: 4,
                decoration: BoxDecoration(
                  color: AppColors.lineDark,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                child: TextField(
                  controller: _searchCtrl,
                  autofocus: true,
                  onChanged: (_) => _runSearch(),
                  style: const TextStyle(color: Colors.white, fontSize: 14),
                  decoration: InputDecoration(
                    hintText: 'পার্টস খুঁজুন (যেমন: এক্সিও হাবস, কার্টিজ, ইঞ্জিন)...',
                    prefixIcon: const Icon(Icons.search_rounded, color: AppColors.primary),
                    suffixIcon: _searchCtrl.text.isNotEmpty
                        ? IconButton(
                            icon: const Icon(Icons.clear, color: AppColors.muDark),
                            onPressed: () {
                              _searchCtrl.clear();
                              _runSearch();
                            },
                          )
                        : null,
                  ),
                ),
              ),
              SizedBox(
                height: 36,
                child: ListView.separated(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  scrollDirection: Axis.horizontal,
                  itemCount: PartsCatalogService.filterCategories.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 6),
                  itemBuilder: (_, idx) {
                    final cat = PartsCatalogService.filterCategories[idx];
                    final active = _selectedCat == cat;
                    return ChoiceChip(
                      label: Text(cat),
                      selected: active,
                      selectedColor: AppColors.primary,
                      backgroundColor: AppColors.bgDark,
                      labelStyle: TextStyle(
                        color: active ? AppColors.textOnAccent : AppColors.muDark,
                        fontWeight: FontWeight.w800,
                        fontSize: 12,
                      ),
                      side: BorderSide(
                        color: active ? AppColors.primary : AppColors.s2Dark,
                      ),
                      onSelected: (_) {
                        _selectedCat = cat;
                        _runSearch();
                      },
                    );
                  },
                ),
              ),
              const SizedBox(height: 8),
              Expanded(
                child: _results.isEmpty
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Text(
                              'ক্যাটালগে পাওয়া যায়নি',
                              style: TextStyle(color: AppColors.muDark, fontSize: 13),
                            ),
                            const SizedBox(height: 10),
                            if (_searchCtrl.text.trim().isNotEmpty)
                              ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.emerald,
                                  foregroundColor: AppColors.textOnAccent,
                                ),
                                onPressed: _addCustomPart,
                                icon: const Icon(Icons.add_rounded),
                                label: Text('"${_searchCtrl.text.trim()}" নতুন আইটেম যোগ করুন'),
                              ),
                          ],
                        ),
                      )
                    : ListView.separated(
                        controller: scrollCtrl,
                        padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
                        itemCount: _results.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 6),
                        itemBuilder: (_, idx) {
                          final part = _results[idx];
                          return InkWell(
                            onTap: () => Navigator.pop(context, part),
                            borderRadius: BorderRadius.circular(12),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                              decoration: BoxDecoration(
                                color: AppColors.bgDark,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: AppColors.s2Dark),
                              ),
                              child: Row(
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          part.nameBn,
                                          style: const TextStyle(
                                            color: Colors.white,
                                            fontWeight: FontWeight.w700,
                                            fontSize: 14,
                                          ),
                                        ),
                                        Text(
                                          '${part.rootGroup} • একক: ${part.defaultUnit}',
                                          style: const TextStyle(
                                            color: AppColors.muDark,
                                            fontSize: 11,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const Icon(Icons.chevron_right_rounded, color: AppColors.primary),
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
      },
    );
  }
}
