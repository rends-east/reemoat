# Hand-edited, and `tauri android init` overwrites it: without the rule below debug still works, and a signed release fails every
# TLS connection. native-packaging.md has the recipe that survives an `init`.

# R8 cannot see a JNI use, and removed the classes `rustls-platform-verifier` looks up by name. `nativecheck` pairs this with the
# dependency in app/build.gradle.kts.
-keep, includedescriptorclasses class org.rustls.platformverifier.** { *; }
