import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'providers/counting_provider.dart';
import 'screens/erp_shell_screen.dart';
import 'screens/staff_pin_lock_screen.dart';
import 'services/app_control_service.dart';
import 'services/customer_directory_service.dart';
import 'services/firebase_sync_service.dart';
import 'services/parts_catalog_service.dart';
import 'utils/app_colors.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await PartsCatalogService().init();
  CustomerDirectoryService().init();
  FirebaseSyncService().init();
  await AppControlService().init();
  runApp(const MaaMotorsGodownApp());
}

class MaaMotorsGodownApp extends StatelessWidget {
  const MaaMotorsGodownApp({super.key});

  @override
  Widget build(BuildContext context) {
    final baseText = GoogleFonts.anekBanglaTextTheme(ThemeData.dark().textTheme);

    return MultiProvider(
      providers: [
        ChangeNotifierProvider.value(value: AppControlService()),
        ChangeNotifierProvider(
          create: (_) => CountingProvider()..initialize(),
        ),
      ],
      child: MaterialApp(
        title: "M/S. MAA-MOTOR'S • গোডাউন চালান ERP",
        debugShowCheckedModeBanner: false,
        locale: const Locale('bn', 'BD'),
        supportedLocales: const [
          Locale('bn', 'BD'),
          Locale('en', 'US'),
        ],
        localizationsDelegates: const [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        themeMode: ThemeMode.dark,
        darkTheme: ThemeData(
          useMaterial3: true,
          brightness: Brightness.dark,
          scaffoldBackgroundColor: AppColors.bgDark,
          textTheme: baseText.apply(
            bodyColor: AppColors.txDark,
            displayColor: AppColors.txDark,
          ),
          colorScheme: const ColorScheme.dark(
            primary: AppColors.primary,
            secondary: AppColors.emerald,
            surface: AppColors.s1Dark,
            error: AppColors.danger,
          ),
          appBarTheme: const AppBarTheme(
            backgroundColor: AppColors.s1Dark,
            foregroundColor: AppColors.txDark,
            elevation: 0,
            centerTitle: false,
          ),
          inputDecorationTheme: InputDecorationTheme(
            filled: true,
            fillColor: AppColors.bgDark,
            hintStyle: const TextStyle(color: AppColors.muDark, fontSize: 13),
            labelStyle: const TextStyle(color: AppColors.muDark, fontSize: 13),
            contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.lineDark),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.s2Dark),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
            ),
          ),
        ),
        home: Consumer<AppControlService>(
          builder: (_, ctrl, __) {
            if (ctrl.isDeviceBlocked || ctrl.config.maintenanceMode || ctrl.needsPinLogin) {
              return const StaffPinLockScreen();
            }
            return const ErpShellScreen();
          },
        ),
      ),
    );
  }
}
