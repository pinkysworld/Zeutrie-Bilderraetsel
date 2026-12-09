# Die Brücke zur Web-App wird per Reflexion aus JavaScript aufgerufen.
-keepclassmembers class com.michelpicker.zeutrie.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
