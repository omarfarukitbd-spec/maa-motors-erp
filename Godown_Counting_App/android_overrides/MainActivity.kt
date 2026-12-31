package com.maamotors.godown_counting_app

import android.view.KeyEvent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val CHANNEL = "com.maamotors.godown/volume_keys"
    private var methodChannel: MethodChannel? = null
    private var interceptVolumeKeys: Boolean = false

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        methodChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
        methodChannel?.setMethodCallHandler { call, result ->
            if (call.method == "setIntercept") {
                interceptVolumeKeys = call.argument<Boolean>("enabled") ?: false
                result.success(true)
            } else {
                result.notImplemented()
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (interceptVolumeKeys) {
            if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
                methodChannel?.invokeMethod("volumeUp", null)
                return true
            } else if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
                methodChannel?.invokeMethod("volumeDown", null)
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }
}
