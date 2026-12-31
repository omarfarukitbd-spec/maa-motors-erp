import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../models/challan_model.dart';
import '../models/part_item_model.dart';
import '../providers/counting_provider.dart';
import '../services/audio_engine_service.dart';
import '../services/parts_catalog_service.dart';
import '../utils/app_colors.dart';
import '../widgets/challan_finalize_sheet.dart';
import '../widgets/part_search_overlay.dart';
import '../widgets/tally_mark_widget.dart';
import 'challan_view_screen.dart';

/// M/S. MAA-MOTOR'S ERP v2.0 — 1-Hand Studio Voice Counter & Live Cart
class MainCounterScreen extends StatefulWidget {
  final VoidCallback? onChallanCreated;
  const MainCounterScreen({super.key, this.onChallanCreated});

  @override
  State<MainCounterScreen> createState() => _MainCounterScreenState();
}

class _MainCounterScreenState extends State<MainCounterScreen> {
  final AudioEngineService _audio = AudioEngineService();

  PartItem? _selectedPart;
  int _activeCount = 0;
  final List<int> _undoStack = [];
  final List<int> _redoStack = [];

  @override
  void initState() {
    super.initState();
    final parts = PartsCatalogService().allParts;
    if (parts.isNotEmpty) {
      _selectedPart = parts.first;
    }
  }

  void _applyDelta(int delta) {
    final next = _activeCount + delta;
    if (next < 0) return;
    setState(() {
      _undoStack.add(_activeCount);
      _redoStack.clear();
      _activeCount = next;
    });
    if (_activeCount > 0) {
      _audio.playCountVoice(_activeCount);
    } else {
      _audio.playUndoSound();
    }
  }

  void _undo() {
    if (_undoStack.isEmpty) return;
    setState(() {
      _redoStack.add(_activeCount);
      _activeCount = _undoStack.removeLast();
    });
    _audio.playUndoSound();
  }

  void _redo() {
    if (_redoStack.isEmpty) return;
    setState(() {
      _undoStack.add(_activeCount);
      _activeCount = _redoStack.removeLast();
    });
    _audio.playRedoSound();
  }

  void _cycleVoiceMode() {
    setState(() {
      if (!_audio.isSoundEnabled) {
        _audio.setSoundEnabled(true);
        _audio.setLanguage(VoiceLanguage.english);
      } else if (_audio.currentLanguage == VoiceLanguage.english) {
        _audio.setLanguage(VoiceLanguage.bangla);
      } else {
        _audio.setSoundEnabled(false);
      }
    });
  }

  String get _voiceLabel {
    if (!_audio.isSoundEnabled) return 'মিউট';
    return _audio.currentLanguage == VoiceLanguage.english ? 'EN ভয়েস' : 'BN ভয়েস';
  }

  IconData get _voiceIcon {
    if (!_audio.isSoundEnabled) return Icons.volume_off_rounded;
    return Icons.volume_up_rounded;
  }

