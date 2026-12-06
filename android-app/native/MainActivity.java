package com.agrogold.sales;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/** تطبيق أجرو جولد — يعرض النظام نفسه (نسخة طبق الأصل) مع تكامل أندرويد. */
public class MainActivity extends BridgeActivity {

    private long lastBackAt = 0L;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AgroGoldPlugin.class);
        super.onCreate(savedInstanceState);

        final Window window = getWindow();
        // شريط الحالة والتنقل باللون الأبيض مع أيقونات داكنة (مثل الموقع)
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.WHITE);
        window.setNavigationBarColor(Color.WHITE);
        window.getDecorView().setBackgroundColor(Color.WHITE);
        WindowInsetsControllerCompat ctl = WindowCompat.getInsetsController(window, window.getDecorView());
        ctl.setAppearanceLightStatusBars(true);
        ctl.setAppearanceLightNavigationBars(true);

        final WebView webView = getBridge().getWebView();
        webView.setBackgroundColor(Color.WHITE);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        // المحتوى لا يدخل تحت شريط الحالة/التنقل، ويرتفع فوق لوحة المفاتيح
        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            ViewGroup.LayoutParams raw = v.getLayoutParams();
            if (raw instanceof ViewGroup.MarginLayoutParams) {
                ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) raw;
                lp.topMargin = bars.top;
                lp.leftMargin = bars.left;
                lp.rightMargin = bars.right;
                lp.bottomMargin = Math.max(bars.bottom, ime.bottom);
                v.setLayoutParams(lp);
            }
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(webView);

        // ملفات PDF والمرفقات تُفتح في عارض الجوال
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null || url.startsWith("blob:") || url.startsWith("data:")) return;
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (ActivityNotFoundException e) {
                Toast.makeText(this, "لا يوجد تطبيق لفتح هذا الملف", Toast.LENGTH_SHORT).show();
            }
        });

        // زر الرجوع: يغلق النافذة المفتوحة ← يعود للرئيسية ← ضغطتان للخروج
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){try{var e=new CustomEvent('agrogold:back',{cancelable:true});" +
                    "return window.dispatchEvent(e)?'exit':'handled';}catch(x){return 'exit';}})()",
                    result -> {
                        if (result != null && result.contains("handled")) return;
                        long now = System.currentTimeMillis();
                        if (now - lastBackAt < 2000) {
                            finish();
                        } else {
                            lastBackAt = now;
                            Toast.makeText(MainActivity.this, "اضغط رجوع مرة أخرى للخروج", Toast.LENGTH_SHORT).show();
                        }
                    });
            }
        });
    }
}
