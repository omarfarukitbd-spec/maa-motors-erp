import 'package:flutter/material.dart';

/// Official M/S. MAA-MOTOR'S ERP Design System Colors (v2.0)
/// 100% aligned with Web ERP Dark Navy Glassmorphic Palette & Accounting Color Codes.
class AppColors {
  // Core ERP Dark Navy Surfaces (Tailwind Slate Scale)
  static const Color bgDark = Color(0xFF020617);      // slate-950
  static const Color s1Dark = Color(0xFF0F172A);      // slate-900 (Cards / Panels)
  static const Color s2Dark = Color(0xFF1E293B);      // slate-800 (Elevated / Inputs)
  static const Color lineDark = Color(0xFF334155);    // slate-700 (Borders)
  static const Color txDark = Color(0xFFF8FAFC);      // slate-50  (Primary Text)
  static const Color muDark = Color(0xFF94A3B8);      // slate-400 (Muted Text)

  // Brand & Semantic Accents (ERP Exact)
  static const Color primary = Color(0xFF06B6D4);     // cyan-500
  static const Color primaryDark = Color(0xFF0284C7); // sky-600
  static const Color emerald = Color(0xFF10B981);     // emerald-500 (Delivery / Outward / Paid)
  static const Color sky = Color(0xFF0EA5E9);         // sky-500 (Unloading / Inward)
  static const Color amber = Color(0xFFF59E0B);       // amber-500 (Warning / Pending)
  static const Color purple = Color(0xFFA855F7);      // purple-500 (Categories / Badges)
  static const Color danger = Color(0xFFEF4444);      // red-500 (Delete / Reset / Undo)

  // Semantic Aliases for Backwards Compatibility
  static const Color unl = sky;
  static const Color load = emerald;
  static const Color dng = danger;
  static const Color textOnAccent = Color(0xFF020617);

  // Official A4 Paper / Print Preview Palette
  static const Color paperBg = Color(0xFFFFFFFF);
  static const Color paperBanner = Color(0xFF0F172A);
  static const Color paperSubBg = Color(0xFFF8FAFC);
  static const Color paperText = Color(0xFF0F172A);
  static const Color paperMuted = Color(0xFF475569);
  static const Color paperBorder = Color(0xFFCBD5E1);
}
