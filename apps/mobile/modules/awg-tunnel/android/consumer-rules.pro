# gomobile Xray bridge (libgojni.so): native code finds go.Seq and the bridge classes by name via JNI.
# R8 can't see those calls; in 0.5.0 it stripped Seq.getRef -> SIGABRT on the VLESS fallback.
-keep class go.** { *; }
-keep class ru.miiboost.xray.** { *; }
