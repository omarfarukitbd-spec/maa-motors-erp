import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:speech_to_text/speech_to_text.dart' as stt;
import '../models/part_item_model.dart';
import '../services/app_control_service.dart';
import '../services/parts_catalog_service.dart';
import '../utils/app_colors.dart';

/// M/S. MAA-MOTOR'S ERP Dark Navy 609-Item Search + Bangla Voice + Always-On Custom Item Creator
class PartSearchOverlay extends StatefulWidget {
  final bool autoStartVoice;
  const PartSearchOverlay({super.key, this.autoStartVoice = false});

  @override
  State<PartSearchOverlay> createState() => _PartSearchOverlayState();
}

class _PartSearchOverlayState extends State<PartSearchOverlay> {
  final TextEditingController _searchCtrl = TextEditingController();
  final PartsCatalogService _catalog = PartsCatalogService();
  final stt.SpeechToText _speech = stt.SpeechToText();

  String _selectedCat = 'সব';
  List<PartItem> _results = [];
  bool _isListening = false;

  @override
  void initState() {
    super.initState();
    _runSearch();
    if (widget.autoStartVoice) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _toggleVoiceSearch());
    }
  }

  void _runSearch() {
    setState(() {
      _results = _catalog.search(_searchCtrl.text, categoryFilter: _selectedCat);
    });
  }

  Future<void> _toggleVoiceSearch() async {
    if (_isListening) {
      await _speech.stop();
      setState(() => _isListening = false);
      return;
    }

    final available = await _speech.initialize(
      onStatus: (status) {
        if (status == 'done' || status == 'notListening') {
          if (mounted) setState(() => _isListening = false);
        }
      },
      onError: (_) {
        if (mounted) setState(() => _isListening = false);
      },
    );

    if (!available) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          backgroundColor: AppColors.danger,
          content: Text('ভয়েস সার্চ চালু করা যায়নি — মাইক্রোফোন পারমিশন চেক করুন'),
        ),
      );
      return;
    }

    setState(() => _isListening = true);
    await _speech.listen(
      localeId: 'bn_BD',
      listenFor: const Duration(seconds: 8),
      onResult: (res) {
        if (!mounted) return;
        _searchCtrl.text = res.recognizedWords;
        _runSearch();
      },
    );
  }

  Future<void> _openCustomItemDialog() async {
    final nameCtrl = TextEditingController(text: _searchCtrl.text.trim());
    String selectedUnit = 'পিস';

    final created = await showDialog<PartItem>(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (dCtx, setDState) {
            return AlertDialog(
              backgroundColor: AppColors.s1Dark,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: const BorderSide(color: AppColors.emerald, width: 1.2),
              ),
              title: const Text(
                'নতুন কাস্টম আইটেম লিখুন',
                style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: nameCtrl,
                    autofocus: true,
                    style: const TextStyle(color: Colors.white),
                    decoration: const InputDecoration(
                      labelText: 'পার্টস / আইটেমের নাম (বাংলা বা ইংরেজি)',
                      hintText: 'যেমন: হাইয়েস র‍্যাক পিনিয়ন',
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'একক (Unit):',
                    style: TextStyle(color: AppColors.muDark, fontSize: 12, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    children: ['পিস', 'সেট', 'জোড়া', 'কার্টন'].map((u) {
                      final active = selectedUnit == u;
                      return ChoiceChip(
                        label: Text(u),
                        selected: active,
                        selectedColor: AppColors.emerald,
                        backgroundColor: AppColors.bgDark,
                        labelStyle: TextStyle(
                          color: active ? AppColors.textOnAccent : AppColors.muDark,
                          fontWeight: FontWeight.w800,
                          fontSize: 12,
                        ),
                        onSelected: (_) => setDState(() => selectedUnit = u),
                      );
                    }).toList(),
                  ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(dCtx),
                  child: const Text('বাতিল', style: TextStyle(color: AppColors.muDark)),
                ),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.emerald,
                    foregroundColor: AppColors.textOnAccent,
                  ),
                  onPressed: () async {
                    final n = nameCtrl.text.trim();
                    if (n.isEmpty) return;
                    final part = await _catalog.addCustomPart(nameBn: n, unit: selectedUnit);
                    if (!dCtx.mounted) return;
                    Navigator.pop(dCtx, part);
                  },
                  icon: const Icon(Icons.check_rounded, size: 18),
                  label: const Text('সেভ ও সিলেক্ট', style: TextStyle(fontWeight: FontWeight.w900)),
                ),
              ],
            );
          },
        );
      },
    );

    if (created != null && mounted) {
      Navigator.pop(context, created);
    }
  }

  @override
  void dispose() {
    _speech.stop();
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cfg = context.watch<AppControlService>().config;

    return DraggableScrollableSheet(
      initialChildSize: 0.88,
      maxChildSize: 0.95,
      minChildSize: 0.55,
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
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _searchCtrl,
                        autofocus: !widget.autoStartVoice,
                        onChanged: (_) => _runSearch(),
                        style: const TextStyle(color: Colors.white, fontSize: 14),
                        decoration: InputDecoration(
                          hintText: _isListening
                              ? 'শুনছি... পার্টসের নাম বলুন (বাংলায়)'
                              : 'পার্টস খুঁজুন (এক্সিও হাবস, কার্টিজ, ইঞ্জিন)...',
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
                    if (cfg.enableVoiceSearch) ...[
                      const SizedBox(width: 8),
                      InkWell(
                        onTap: _toggleVoiceSearch,
                        borderRadius: BorderRadius.circular(12),
                        child: Container(
                          width: 46,
                          height: 46,
                          decoration: BoxDecoration(
                            color: _isListening ? AppColors.danger : AppColors.primary.withValues(alpha: 0.18),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: _isListening ? AppColors.danger : AppColors.primary,
                            ),
                          ),
                          child: Icon(
                            _isListening ? Icons.mic_rounded : Icons.mic_none_rounded,
                            color: _isListening ? Colors.white : AppColors.primary,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),

              // Always-Visible Custom Item Button
              if (cfg.enableCustomItems)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                  child: InkWell(
                    onTap: _openCustomItemDialog,
                    borderRadius: BorderRadius.circular(12),
                    child: Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                      decoration: BoxDecoration(
                        color: AppColors.emerald.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: AppColors.emerald.withValues(alpha: 0.5)),
                      ),
                      child: const Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(Icons.add_circle_outline_rounded, color: AppColors.emerald, size: 18),
                          SizedBox(width: 6),
                          Text(
                            '+ নতুন কাস্টম আইটেম লিখুন (লিস্টে না থাকলে)',
                            style: TextStyle(
                              color: AppColors.emerald,
                              fontSize: 12.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ),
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
                            if (cfg.enableCustomItems)
                              ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.emerald,
                                  foregroundColor: AppColors.textOnAccent,
                                ),
                                onPressed: _openCustomItemDialog,
                                icon: const Icon(Icons.add_rounded),
                                label: const Text('কাস্টম আইটেম হিসেবে যোগ করুন'),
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
