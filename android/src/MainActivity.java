package com.buzhongyiqitang.jingfang;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String PAGE = "https://appassets.androidplatform.net/assets/index.html";
    private static final int OPEN = 1, CREATE = 2;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView page;
    private ValueCallback<Uri[]> chooser;
    private Document pending;
    private boolean checkingBack, startupFailed;

    @SuppressWarnings("deprecation")
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 30) {
            if (Build.VERSION.SDK_INT < 35) getWindow().setDecorFitsSystemWindows(false);
            WindowManager.LayoutParams params = getWindow().getAttributes();
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            getWindow().setAttributes(params);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        // 旧版系统沿用非全屏 decor 和 adjustResize，避免再次扣除状态栏和键盘高度。
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        try {
            page = new WebView(this);
            configurePage(page);
            root.addView(page);
            page.loadUrl(PAGE);
            page.postDelayed(() -> checkStartup(0), 1500);
        } catch (RuntimeException unavailable) {
            showStartupError();
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @SuppressWarnings("deprecation")
    private void configurePage(WebView view) {
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setBlockNetworkLoads(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setSupportMultipleWindows(true); // WebChromeClient 默认拒绝新窗口。
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setUseWideViewPort(true);
        CookieManager.getInstance().setAcceptCookie(false);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        view.setWebViewClient(new OfflinePage());
        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView source, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (!trusted() || pending != null || chooser != null || params.getMode() != FileChooserParams.MODE_OPEN) {
                    callback.onReceiveValue(null);
                    return true;
                }
                chooser = callback;
                // .jfgraph 没有已注册的 MIME；工程校验由页面统一处理。
                try {
                    startActivityForResult(documentIntent(Intent.ACTION_OPEN_DOCUMENT, "*/*"), OPEN);
                } catch (RuntimeException e) {
                    choose(null);
                    toast("无法打开系统文档选择器。请检查系统文件管理器是否可用。");
                }
                return true;
            }
        });
        view.addJavascriptInterface(new SaveBridge(), "JingfangAndroid");
    }

    private final class OfflinePage extends WebViewClient {
        // 初始地址由宿主加载。此后链接、重定向、外部协议均不交给系统浏览器。
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (request.isForMainFrame() && "GET".equals(request.getMethod())
                    && PAGE.equals(request.getUrl().toString())) {
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Content-Security-Policy", "frame-src 'none'; frame-ancestors 'none'; object-src 'none'; connect-src 'none'");
                try {
                    return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers,
                            getAssets().open("index.html"));
                } catch (IOException missing) {
                    runOnUiThread(MainActivity.this::showStartupError);
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null,
                    new ByteArrayInputStream(new byte[0]));
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showStartupError();
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view == page) {
                page = null;
                if (view.getParent() instanceof FrameLayout) ((FrameLayout) view.getParent()).removeView(view);
                view.destroy();
                showStartupError();
            }
            return true;
        }
    }

    private boolean trusted() {
        return page != null && !isFinishing() && !isDestroyed() && !startupFailed && PAGE.equals(page.getUrl());
    }

    private void checkStartup(int tries) {
        if (page == null || isFinishing() || startupFailed) return;
        page.evaluateJavascript("document.body && document.body.dataset.ready", result -> {
            if (page == null || isFinishing() || "\"true\"".equals(result)) return;
            if ("\"error\"".equals(result) || tries >= 9) showStartupError();
            else page.postDelayed(() -> checkStartup(tries + 1), 1500);
        });
    }

    private void showStartupError() {
        if (startupFailed || isFinishing() || isDestroyed()) return;
        startupFailed = true;
        new AlertDialog.Builder(this).setTitle("方剂图谱无法运行")
                .setMessage("请检查可用空间，并将 Android 系统 WebView 或 Chrome 更新至 124 或更高版本，再重新打开。请勿清除应用数据，以免丢失草稿。")
                .setPositiveButton("关闭应用", (dialog, which) -> finish()).setCancelable(false).show();
    }

    private Intent documentIntent(String action, String type) {
        return new Intent(action).setType(type).addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_LOCAL_ONLY, true);
    }

    private void choose(Uri uri) {
        ValueCallback<Uri[]> callback = chooser;
        chooser = null;
        if (callback != null) callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
    }

    public final class SaveBridge {
        @JavascriptInterface public void save(String id, String filename, String text) {
            if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) return;
            runOnUiThread(() -> {
                if (!trusted()) return;
                if (pending != null || chooser != null) {
                    reply(id, "error", "请先完成当前文件操作。");
                    return;
                }
                try {
                    pending = new Document(id, filename, text);
                    startActivityForResult(documentIntent(Intent.ACTION_CREATE_DOCUMENT, pending.mime)
                            .putExtra(Intent.EXTRA_TITLE, pending.name), CREATE);
                } catch (IllegalArgumentException invalid) {
                    pending = null;
                    reply(id, "error", "请检查文件名及工程内容，文件不能超过 24 MB。");
                } catch (RuntimeException unavailable) {
                    pending = null;
                    reply(id, "error", "无法打开系统保存窗口，请检查文件管理器是否可用。");
                }
            });
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri uri = data == null ? null : data.getData();
        boolean valid = result == RESULT_OK && uri != null && "content".equals(uri.getScheme())
                && uri.getAuthority() != null;
        if (request == OPEN) {
            choose(valid && trusted() ? uri : null);
            if (!valid && result != RESULT_CANCELED) toast("文档选择无效，请重新选择工程。");
        } else if (request == CREATE && pending == null && result == RESULT_OK) {
            // 系统可能在文件选择时回收 Activity；没有原快照就不能向返回的 URI 写入。
            new AlertDialog.Builder(this).setTitle("保存已中断")
                    .setMessage("系统重新启动了图谱。刚才选择的文件可能为空，请核对恢复的内容，再另存一份工程。")
                    .setPositiveButton("返回图谱", null).show();
        } else if (request == CREATE && pending != null) {
            Document doc = pending;
            if (!valid) {
                pending = null;
                if (result == RESULT_CANCELED) reply(doc.id, "cancel", "");
                else reply(doc.id, "error", "未获得有效的保存位置。请重新选择。");
                return;
            }
            io.execute(() -> {
                try {
                    doc.writeAndCheck(getContentResolver(), uri);
                    runOnUiThread(() -> complete(doc, "ok", ""));
                } catch (IOException | RuntimeException e) {
                    runOnUiThread(() -> complete(doc, "error", "无法确认文件完整写入。请检查剩余空间并另选本机目录保存。"));
                }
            });
        }
    }

    private void complete(Document doc, String status, String message) {
        if (pending != doc) return;
        pending = null;
        reply(doc.id, status, message);
    }

    private void reply(String id, String status, String message) {
        if (trusted()) page.evaluateJavascript("window.dispatchEvent(new CustomEvent('jf-native-save',{detail:{id:"
                + JSONObject.quote(id) + ",status:" + JSONObject.quote(status) + ",message:"
                + JSONObject.quote(message) + "}}))", null);
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { back(); }

    private void back() {
        if (checkingBack || isFinishing()) return;
        if (pending != null || chooser != null) {
            toast("请等待文件操作完成。");
            return;
        }
        if (!trusted()) { finish(); return; }
        checkingBack = true;
        page.evaluateJavascript("typeof window.jfAndroidBack==='function' ? window.jfAndroidBack() : 'dirty'", result -> {
            checkingBack = false;
            if (!trusted() || "\"handled\"".equals(result)) return;
            if ("\"exit\"".equals(result)) { finish(); return; }
            new AlertDialog.Builder(this).setTitle("还有修改未保存")
                    .setMessage("退出可能丢失未保存的内容。建议先返回图谱，将修改保存为工程。")
                    .setNegativeButton("继续编辑", null)
                    .setPositiveButton("仍然退出", (dialog, which) -> finish()).show();
        });
    }

    private void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }

    @Override protected void onDestroy() {
        io.shutdown();
        pending = null;
        if (page != null) {
            choose(null);
            if (page.getParent() instanceof FrameLayout) ((FrameLayout) page.getParent()).removeView(page);
            page.removeJavascriptInterface("JingfangAndroid");
            page.destroy();
            page = null;
        }
        super.onDestroy();
    }
}
