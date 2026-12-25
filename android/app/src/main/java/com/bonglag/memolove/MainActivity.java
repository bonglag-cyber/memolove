package com.bonglag.memolove;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.BufferedWriter;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

/**
 * MEMOLOVE 메모장을 전체화면 WebView로 감싸는 메인 액티비티.
 * - 루트 index.html을 WebViewAssetLoader(https://appassets.androidplatform.net)로 로드
 * - 상태표시줄·내비게이션 바를 숨기는 몰입형 전체화면(Immersive Sticky)
 * - 외부 링크는 기본 브라우저/외부 앱으로 연결
 */
public class MainActivity extends Activity {

    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + APP_HOST + "/assets/index.html";
    private static final int REQUEST_FILE_CHOOSER = 1001;
    private static final int REQUEST_CREATE_BACKUP_DOCUMENT = 1002;
    private static final String BACKUP_TEMP_NAME = "memolove_backup_export.json";
    private static final String BACKUP_PROVIDER_AUTHORITY = "com.bonglag.memolove.fileprovider";

    // RSS 피드/원문 조회용 백그라운드 실행기 (동시 최대 3개)
    private final ExecutorService rssExecutor = Executors.newFixedThreadPool(3);
    private static final int RSS_MAX_FEED_BYTES = 3 * 1024 * 1024;
    private static final int RSS_MAX_PAGE_BYTES = 2 * 1024 * 1024;
    private static final int RSS_TIMEOUT_MS = 12000;

    private FrameLayout rootLayout;
    private WebView webView;
    private View customView;
    private ValueCallback<Uri[]> filePathCallback;

    // JSON 백업 내보내기(SAF 저장 · ACTION_SEND 공유)용 실행기와 상태
    private final ExecutorService backupExecutor = Executors.newSingleThreadExecutor();
    private final Object backupLock = new Object();
    private File backupTempFile;
    private BufferedWriter backupWriter;
    private String backupLastError;
    private String pendingBackupRequestId;
    private String pendingBackupFileName;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 몰입형 전체화면: 콘텐츠를 시스템 바·노치 영역까지 확장하고
        // 상태표시줄/내비게이션 바는 숨긴다 (스와이프 시 일시적으로만 표시).
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        hideSystemBars();

        rootLayout = new FrameLayout(this);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#fdfbf7")); // 종이 배경색 (로딩 중 흰 깜빡임 방지)
        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(rootLayout);

