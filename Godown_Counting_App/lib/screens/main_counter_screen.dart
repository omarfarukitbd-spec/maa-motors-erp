import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:wakelock_plus/wakelock_plus.dart';
import '../models/challan_model.dart';
import '../models/part_item_model.dart';
import '../providers/counting_provider.dart';
import '../services/app_control_service.dart';
import '../services/audio_engine_service.dart';
import '../services/parts_catalog_service.dart';
import '../services/volume_button_service.dart';
import '../utils/app_colors.dart';
import '../widgets/challan_finalize_sheet.dart';
import '../widgets/part_search_overlay.dart';
import '../widgets/tally_mark_widget.dart';
import 'camera_ai_counter_screen.dart';
import 'challan_view_screen.dart';

/// M/S. MAA-MOTOR'S ERP v2.1 — Studio Voice Counter + Volume Keys + Target + Voice Search + AI Camera
class MainCounterScreen extends StatefulWidget {
  final VoidCallback? onChallanCreated;
  const MainCounterScreen({super.key, this.onChallanCreated});

  @override
  State<MainCounterScreen> createState() => _MainCounterScreenState();
}

class _MainCounterScreenState extends State<MainCounterScreen> {
  final AudioEngineService _audio = AudioEngineService();
  final VolumeButtonService _volService = VolumeButtonService();

  PartItem? _selectedPart;
  int _activeCount = 0;
  int? _targetCount;
  bool _volumeCounterOn = false;
  final List<int> _undoStack = [];
  final List<int> _redoStack = [];

  @override
  void initState() {
    super.initState();
    WakelockPlus.enable();
    final parts = PartsCatalogService().allParts;
    if (parts.isNotEmpty) {
      _selectedPart = parts.first;
    }
    _volService.onVolumeUp = () {
      if (mounted) _applyDelta(1);
    };
    _volService.onVolumeDown = () {
      if (mounted) _undo();
    };
  }

  @override
  void dispose() {
    _volService.setEnabled(false);
    WakelockPlus.disable();
    super.dispose();
  }