  Future<void> _openPartPicker() async {
    final picked = await showModalBottomSheet<PartItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => const PartSearchOverlay(),
    );
    if (picked != null) {
      setState(() {
        _selectedPart = picked;
        _activeCount = 0;
        _undoStack.clear();
        _redoStack.clear();
      });
    }
  }

  void _addActiveItemToCart() {
    if (_selectedPart == null || _activeCount <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          backgroundColor: AppColors.danger,
          content: Text('কমপক্ষে ১ পিস গণনা করুন'),
        ),
      );
      return;
    }

    final provider = context.read<CountingProvider>();
    provider.addOrMergeCartItem(
      ChallanItem(
        partId: _selectedPart!.id,
        partNameBn: _selectedPart!.nameBn,
        rootGroup: _selectedPart!.rootGroup,
        quantity: _activeCount,
        unit: _selectedPart!.defaultUnit,
      ),
    );
    _audio.playCompleteSound();

    final addedName = _selectedPart!.nameBn;
    final addedQty = _activeCount;

    setState(() {
      _activeCount = 0;
      _undoStack.clear();
      _redoStack.clear();
    });

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: AppColors.emerald,
        duration: const Duration(milliseconds: 1400),
        content: Text(
          '$addedName ($addedQty) চালান কার্টে যুক্ত হয়েছে',
          style: const TextStyle(
            color: AppColors.textOnAccent,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
    );
  }

  void _openCartSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.s1Dark,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) {
        return Consumer<CountingProvider>(
          builder: (_, prov, __) {
            return DraggableScrollableSheet(
              expand: false,
              initialChildSize: 0.65,
              maxChildSize: 0.9,
              builder: (_, scrollCtrl) {
                return Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
                  child: Column(
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'চালান কার্ট (${prov.cartItems.length} আইটেম • ${prov.cartTotalPcs} পিস)',
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 15,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          if (prov.cartItems.isNotEmpty)
                            TextButton(
                              onPressed: () {
                                prov.clearCart();
                                Navigator.pop(ctx);
                              },
                              child: const Text(
                                'সব মুছুন',
                                style: TextStyle(color: AppColors.danger, fontSize: 12),
                              ),
                            ),
                        ],
                      ),
                      const Divider(color: AppColors.s2Dark),
                      Expanded(
                        child: prov.cartItems.isEmpty
                            ? const Center(
                                child: Text(
                                  'কার্ট খালি — গণনা করে আইটেম যোগ করুন',
                                  style: TextStyle(color: AppColors.muDark),
                                ),
                              )
                            : ListView.separated(
                                controller: scrollCtrl,
                                itemCount: prov.cartItems.length,
                                separatorBuilder: (_, __) => const SizedBox(height: 8),
                                itemBuilder: (_, i) {
                                  final it = prov.cartItems[i];
                                  return Container(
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
                                                it.partNameBn,
                                                style: const TextStyle(
                                                  color: Colors.white,
                                                  fontWeight: FontWeight.w700,
                                                  fontSize: 13.5,
                                                ),
                                              ),
                                              Text(
                                                it.rootGroup,
                                                style: const TextStyle(
                                                  color: AppColors.muDark,
                                                  fontSize: 11,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        IconButton(
                                          icon: const Icon(Icons.remove_circle_outline, color: AppColors.danger, size: 20),
                                          onPressed: () => prov.updateCartItemQty(i, it.quantity - 1),
                                        ),
                                        Text(
                                          '${it.quantity}',
                                          style: GoogleFonts.inter(
                                            color: AppColors.primary,
                                            fontWeight: FontWeight.w900,
                                            fontSize: 15,
                                          ),
                                        ),
                                        IconButton(
                                          icon: const Icon(Icons.add_circle_outline, color: AppColors.emerald, size: 20),
                                          onPressed: () => prov.updateCartItemQty(i, it.quantity + 1),
                                        ),
                                      ],
                                    ),
                                  );
                                },
                              ),
                      ),
                      const SizedBox(height: 10),
                      SizedBox(
                        width: double.infinity,
                        height: 48,
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.emerald,
                            foregroundColor: AppColors.textOnAccent,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                          onPressed: prov.cartItems.isEmpty
                              ? null
                              : () {
                                  Navigator.pop(ctx);
                                  _openFinalizeChallan();
                                },
                          icon: const Icon(Icons.receipt_long_rounded),
                          label: const Text(
                            'চালান ফাইনাল ও প্রিন্ট করুন',
                            style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14.5),
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              },
            );
          },
        );
      },
    );
  }

  Future<void> _openFinalizeChallan() async {
    final provider = context.read<CountingProvider>();
    // Auto-include active un-added count if user taps finalize directly
    if (_activeCount > 0 && _selectedPart != null) {
      provider.addOrMergeCartItem(
        ChallanItem(
          partId: _selectedPart!.id,
          partNameBn: _selectedPart!.nameBn,
          rootGroup: _selectedPart!.rootGroup,
          quantity: _activeCount,
          unit: _selectedPart!.defaultUnit,
        ),
      );
      setState(() {
        _activeCount = 0;
        _undoStack.clear();
        _redoStack.clear();
      });
    }

    if (provider.cartItems.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          backgroundColor: AppColors.danger,
          content: Text('চালান তৈরির আগে কমপক্ষে ১টি আইটেম গণনা করুন'),
        ),
      );
      return;
    }

    final created = await showModalBottomSheet<ChallanDocument>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => const ChallanFinalizeSheet(),
    );

    if (created != null && mounted) {
      _audio.playCompleteSound();
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => ChallanViewScreen(challan: created),
        ),
      );
      widget.onChallanCreated?.call();
    }
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<CountingProvider>();
    final isInward = provider.sessionType == 'inward';
    final modeColor = isInward ? AppColors.sky : AppColors.emerald;

    return SafeArea(
      child: Column(
        children: [
          // 1. Top Compact ERP Mode & Voice Bar
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 8),
            child: Row(
              children: [
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.all(3),
                    decoration: BoxDecoration(
                      color: AppColors.s1Dark,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.s2Dark),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: _ModeTab(
                            label: 'ডেলিভারি',
                            selected: !isInward,
                            color: AppColors.emerald,
                            onTap: () => provider.setSessionType('outward'),
                          ),
                        ),
                        Expanded(
                          child: _ModeTab(
                            label: 'আনলোডিং',
                            selected: isInward,
                            color: AppColors.sky,
                            onTap: () => provider.setSessionType('inward'),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                InkWell(
                  onTap: _cycleVoiceMode,
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
                    decoration: BoxDecoration(
                      color: AppColors.s1Dark,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: _audio.isSoundEnabled ? AppColors.primary : AppColors.s2Dark,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          _voiceIcon,
                          size: 16,
                          color: _audio.isSoundEnabled ? AppColors.primary : AppColors.muDark,
                        ),
                        const SizedBox(width: 5),
                        Text(
                          _voiceLabel,
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                            color: _audio.isSoundEnabled ? AppColors.primary : AppColors.muDark,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),

          // 2. Selected Part Selector Card (609 Items Instant Search)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: InkWell(
              onTap: _openPartPicker,
              borderRadius: BorderRadius.circular(14),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                decoration: BoxDecoration(
                  color: AppColors.s1Dark,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.primary.withValues(alpha: 0.45)),
                ),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.primary.withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.search_rounded, color: AppColors.primary, size: 20),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _selectedPart?.nameBn ?? 'পার্টস নির্বাচন করুন (৬০৯+ আইটেম)',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 15,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          Text(
                            _selectedPart != null
                                ? '${_selectedPart!.rootGroup} • একক: ${_selectedPart!.defaultUnit} (পরিবর্তন করতে ট্যাপ করুন)'
                                : 'ট্যাপ করে আইটেম খুঁজুন',
                            style: const TextStyle(color: AppColors.muDark, fontSize: 11),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.keyboard_arrow_down_rounded, color: AppColors.primary),
                  ],
                ),
              ),
            ),
          ),

          const SizedBox(height: 10),

          // 3. Giant 1-Hand Tactile Voice Tap Surface
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  onTap: () => _applyDelta(1),
                  borderRadius: BorderRadius.circular(24),
                  splashColor: modeColor.withValues(alpha: 0.28),
                  highlightColor: modeColor.withValues(alpha: 0.12),
                  child: Ink(
                    width: double.infinity,
                    decoration: BoxDecoration(
                      gradient: RadialGradient(
                        colors: [
                          modeColor.withValues(alpha: 0.18),
                          AppColors.s1Dark,
                        ],
                        radius: 0.95,
                      ),
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(
                        color: modeColor.withValues(alpha: 0.55),
                        width: 1.8,
                      ),
                    ),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          isInward ? 'আনলোডিং গণনা (+১)' : 'ডেলিভারি গণনা (+১)',
                          style: TextStyle(
                            color: modeColor,
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '$_activeCount',
                          style: GoogleFonts.inter(
                            color: Colors.white,
                            fontSize: 84,
                            fontWeight: FontWeight.w900,
                            height: 1.0,
                          ),
                        ),
                        const SizedBox(height: 10),
                        TallyMarkWidget(count: _activeCount, color: modeColor),
                        const SizedBox(height: 10),
                        const Text(
                          'স্ক্রিনে যেকোনো জায়গায় ট্যাপ করুন',
                          style: TextStyle(color: AppColors.muDark, fontSize: 11.5),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),

          const SizedBox(height: 10),

          // 4. Quick Controls Bar (+5, +10, Undo, Redo, Add to Cart)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Row(
              children: [
                _MiniStepBtn(label: 'Undo', icon: Icons.undo_rounded, color: AppColors.danger, onTap: _undo),
                const SizedBox(width: 6),
                _MiniStepBtn(label: 'Redo', icon: Icons.redo_rounded, color: AppColors.amber, onTap: _redo),
                const SizedBox(width: 6),
                _MiniStepBtn(label: '+5', color: AppColors.primary, onTap: () => _applyDelta(5)),
                const SizedBox(width: 6),
                _MiniStepBtn(label: '+10', color: AppColors.primary, onTap: () => _applyDelta(10)),
                const SizedBox(width: 8),
                Expanded(
                  child: SizedBox(
                    height: 44,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: modeColor,
                        foregroundColor: AppColors.textOnAccent,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                      ),
                      onPressed: _addActiveItemToCart,
                      icon: const Icon(Icons.add_shopping_cart_rounded, size: 18),
                      label: const Text(
                        'যোগ করুন',
                        style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),

          // 5. Live Cart & Finalize Bar
          Container(
            margin: const EdgeInsets.fromLTRB(14, 10, 14, 10),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: AppColors.s1Dark,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppColors.s2Dark),
            ),
            child: Row(
              children: [
                Expanded(
                  child: InkWell(
                    onTap: _openCartSheet,
                    child: Row(
                      children: [
                        const Icon(Icons.inventory_rounded, color: AppColors.primary, size: 20),
                        const SizedBox(width: 8),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'কার্টে ${provider.cartItems.length} টি আইটেম',
                              style: const TextStyle(
                                color: Colors.white,
                                fontWeight: FontWeight.w800,
                                fontSize: 13,
                              ),
                            ),
                            Text(
                              'মোট ${provider.cartTotalPcs} পিস (দেখতে ট্যাপ করুন)',
                              style: const TextStyle(color: AppColors.muDark, fontSize: 11),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primaryDark,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  ),
                  onPressed: _openFinalizeChallan,
                  icon: const Icon(Icons.receipt_long_rounded, size: 17),
                  label: const Text(
                    'চালান তৈরি',
                    style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ModeTab extends StatelessWidget {
  final String label;
  final bool selected;
  final Color color;
  final VoidCallback onTap;

  const _ModeTab({
    required this.label,
    required this.selected,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(9),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 7),
        decoration: BoxDecoration(
          color: selected ? color : Colors.transparent,
          borderRadius: BorderRadius.circular(9),
        ),
        alignment: Alignment.center,
        child: Text(
          label,
          style: TextStyle(
            color: selected ? AppColors.textOnAccent : AppColors.muDark,
            fontWeight: FontWeight.w900,
            fontSize: 12.5,
          ),
        ),
      ),
    );
  }
}

class _MiniStepBtn extends StatelessWidget {
  final String label;
  final IconData? icon;
  final Color color;
  final VoidCallback onTap;

  const _MiniStepBtn({
    required this.label,
    this.icon,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(11),
      child: Container(
        height: 44,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        decoration: BoxDecoration(
          color: AppColors.s1Dark,
          borderRadius: BorderRadius.circular(11),
          border: Border.all(color: color.withValues(alpha: 0.45)),
        ),
        alignment: Alignment.center,
        child: icon != null
            ? Icon(icon, color: color, size: 19)
            : Text(
                label,
                style: GoogleFonts.inter(
                  color: color,
                  fontWeight: FontWeight.w900,
                  fontSize: 13.5,
                ),
              ),
      ),
    );
  }
}