        // 키보드가 올라올 때 입력창이 가려지지 않도록 IME 높이만큼 아래 여백 확보 (Android 11+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            ViewCompat.setOnApplyWindowInsetsListener(rootLayout, (v, insets) -> {
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                v.setPadding(0, 0, 0, ime.bottom);
                return insets;
            });
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);   // localStorage에 메모 저장 (필수)
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false); // target="_blank" 링크를 같은 WebView로 받아 외부 브라우저로 처리
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                // https://appassets.androidplatform.net/assets/... 요청을 APK 내부 assets에서 제공
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost())) {
                    return false; // 앱 내부 페이지는 WebView에서 그대로 로드
                }
                openExternally(uri); // 외부 링크(http/https/mailto/tel/intent 등)는 외부 앱으로
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                // 사진 삽입 / JSON 백업 불러오기용 <input type="file">
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = buildFileChooserIntent(params);
                try {
                    startActivityForResult(intent, REQUEST_FILE_CHOOSER);
                    return true;
                } catch (ActivityNotFoundException e) {
                    // 일부 기기에서 ACTION_OPEN_DOCUMENT 를 처리할 앱이 없으면 GET_CONTENT 로 재시도
                    try {
                        Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                        fallback.addCategory(Intent.CATEGORY_OPENABLE);
                        fallback.setType("*/*");
                        fallback.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                        startActivityForResult(fallback, REQUEST_FILE_CHOOSER);
                        return true;
                    } catch (ActivityNotFoundException e2) {
                        filePathCallback = null;
                        return false;
                    }
                }
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                // 페이지의 전체화면 버튼(Fullscreen API) 지원
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                webView.setVisibility(View.GONE);
                rootLayout.addView(customView, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                hideSystemBars();
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) {
                    return;
                }
                rootLayout.removeView(customView);
                customView = null;
                webView.setVisibility(View.VISIBLE);
                hideSystemBars();
            }
        });

        // RSS 피드 조회·외부 브라우저 열기 브리지 (window.AndroidRSS)
        webView.addJavascriptInterface(new RSSBridge(), "AndroidRSS");
        // JSON 백업 내보내기 브리지 (window.AndroidBackup — SAF 저장 · 다른 앱으로 공유)
        webView.addJavascriptInterface(new BackupBridge(), "AndroidBackup");

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    /**
     * 파일 선택기 인텐트 구성.
     * EPUB(.epub)·TXT(.txt)·JSON 처럼 확장자 기반 형식은 기기 파일 관리자가 MIME 을
     * application/octet-stream 등으로 다르게 보고하는 경우가 있어, 그런 입력은
     * 모든 파일을 고를 수 있게 열고 형식 검사는 페이지 스크립트에서 한다.
     * 사진 전용 입력(image)은 이미지 필터를 그대로 유지한다.
     */
    private Intent buildFileChooserIntent(WebChromeClient.FileChooserParams params) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        String[] acceptTypes = params != null ? params.getAcceptTypes() : null;
        boolean needsAnyFile = false;
        if (acceptTypes == null || acceptTypes.length == 0) {
            needsAnyFile = true;
        } else {
            for (String type : acceptTypes) {
                if (type == null) continue;
                String t = type.trim().toLowerCase(Locale.US);
                if (t.isEmpty() || t.equals("*/*") || t.contains("epub") || t.contains("text/")
                        || t.contains("json") || t.contains("octet-stream") || t.contains("html")) {
                    needsAnyFile = true;
                    break;
                }
            }
        }
        if (needsAnyFile) {
            intent.setType("*/*");
        } else {
            intent.setType(acceptTypes[0]);
            if (acceptTypes.length > 1) {
                intent.putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes);
            }
        }
        return intent;
    }

    /** 몰입형 전체화면(Immersive Sticky) 적용 */
    private void hideSystemBars() {
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }

    /** appassets 외부의 링크를 기본 브라우저/외부 앱으로 연다 */
    private void openExternally(Uri uri) {
        String scheme = uri.getScheme();
        if (scheme == null) {
            return;
        }
        try {
            Intent intent;
            if ("intent".equals(scheme)) {
                intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
            } else {
                intent = new Intent(Intent.ACTION_VIEW, uri);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception ignored) {
            // 열 수 있는 외부 앱이 없으면 조용히 무시
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
        }
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            return; // 전체화면 보기 중에는 페이지가 닫도록 둔다
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_CREATE_BACKUP_DOCUMENT) {
            handleBackupDocumentResult(resultCode, data);
            return;
        }
        if (requestCode == REQUEST_FILE_CHOOSER) {
            if (filePathCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK && data != null) {
                    ClipData clipData = data.getClipData();
                    if (clipData != null) {
                        results = new Uri[clipData.getItemCount()];
                        for (int i = 0; i < clipData.getItemCount(); i++) {
                            results[i] = clipData.getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    }
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }


    // ------------------------------------------------------------------
    // JSON 백업 내보내기 (window.AndroidBackup)
    //   JS가 JSON 문자열을 128K 문자씩 청크로 보내 캐시 임시 파일에 UTF-8로 기록한 뒤
    //   finishSave(requestId, fileName) → SAF(ACTION_CREATE_DOCUMENT)로 사용자가 고른 위치에 저장
    //   finishShare(requestId, fileName) → ACTION_SEND(FileProvider)로 다른 앱에 공유
    //   결과는 window.__onBackupResult(requestId, {ok, canceled, error, fileName})로 돌려준다.
    //   ※ WebView의 <a download>·blob: 다운로드는 Android WebView에서 아무 반응 없이 실패하므로
    //     네이티브 저장 대화상자로 대신한다.
    // ------------------------------------------------------------------
    private void handleBackupDocumentResult(int resultCode, Intent data) {
        final String requestId;
        final String fileName;
        synchronized (backupLock) {
            requestId = pendingBackupRequestId;
            fileName = pendingBackupFileName;
            pendingBackupRequestId = null;
        }
        if (requestId == null) return;
        if (resultCode == RESULT_OK && data != null && data.getData() != null) {
            final Uri dest = data.getData();
            final File src = backupTempFile;
            backupExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    try {
                        copyBackupFileToUri(src, dest);
                        String displayName = resolveBackupDisplayName(dest, fileName);
                        JSONObject res = new JSONObject();
                        res.put("ok", true);
                        res.put("fileName", displayName == null ? "" : displayName);
                        deliverBackupResult(requestId, res);
                    } catch (Exception e) {
                        deliverBackupResult(requestId, backupErrorResult(safeMessage(e)));
                    } finally {
                        deleteBackupTemp(src);
                    }
                }
            });
        } else {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", false);
                res.put("canceled", true);
            } catch (Exception ignored) { }
            deliverBackupResult(requestId, res);
        }
    }

    /** 백업 임시 파일을 둘 캐시 하위 폴더(FileProvider backup_paths.xml 과 일치) */
    private File ensureBackupDir() {
        File dir = new File(getCacheDir(), "backup");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** 캐시 임시 파일(UTF-8 JSON)을 SAF가 돌려준 content:// 위치로 복사한다. */
    private void copyBackupFileToUri(File src, Uri dest) throws IOException {
        if (src == null || !src.exists()) throw new IOException("백업 파일이 없습니다.");
        InputStream in = null;
        OutputStream out = null;
        try {
            in = new FileInputStream(src);
            out = openBackupOutput(dest);
            if (out == null) throw new IOException("저장 위치를 열 수 없습니다.");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
        } finally {
            if (in != null) { try { in.close(); } catch (Exception ignored) { } }
            if (out != null) { try { out.close(); } catch (Exception ignored) { } }
        }
    }

    /** SAF 저장 위치를 연다. 일부 파일 제공자는 "wt" 모드를 거부하므로 "w"로 한 번 더 시도한다. */
    private OutputStream openBackupOutput(Uri dest) throws IOException {
        try {
            OutputStream out = getContentResolver().openOutputStream(dest, "wt");
            if (out != null) return out;
        } catch (Exception ignored) { }
        return getContentResolver().openOutputStream(dest, "w");
    }

    private String resolveBackupDisplayName(Uri uri, String fallback) {
        Cursor cursor = null;
        try {
            cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) return name.trim();
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) { try { cursor.close(); } catch (Exception ignored) { } }
        }
        return fallback;
    }

    private void deleteBackupTemp(File file) {
        try { if (file != null && file.exists()) file.delete(); } catch (Exception ignored) { }
    }

    private void closeBackupWriterLocked() {
        if (backupWriter != null) {
            try { backupWriter.flush(); } catch (Exception ignored) { }
            try { backupWriter.close(); } catch (Exception ignored) { }
            backupWriter = null;
        }
    }

    private void deliverBackupResult(final String requestId, final JSONObject res) {
        final WebView wv = webView;
        if (wv == null || requestId == null) return;
        String json = res == null ? "{}" : res.toString();
        json = json.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        final String payload = json;
        wv.post(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "(window.__onBackupResult && window.__onBackupResult("
                                    + JSONObject.quote(requestId) + "," + payload + "))",
                            null);
                }
            }
        });
    }

    private JSONObject backupErrorResult(String message) {
        JSONObject res = new JSONObject();
        try {
            res.put("ok", false);
            res.put("error", message == null ? "" : message);
        } catch (Exception ignored) { }
        return res;
    }

    private static String safeMessage(Throwable e) {
        if (e == null) return "";
        String m = e.getMessage();
        if (m == null || m.trim().isEmpty()) m = e.getClass().getSimpleName();
        return m;
    }

    private static String sanitizeBackupFileName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (name.isEmpty()) name = "memo_backup.json";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c == '/' || c == '\\' || c == ':' || c == '*' || c == '?' || c == '"'
                    || c == '<' || c == '>' || c == '|' || c < 32) {
                sb.append('_');
            } else {
                sb.append(c);
            }
        }
        name = sb.toString().trim();
        if (name.isEmpty()) name = "memo_backup.json";
        if (!name.toLowerCase(Locale.US).endsWith(".json")) name += ".json";
        return name;
    }

    /** 웹(JavaScript)에서 window.AndroidBackup 으로 접근하는 JSON 백업 저장/공유 브리지 */
    public class BackupBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public boolean beginSave() {
            synchronized (backupLock) {
                closeBackupWriterLocked();
                backupLastError = null;
                try {
                    backupTempFile = new File(ensureBackupDir(), BACKUP_TEMP_NAME);
                    backupWriter = new BufferedWriter(
                            new OutputStreamWriter(new FileOutputStream(backupTempFile, false), StandardCharsets.UTF_8),
                            64 * 1024);
                    return true;
                } catch (Exception e) {
                    backupWriter = null;
                    backupLastError = safeMessage(e);
                    return false;
                }
            }
        }

        @JavascriptInterface
        public boolean appendChunk(String chunk) {
            synchronized (backupLock) {
                if (backupWriter == null) {
                    backupLastError = "백업 저장이 시작되지 않았습니다.";
                    return false;
                }
                try {
                    if (chunk != null && chunk.length() > 0) backupWriter.write(chunk);
                    return true;
                } catch (Exception e) {
                    backupLastError = safeMessage(e);
                    return false;
                }
            }
        }

        @JavascriptInterface
        public String getLastError() {
            synchronized (backupLock) {
                return backupLastError == null ? "" : backupLastError;
            }
        }

        @JavascriptInterface
        public void finishSave(final String requestId, final String fileName) {
            final File file;
            final String safeName;
            synchronized (backupLock) {
                closeBackupWriterLocked();
                file = backupTempFile;
                if (file == null || !file.exists()) {
                    deliverBackupResult(requestId, backupErrorResult("백업 파일을 준비하지 못했습니다."));
                    return;
                }
                pendingBackupRequestId = requestId;
                pendingBackupFileName = sanitizeBackupFileName(fileName);
                safeName = pendingBackupFileName;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE, safeName);
                    try {
                        startActivityForResult(intent, REQUEST_CREATE_BACKUP_DOCUMENT);
                    } catch (ActivityNotFoundException e) {
                        synchronized (backupLock) {
                            pendingBackupRequestId = null;
                        }
                        deliverBackupResult(requestId, backupErrorResult(
                                "파일 저장 화면을 열 수 없습니다. \"백업 파일 공유\"를 이용해 주세요."));
                    }
                }
            });
        }

        @JavascriptInterface
        public void finishShare(final String requestId, final String fileName) {
            File temp;
            final String safeName;
            synchronized (backupLock) {
                closeBackupWriterLocked();
                temp = backupTempFile;
                if (temp == null || !temp.exists()) {
                    deliverBackupResult(requestId, backupErrorResult("백업 파일을 준비하지 못했습니다."));
                    return;
                }
                pendingBackupFileName = sanitizeBackupFileName(fileName);
                safeName = pendingBackupFileName;
            }
            // 공유 대상 앱에 날짜가 들어간 파일명으로 보이도록 이름을 바꿔 둔다(실패하면 임시 파일 그대로).
            final File file;
            File named = new File(ensureBackupDir(), safeName);
            try {
                if (!named.getCanonicalPath().equals(temp.getCanonicalPath())) {
                    if (named.exists()) named.delete();
                    if (temp.renameTo(named)) {
                        synchronized (backupLock) { backupTempFile = named; }
                        temp = named;
                    }
                }
            } catch (Exception ignored) { }
            file = temp;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Uri uri = FileProvider.getUriForFile(MainActivity.this, BACKUP_PROVIDER_AUTHORITY, file);
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType("application/json");
                        send.putExtra(Intent.EXTRA_STREAM, uri);
                        send.putExtra(Intent.EXTRA_SUBJECT, safeName);
                        send.setClipData(ClipData.newRawUri(safeName, uri));
                        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        Intent chooser = Intent.createChooser(send, "백업 파일 공유");
                        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(chooser);
                        JSONObject res = new JSONObject();
                        res.put("ok", true);
                        res.put("opened", true);
                        res.put("fileName", safeName);
                        deliverBackupResult(requestId, res);
                    } catch (Exception e) {
                        deliverBackupResult(requestId, backupErrorResult(safeMessage(e)));
                    }
                }
            });
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
        hideSystemBars();
    }

    // ------------------------------------------------------------------
    // RSS 피드 네트워크 브리지 (window.AndroidRSS)
    //   fetchFeed(requestId, url) / fetchPage(requestId, url)
    //     → window.__onRssResult(requestId, {ok, text, contentType, charset, finalUrl, status})
    //   openExternal(url) → 폰 기본 브라우저(ACTION_VIEW)
    //   ※ 읽기 전용 조회만 하며 어떤 파일도 기기에 저장하지 않는다.
    // ------------------------------------------------------------------
    private void deliverRssResult(final String requestId, final JSONObject res) {
        final WebView wv = webView;
        if (wv == null) return;
        wv.post(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "(window.__onRssResult && window.__onRssResult("
                                    + JSONObject.quote(requestId) + "," + res.toString() + "))",
                            null);
                }
            }
        });
    }

    private void rssFetch(final String requestId, final String urlStr, final int maxBytes) {
        rssExecutor.execute(new Runnable() {
            @Override
            public void run() {
                JSONObject res = new JSONObject();
                HttpURLConnection conn = null;
                try {
                    String target = urlStr == null ? "" : urlStr.trim();
                    URL url = new URL(target);
                    String scheme = url.getProtocol();
                    if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
                        throw new IOException("http/https 주소만 열 수 있어요");
                    }
                    int code = 0;
                    for (int hop = 0; hop <= 5; hop++) {
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(RSS_TIMEOUT_MS);
                        conn.setReadTimeout(RSS_TIMEOUT_MS);
                        conn.setRequestMethod("GET");
                        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14; Mobile) MEMOLOVE/1.1.1");
                        conn.setRequestProperty("Accept", "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8");
                        conn.setRequestProperty("Accept-Encoding", "gzip");
                        conn.setRequestProperty("Accept-Language", "ko-KR,ko;q=0.9");
                        code = conn.getResponseCode();
                        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            conn = null;
                            if (loc == null || loc.trim().isEmpty()) throw new IOException("리다이렉트 주소가 없어요");
                            URL next = new URL(url, loc.trim());
                            String ns = next.getProtocol();
                            if (!"http".equalsIgnoreCase(ns) && !"https".equalsIgnoreCase(ns)) {
                                throw new IOException("허용되지 않는 주소예요");
                            }
                            url = next;
                            continue;
                        }
                        break;
                    }
                    if (conn == null) throw new IOException("연결하지 못했어요");
                    if (code < 200 || code >= 300) throw new IOException("HTTP " + code);

                    InputStream in = conn.getInputStream();
                    String encHeader = conn.getContentEncoding();
                    if (encHeader != null && encHeader.toLowerCase(Locale.US).contains("gzip")) {
                        in = new GZIPInputStream(in);
                    }
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n, total = 0;
                    while ((n = in.read(buf)) > 0) {
                        total += n;
                        if (total > maxBytes) {
                            in.close();
                            throw new IOException("파일이 너무 커요 (최대 " + (maxBytes / (1024 * 1024)) + "MB)");
                        }
                        bos.write(buf, 0, n);
                    }
                    in.close();
                    byte[] bytes = bos.toByteArray();
                    String contentType = conn.getContentType();
                    Charset cs = detectCharset(bytes, contentType);
                    res.put("ok", true);
                    res.put("text", new String(bytes, cs));
                    res.put("contentType", contentType == null ? "" : contentType);
                    res.put("charset", cs.name());
                    res.put("finalUrl", url.toString());
                    res.put("status", code);
                } catch (Exception e) {
                    try {
                        res.put("ok", false);
                        res.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
                    } catch (Exception ignored) { }
                } finally {
                    if (conn != null) conn.disconnect();
                }
                deliverRssResult(requestId, res);
            }
        });
    }

    /** Content-Type 헤더 · BOM · XML/HTML encoding 선언에서 문자셋 판별 (UTF-8 / EUC-KR·CP949 / UTF-16) */
    private Charset detectCharset(byte[] bytes, String contentType) {
        try {
            if (bytes.length >= 3 && (bytes[0] & 0xFF) == 0xEF && (bytes[1] & 0xFF) == 0xBB && (bytes[2] & 0xFF) == 0xBF)
                return StandardCharsets.UTF_8;
            if (bytes.length >= 2 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xFE)
                return StandardCharsets.UTF_16LE;
            if (bytes.length >= 2 && (bytes[0] & 0xFF) == 0xFE && (bytes[1] & 0xFF) == 0xFF)
                return StandardCharsets.UTF_16BE;
            String name = null;
            if (contentType != null) {
                Matcher m = Pattern.compile("charset\\s*=\\s*[\"']?\\s*([\\w.:-]+)", Pattern.CASE_INSENSITIVE).matcher(contentType);
                if (m.find()) name = m.group(1);
            }
            if (name == null) {
                int n = Math.min(bytes.length, 2048);
                String head = new String(bytes, 0, n, StandardCharsets.ISO_8859_1);
                Matcher mx = Pattern.compile("<\\?xml[^>]*encoding\\s*=\\s*[\"']([\\w.:-]+)[\"']", Pattern.CASE_INSENSITIVE).matcher(head);
                if (mx.find()) name = mx.group(1);
                else {
                    Matcher mm = Pattern.compile("<meta[^>]+charset\\s*=\\s*[\"']?\\s*([\\w.:-]+)", Pattern.CASE_INSENSITIVE).matcher(head);
                    if (mm.find()) name = mm.group(1);
                }
            }
            if (name != null) {
                String c = name.trim().toLowerCase(Locale.US);
                if (c.equals("euc-kr") || c.equals("euckr") || c.equals("ks_c_5601-1987") || c.equals("ksc5601")
                        || c.equals("cp949") || c.equals("ms949") || c.equals("windows-949") || c.equals("x-windows-949")
                        || c.equals("uhc") || c.equals("ksx1001")) {
                    return Charset.forName("EUC-KR");
                }
                try { return Charset.forName(name.trim()); } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
        return StandardCharsets.UTF_8;
    }

    /** 웹(JavaScript)에서 window.AndroidRSS 로 접근하는 RSS/원문 브리지 */
    public class RSSBridge {
        @JavascriptInterface
        public void fetchFeed(final String requestId, final String url) {
            rssFetch(requestId, url, RSS_MAX_FEED_BYTES);
        }

        @JavascriptInterface
        public void fetchPage(final String requestId, final String url) {
            rssFetch(requestId, url, RSS_MAX_PAGE_BYTES);
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            if (url == null) return;
            final String u = url.trim();
            if (!(u.startsWith("http://") || u.startsWith("https://"))) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    openExternally(Uri.parse(u));
                }
            });
        }

        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }
    }

    @Override
    protected void onDestroy() {
        try { rssExecutor.shutdownNow(); } catch (Exception ignored) { }
        try { backupExecutor.shutdownNow(); } catch (Exception ignored) { }
        synchronized (backupLock) { closeBackupWriterLocked(); }
        deleteBackupTemp(backupTempFile);
        if (webView != null) {
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