  void _applyDelta(int delta) {
    final next = _activeCount + delta;
    if (next < 0) return;
    setState(() {
      _undoStack.add(_activeCount);
      _redoStack.clear();
      _activeCount = next;
    });

    if (_targetCount != null && _activeCount == _targetCount) {
      _audio.playCompleteSound();
    } else if (_activeCount > 0) {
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

  void _toggleVolumeMode() {
    final next = !_volumeCounterOn;
    setState(() => _volumeCounterOn = next);
    _volService.setEnabled(next);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: next ? AppColors.primary : AppColors.s2Dark,
        duration: const Duration(milliseconds: 1400),
        content: Text(
          next
              ? 'ভলিউম বাটন চালু: Volume Up (+1), Volume Down (Undo)'
              : 'ভলিউম বাটন কাউন্টার বন্ধ করা হয়েছে',
          style: TextStyle(
            color: next ? AppColors.textOnAccent : Colors.white,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
    );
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
    return _audio.currentLanguage == VoiceLanguage.english ? 'EN' : 'BN';
  }

  Future<void> _openPartPicker({bool voiceStart = false}) async {
    final picked = await showModalBottomSheet<PartItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => PartSearchOverlay(autoStartVoice: voiceStart),
    );
    if (picked != null) {
      setState(() {
        _selectedPart = picked;
        _activeCount = 0;
        _targetCount = null;
        _undoStack.clear();
        _redoStack.clear();
      });
    }
  }

  Future<void> _openTargetDialog() async {
    final ctrl = TextEditingController(text: _targetCount?.toString() ?? '');
    final res = await showDialog<int?>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.s1Dark,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: const Text(
          'কন্টেইনার / প্যাকিং টার্গেট সেট করুন',
          style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900),
        ),
        content: TextField(
          controller: ctrl,
          keyboardType: TextInputType.number,
          autofocus: true,
          style: GoogleFonts.inter(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900),
          decoration: const InputDecoration(
            labelText: 'টার্গেট পিস (যেমন: 50)',
            hintText: 'খালি রাখলে টার্গেট বন্ধ হবে',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, 0),
            child: const Text('বন্ধ করুন', style: TextStyle(color: AppColors.danger)),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: AppColors.textOnAccent,
            ),
            onPressed: () {
              final val = int.tryParse(ctrl.text.trim()) ?? 0;
              Navigator.pop(ctx, val);
            },
            child: const Text('সেট করুন', style: TextStyle(fontWeight: FontWeight.w900)),
          ),
        ],
      ),
    );
    if (res != null && mounted) {
      setState(() {
        _targetCount = res > 0 ? res : null;
      });
    }
  }

  Future<void> _openAiCameraCounter() async {
    final prevVol = _volumeCounterOn;
    if (prevVol) _volService.setEnabled(false);

    final detected = await Navigator.push<int>(
      context,
      MaterialPageRoute(
        builder: (_) => CameraAiCounterScreen(
          partName: _selectedPart?.nameBn ?? 'অটো পার্টস',
        ),
      ),
    );

    if (prevVol) _volService.setEnabled(true);

    if (detected != null && detected > 0 && mounted) {
      _applyDelta(detected);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: AppColors.emerald,
          content: Text(
            'AI ক্যামেরা থেকে $detected পিস যোগ হয়েছে!',
            style: const TextStyle(color: AppColors.textOnAccent, fontWeight: FontWeight.w800),
          ),
        ),
      );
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
      _targetCount = null;
      _undoStack.clear();
      _redoStack.clear();
    });

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: AppColors.emerald,
        duration: const Duration(milliseconds: 1400),
        content: Text(
          '$addedName ($addedQty) চালান কার্টে যুক্ত হয়েছে',
          style: const TextStyle(color: AppColors.textOnAccent, fontWeight: FontWeight.w800),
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
                                                style: const TextStyle(color: AppColors.muDark, fontSize: 11),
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
        _targetCount = null;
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
        MaterialPageRoute(builder: (_) => ChallanViewScreen(challan: created)),
      );
      widget.onChallanCreated?.call();
    }
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<CountingProvider>();
    final ctrl = context.watch<AppControlService>();
    final cfg = ctrl.config;
    final isInward = provider.sessionType == 'inward';
    final modeColor = isInward ? AppColors.sky : AppColors.emerald;

    // Target Matching State
    Color surfaceAccent = modeColor;
    String? targetBanner;
    if (_targetCount != null && _targetCount! > 0) {
      if (_activeCount == _targetCount) {
        surfaceAccent = AppColors.emerald;
        targetBanner = 'টার্গেট পূর্ণ! ($_activeCount / $_targetCount)';
      } else if (_activeCount > _targetCount!) {
        surfaceAccent = AppColors.danger;
        targetBanner = 'অতিরিক্ত +${_activeCount - _targetCount!} পিস! (টার্গেট: $_targetCount)';
      } else {
        targetBanner = 'টার্গেট: $_targetCount • বাকি: ${_targetCount! - _activeCount} পিস';
      }
    }

    return SafeArea(
      child: Column(
        children: [
          // 1. Mode + Voice + Volume Key + Target Compact Bar
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
            child: Row(
              children: [
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.all(3),
                    decoration: BoxDecoration(
                      color: AppColors.s1Dark,
                      borderRadius: BorderRadius.circular(11),
                      border: Border.all(color: AppColors.s2Dark),
                    ),
                    child: Row(
                      children: [
                        if (ctrl.canDoOutward)
                          Expanded(
                            child: _ModeTab(
                              label: 'ডেলিভারি',
                              selected: !isInward,
                              color: AppColors.emerald,
                              onTap: () => provider.setSessionType('outward'),
                            ),
                          ),
                        if (ctrl.canDoInward)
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
                const SizedBox(width: 6),
                _TopIconPill(
                  icon: _audio.isSoundEnabled ? Icons.volume_up_rounded : Icons.volume_off_rounded,
                  label: _voiceLabel,
                  active: _audio.isSoundEnabled,
                  color: AppColors.primary,
                  onTap: _cycleVoiceMode,
                ),
                if (cfg.enableVolumeCounter) ...[
                  const SizedBox(width: 5),
                  _TopIconPill(
                    icon: Icons.phonelink_ring_rounded,
                    label: 'Vol',
                    active: _volumeCounterOn,
                    color: AppColors.amber,
                    onTap: _toggleVolumeMode,
                  ),
                ],
                const SizedBox(width: 5),
                _TopIconPill(
                  icon: Icons.track_changes_rounded,
                  label: _targetCount != null ? '$_targetCount' : 'টার্গেট',
                  active: _targetCount != null,
                  color: AppColors.purple,
                  onTap: _openTargetDialog,
                ),
              ],
            ),
          ),

          // 2. Part Selector + Bangla Voice Mic + AI Camera Counter Bar
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: [
                Expanded(
                  child: InkWell(
                    onTap: () => _openPartPicker(),
                    borderRadius: BorderRadius.circular(13),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
                      decoration: BoxDecoration(
                        color: AppColors.s1Dark,
                        borderRadius: BorderRadius.circular(13),
                        border: Border.all(color: AppColors.primary.withValues(alpha: 0.45)),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.search_rounded, color: AppColors.primary, size: 19),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  _selectedPart?.nameBn ?? 'পার্টস নির্বাচন করুন',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 14,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                Text(
                                  '${_selectedPart?.rootGroup ?? ''} • ${_selectedPart?.defaultUnit ?? 'পিস'} (কাস্টম/সার্চ)',
                                  style: const TextStyle(color: AppColors.muDark, fontSize: 10.5),
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.keyboard_arrow_down_rounded, color: AppColors.primary, size: 19),
                        ],
                      ),
                    ),
                  ),
                ),
                if (cfg.enableVoiceSearch) ...[
                  const SizedBox(width: 6),
                  InkWell(
                    onTap: () => _openPartPicker(voiceStart: true),
                    borderRadius: BorderRadius.circular(13),
                    child: Container(
                      width: 46,
                      height: 52,
                      decoration: BoxDecoration(
                        color: AppColors.primary.withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(13),
                        border: Border.all(color: AppColors.primary),
                      ),
                      child: const Icon(Icons.mic_rounded, color: AppColors.primary, size: 22),
                    ),
                  ),
                ],
                if (cfg.enableAiCamera) ...[
                  const SizedBox(width: 6),
                  InkWell(
                    onTap: _openAiCameraCounter,
                    borderRadius: BorderRadius.circular(13),
                    child: Container(
                      width: 48,
                      height: 52,
                      decoration: BoxDecoration(
                        color: AppColors.purple.withValues(alpha: 0.18),
                        borderRadius: BorderRadius.circular(13),
                        border: Border.all(color: AppColors.purple),
                      ),
                      child: const Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(Icons.center_focus_strong_rounded, color: AppColors.purple, size: 20),
                          Text('AI', style: TextStyle(color: AppColors.purple, fontSize: 9.5, fontWeight: FontWeight.w900)),
                        ],
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),

          // Target Progress Banner (if set)
          if (targetBanner != null)
            Container(
              margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(
                color: surfaceAccent.withValues(alpha: 0.18),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: surfaceAccent),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    targetBanner,
                    style: TextStyle(color: surfaceAccent, fontWeight: FontWeight.w900, fontSize: 12),
                  ),
                  SizedBox(
                    width: 80,
                    child: LinearProgressIndicator(
                      value: (_activeCount / (_targetCount ?? 1)).clamp(0.0, 1.0),
                      color: surfaceAccent,
                      backgroundColor: AppColors.bgDark,
                      borderRadius: BorderRadius.circular(4),
                    ),
                  ),
                ],
              ),
            ),

          const SizedBox(height: 8),

          // 3. Giant 1-Hand Tactile Voice Tap Surface
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  onTap: () => _applyDelta(1),
                  borderRadius: BorderRadius.circular(24),
                  splashColor: surfaceAccent.withValues(alpha: 0.28),
                  highlightColor: surfaceAccent.withValues(alpha: 0.12),
                  child: Ink(
                    width: double.infinity,
                    decoration: BoxDecoration(
                      gradient: RadialGradient(
                        colors: [
                          surfaceAccent.withValues(alpha: 0.2),
                          AppColors.s1Dark,
                        ],
                        radius: 0.95,
                      ),
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(
                        color: surfaceAccent.withValues(alpha: 0.6),
                        width: 1.8,
                      ),
                    ),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          _volumeCounterOn
                              ? 'ভলিউম বাটন / ট্যাপ কাউন্টার (+১)'
                              : (isInward ? 'আনলোডিং গণনা (+১)' : 'ডেলিভারি গণনা (+১)'),
                          style: TextStyle(
                            color: surfaceAccent,
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '$_activeCount',
                          style: GoogleFonts.inter(
                            color: Colors.white,
                            fontSize: 82,
                            fontWeight: FontWeight.w900,
                            height: 1.0,
                          ),
                        ),
                        const SizedBox(height: 10),
                        TallyMarkWidget(count: _activeCount, color: surfaceAccent),
                        const SizedBox(height: 8),
                        const Text(
                          'স্ক্রিনে ট্যাপ করুন • স্ক্রিন সবসময় চালু থাকবে',
                          style: TextStyle(color: AppColors.muDark, fontSize: 11),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),

          const SizedBox(height: 8),

          // 4. Quick Controls Bar (+5, +10, Undo, Redo, Add to Cart)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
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
            margin: const EdgeInsets.fromLTRB(12, 8, 12, 8),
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
                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13),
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
                  label: const Text('চালান তৈরি', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13)),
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
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 6),
        decoration: BoxDecoration(
          color: selected ? color : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        alignment: Alignment.center,
        child: Text(
          label,
          style: TextStyle(
            color: selected ? AppColors.textOnAccent : AppColors.muDark,
            fontWeight: FontWeight.w900,
            fontSize: 12,
          ),
        ),
      ),
    );
  }
}

class _TopIconPill extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool active;
  final Color color;
  final VoidCallback onTap;

  const _TopIconPill({
    required this.icon,
    required this.label,
    required this.active,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
        decoration: BoxDecoration(
          color: active ? color.withValues(alpha: 0.18) : AppColors.s1Dark,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: active ? color : AppColors.s2Dark),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: active ? color : AppColors.muDark),
            const SizedBox(width: 3),
            Text(
              label,
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
                color: active ? color : AppColors.muDark,
              ),
            ),
          ],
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
