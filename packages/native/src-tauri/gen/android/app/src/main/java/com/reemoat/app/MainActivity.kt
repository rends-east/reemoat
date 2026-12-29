/*
 * Hand-edited, and `tauri android init` overwrites it (native-packaging.md has the recipe that survives one). `nativecheck` asserts
 * each edit but the back override, which only the Kotlin compiler can.
 */
package com.reemoat.app

import android.content.Context
import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  /*
   * The webview's history is the app's back stack, and wry pops it; `TauriActivity` switches that off, and Back closed the app.
   * No `enableOnBackInvokedCallback` in the manifest: predictive back is unmeasured on this UI (Q4.136).
   */
  override val handleBackNavigation: Boolean = true

  companion object {
    /* Here and not left to `super.onCreate`, which `initNdkContext` has to precede. A second load is a no-op. */
    init {
      System.loadLibrary("reemoat_native_lib")
    }
  }

  /** `credential.rs`'s `Java_com_reemoat_app_MainActivity_initNdkContext`. */
  private external fun initNdkContext(context: Context)

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    /*
     * Before `super.onCreate`, which runs Rust's `setup`: unset, the TLS verifier panics on the first request. If something needs it
     * earlier, move this call: a second write aborts. `applicationContext`, because the store outlives the activity.
     */
    initNdkContext(applicationContext)
    super.onCreate(savedInstanceState)
  }
}
