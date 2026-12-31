import 'package:flutter_test/flutter_test.dart';
import 'package:godown_counting_app/main.dart';

void main() {
  testWidgets('Maa Motors Godown ERP v2 smoke test', (WidgetTester tester) async {
    await tester.pumpWidget(const MaaMotorsGodownApp());
    expect(find.byType(MaaMotorsGodownApp), findsOneWidget);
  });
}
