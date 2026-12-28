package com.cadence.remote;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends Activity {

    private static final String PREFS_NAME = "cadence_remote_prefs";
    private static final String KEY_LAST_URL = "last_host_url";
    private static final String KEY_LAST_NAME = "last_host_name";
    private static final int DEFAULT_PORT = 4173;
    private static final int DISCOVERY_PORT = 4174;
    private static final String DISCOVERY_PROBE = "CADENCE_DISCOVER";

    private static final int COLOR_BG = Color.parseColor("#08090D");
    private static final int COLOR_CARD = Color.parseColor("#111520");
    private static final int COLOR_CARD_BORDER = Color.parseColor("#24FFFFFF");
    private static final int COLOR_INPUT_BG = Color.parseColor("#161B29");
    private static final int COLOR_ACCENT = Color.parseColor("#38BDF8");
    private static final int COLOR_TEXT = Color.parseColor("#F8FAFC");
    private static final int COLOR_MUTED = Color.parseColor("#94A3B8");
    private static final int COLOR_GREEN = Color.parseColor("#34D399");
    private static final int COLOR_ERROR = Color.parseColor("#FDA4AF");

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final AtomicInteger scanGeneration = new AtomicInteger(0);
    private final Map<String, DiscoveredHost> discoveredHosts =
            Collections.synchronizedMap(new LinkedHashMap<String, DiscoveredHost>());

    private FrameLayout rootLayout;
    private WebView webView;
    private ScrollView discoveryScroll;
    private LinearLayout discoveryColumn;
    private LinearLayout discoveredListLayout;
    private ProgressBar scanSpinner;
    private TextView statusText;
    private TextView manualErrorText;
    private EditText manualIpInput;
    private Button scanAgainButton;

    private LinearLayout errorOverlay;
    private TextView errorDetailText;

    private volatile String currentHostUrl = "";
    private volatile String currentHostName = "Cadence PC";
    private boolean mainFrameFailed = false;

    private static final class DiscoveredHost {
        final String hostname;
        final String ip;
        final int port;
        final String url;

        DiscoveredHost(String hostname, String ip, int port, String url) {
            this.hostname = hostname;
            this.ip = ip;
            this.port = port;
            this.url = url;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureEdgeToEdgeDarkChrome();
        buildUi();
        setContentView(rootLayout);
        attemptAutoReconnectOrDiscover();
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        updateDiscoveryColumnWidth();
    }

    @Override
    protected void onDestroy() {
        scanGeneration.incrementAndGet();
        mainHandler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        if (webView != null) {
            webView.removeJavascriptInterface("CadenceAndroid");
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private boolean isWebViewActive() {
        return webView != null
                && webView.getVisibility() == View.VISIBLE
                && (errorOverlay == null || errorOverlay.getVisibility() != View.VISIBLE);
    }

    private boolean isActivityAlive() {
        return !isFinishing() && !isDestroyed();
    }

    private void postUi(final Runnable task) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                if (!isActivityAlive()) return;
                task.run();
            }
        });
    }

    private void runAsync(Runnable task) {
        if (executor.isShutdown()) return;
        try {
            executor.execute(task);
        } catch (RejectedExecutionException ignored) {
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (isWebViewActive()) {
            if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
                dispatchNativeVolume(0.06);
                return true;
            }
            if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
                dispatchNativeVolume(-0.06);
                return true;
            }
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (isWebViewActive()
                && (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            return true;
        }
        return super.onKeyUp(keyCode, event);
    }

    @Override
    public void onBackPressed() {
        if (errorOverlay != null && errorOverlay.getVisibility() == View.VISIBLE) {
            showDiscoveryScreen(true);
            return;
        }
        if (webView != null && webView.getVisibility() == View.VISIBLE) {
            if (webView.canGoBack()) {
                webView.goBack();
                return;
            }
            showDiscoveryScreen(true);
            return;
        }
        super.onBackPressed();
    }

    private void configureEdgeToEdgeDarkChrome() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(COLOR_BG);
        window.setNavigationBarColor(COLOR_BG);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void buildUi() {
        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(COLOR_BG);

        // 1. Full-screen WebView
        webView = new WebView(this);
        webView.setBackgroundColor(COLOR_BG);
        webView.setVisibility(View.GONE);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new CadenceAndroidBridge(), "CadenceAndroid");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri == null) return true;
                if (isSameHostAndPort(uri, currentHostUrl)) {
                    return false;
                }
                String scheme = uri.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                    }
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!mainFrameFailed && errorOverlay != null) {
                    errorOverlay.setVisibility(View.GONE);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    mainFrameFailed = true;
                    String desc = error != null && error.getDescription() != null
                            ? error.getDescription().toString()
                            : "Unable to reach Cadence PC.";
                    showWebErrorOverlay("Could not load " + currentHostName + " (" + desc + ")");
                }
            }
        });

        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        // 2. Clean Dark Native Error Overlay (replaces ugly default WebView error page)
        errorOverlay = new LinearLayout(this);
        errorOverlay.setOrientation(LinearLayout.VERTICAL);
        errorOverlay.setGravity(Gravity.CENTER);
        errorOverlay.setBackgroundColor(Color.parseColor("#EE08090D"));
        errorOverlay.setPadding(dp(28), dp(28), dp(28), dp(28));
        errorOverlay.setVisibility(View.GONE);

        LinearLayout errCard = createGlassCard();
        errCard.setOrientation(LinearLayout.VERTICAL);
        errCard.setPadding(dp(24), dp(24), dp(24), dp(24));

        TextView errTitle = new TextView(this);
        errTitle.setText("Connection Lost");
        errTitle.setTextColor(COLOR_TEXT);
        errTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        errTitle.setTypeface(Typeface.DEFAULT_BOLD);
        errCard.addView(errTitle);

        errorDetailText = new TextView(this);
        errorDetailText.setTextColor(COLOR_MUTED);
        errorDetailText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        errorDetailText.setPadding(0, dp(8), 0, dp(20));
        errCard.addView(errorDetailText);

        Button retryBtn = createPrimaryButton("Retry Connection");
        retryBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (!currentHostUrl.isEmpty()) {
                    openRemoteInWebView(currentHostUrl, currentHostName);
                } else {
                    showDiscoveryScreen(true);
                }
            }
        });
        errCard.addView(retryBtn);

        Button switchBtn = createSecondaryButton("Switch PC");
        LinearLayout.LayoutParams switchLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        switchLp.topMargin = dp(10);
        switchBtn.setLayoutParams(switchLp);
        switchBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                showDiscoveryScreen(true);
            }
        });
        errCard.addView(switchBtn);

        LinearLayout.LayoutParams errCardLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        errorOverlay.addView(errCard, errCardLp);

        rootLayout.addView(errorOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        // 3. Native Discovery & Startup Screen
        discoveryScroll = new ScrollView(this);
        discoveryScroll.setFillViewport(true);
        discoveryScroll.setBackgroundColor(COLOR_BG);

        LinearLayout centerWrapper = new LinearLayout(this);
        centerWrapper.setOrientation(LinearLayout.VERTICAL);
        centerWrapper.setGravity(Gravity.CENTER_HORIZONTAL);
        centerWrapper.setPadding(dp(20), dp(42), dp(20), dp(32));

        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        discoveryColumn = column;
        updateDiscoveryColumnWidth();

        // Brand Header
        TextView brandBadge = new TextView(this);
        brandBadge.setText("CADENCE REMOTE");
        brandBadge.setTextColor(COLOR_ACCENT);
        brandBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        brandBadge.setTypeface(Typeface.DEFAULT_BOLD);
        brandBadge.setLetterSpacing(0.14f);
        column.addView(brandBadge);

        TextView headline = new TextView(this);
        headline.setText("Connect to your PC");
        headline.setTextColor(COLOR_TEXT);
        headline.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        headline.setTypeface(Typeface.DEFAULT_BOLD);
        headline.setPadding(0, dp(6), 0, dp(4));
        column.addView(headline);

        TextView subtitle = new TextView(this);
        subtitle.setText("Make sure Cadence is open on your computer on the same Wi-Fi network.");
        subtitle.setTextColor(COLOR_MUTED);
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        subtitle.setPadding(0, 0, 0, dp(22));
        column.addView(subtitle);

        // Status Card + Discovered PCs
        LinearLayout discoveryCard = createGlassCard();
        discoveryCard.setOrientation(LinearLayout.VERTICAL);
        discoveryCard.setPadding(dp(18), dp(18), dp(18), dp(18));

        LinearLayout statusRow = new LinearLayout(this);
        statusRow.setOrientation(LinearLayout.HORIZONTAL);
        statusRow.setGravity(Gravity.CENTER_VERTICAL);

        scanSpinner = new ProgressBar(this, null, android.R.attr.progressBarStyleSmall);
        LinearLayout.LayoutParams spinLp = new LinearLayout.LayoutParams(dp(18), dp(18));
        spinLp.rightMargin = dp(10);
        scanSpinner.setLayoutParams(spinLp);
        statusRow.addView(scanSpinner);

        statusText = new TextView(this);
        statusText.setText("Searching Wi-Fi for Cadence PC…");
        statusText.setTextColor(COLOR_TEXT);
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        statusText.setTypeface(Typeface.DEFAULT_BOLD);
        statusRow.addView(statusText);

        discoveryCard.addView(statusRow);

        discoveredListLayout = new LinearLayout(this);
        discoveredListLayout.setOrientation(LinearLayout.VERTICAL);
        discoveredListLayout.setPadding(0, dp(14), 0, dp(6));
        discoveryCard.addView(discoveredListLayout);

        scanAgainButton = createSecondaryButton("Scan Again");
        LinearLayout.LayoutParams scanBtnLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        scanBtnLp.topMargin = dp(8);
        scanAgainButton.setLayoutParams(scanBtnLp);
        scanAgainButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                startUdpDiscovery();
            }
        });
        discoveryCard.addView(scanAgainButton);

        column.addView(discoveryCard);

        // Manual IP Card
        LinearLayout manualCard = createGlassCard();
        manualCard.setOrientation(LinearLayout.VERTICAL);
        manualCard.setPadding(dp(18), dp(18), dp(18), dp(18));
        LinearLayout.LayoutParams manualCardLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        manualCardLp.topMargin = dp(16);
        manualCard.setLayoutParams(manualCardLp);

        TextView manualLabel = new TextView(this);
        manualLabel.setText("Manual Address");
        manualLabel.setTextColor(COLOR_TEXT);
        manualLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        manualLabel.setTypeface(Typeface.DEFAULT_BOLD);
        manualCard.addView(manualLabel);

        TextView manualHint = new TextView(this);
        manualHint.setText("Enter your PC IP (e.g. 192.168.1.42 or 192.168.1.42:4173)");
        manualHint.setTextColor(COLOR_MUTED);
        manualHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        manualHint.setPadding(0, dp(4), 0, dp(12));
        manualCard.addView(manualHint);

        manualIpInput = new EditText(this);
        manualIpInput.setHint("192.168.1.42");
        manualIpInput.setHintTextColor(Color.parseColor("#64748B"));
        manualIpInput.setTextColor(COLOR_TEXT);
        manualIpInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        manualIpInput.setSingleLine(true);
        manualIpInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        manualIpInput.setImeOptions(EditorInfo.IME_ACTION_GO);
        manualIpInput.setPadding(dp(14), dp(12), dp(14), dp(12));
        GradientDrawable inputBg = new GradientDrawable();
        inputBg.setColor(COLOR_INPUT_BG);
        inputBg.setCornerRadius(dp(12));
        inputBg.setStroke(dp(1), COLOR_CARD_BORDER);
        manualIpInput.setBackground(inputBg);
        manualIpInput.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                    handleManualConnect();
                    return true;
                }
                return false;
            }
        });
        manualCard.addView(manualIpInput, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48)));

        manualErrorText = new TextView(this);
        manualErrorText.setTextColor(COLOR_ERROR);
        manualErrorText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        manualErrorText.setPadding(0, dp(8), 0, 0);
        manualErrorText.setVisibility(View.GONE);
        manualCard.addView(manualErrorText);

        Button connectManualBtn = createPrimaryButton("Connect");
        LinearLayout.LayoutParams connectLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        connectLp.topMargin = dp(12);
        connectManualBtn.setLayoutParams(connectLp);
        connectManualBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                handleManualConnect();
            }
        });
        manualCard.addView(connectManualBtn);

        column.addView(manualCard);

        centerWrapper.addView(column);
        discoveryScroll.addView(centerWrapper);
        rootLayout.addView(discoveryScroll, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void updateDiscoveryColumnWidth() {
        if (discoveryColumn == null) return;
        int avail = getResources().getDisplayMetrics().widthPixels - dp(40);
        int maxW = dp(520);
        int targetWidth = avail > maxW ? maxW : ViewGroup.LayoutParams.MATCH_PARENT;
        ViewGroup.LayoutParams lp = discoveryColumn.getLayoutParams();
        if (lp == null) {
            lp = new LinearLayout.LayoutParams(targetWidth, ViewGroup.LayoutParams.WRAP_CONTENT);
        } else {
            lp.width = targetWidth;
        }
        discoveryColumn.setLayoutParams(lp);
    }

    private void attemptAutoReconnectOrDiscover() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        final String savedUrl = normalizeHostUrl(prefs.getString(KEY_LAST_URL, ""));
        final String savedName = prefs.getString(KEY_LAST_NAME, "Cadence PC");

        if (savedUrl != null && !savedUrl.isEmpty()) {
            manualIpInput.setText(savedUrl.replaceFirst("^https?://", ""));
            statusText.setText("Reconnecting to " + savedName + "…");
            scanSpinner.setVisibility(View.VISIBLE);

            runAsync(new Runnable() {
                @Override
                public void run() {
                    final String verifiedName = probeLanInfo(savedUrl, 2000);
                    postUi(new Runnable() {
                        @Override
                        public void run() {
                            if (verifiedName != null) {
                                openRemoteInWebView(savedUrl, verifiedName);
                            } else {
                                statusText.setText("Last PC offline — searching Wi-Fi…");
                                startUdpDiscovery();
                            }
                        }
                    });
                }
            });
        } else {
            startUdpDiscovery();
        }
    }

    private void handleManualConnect() {
        final String raw = manualIpInput.getText().toString().trim();
        final String normalized = normalizeHostUrl(raw);
        if (normalized == null) {
            manualErrorText.setText("Enter a valid LAN IP such as 192.168.1.42 or 192.168.1.42:4173");
            manualErrorText.setVisibility(View.VISIBLE);
            return;
        }
        scanGeneration.incrementAndGet();
        manualErrorText.setVisibility(View.GONE);
        statusText.setText("Checking " + normalized.replaceFirst("^https?://", "") + "…");
        scanSpinner.setVisibility(View.VISIBLE);

        runAsync(new Runnable() {
            @Override
            public void run() {
                final String verifiedName = probeLanInfo(normalized, 2500);
                postUi(new Runnable() {
                    @Override
                    public void run() {
                        scanSpinner.setVisibility(View.GONE);
                        if (verifiedName != null) {
                            openRemoteInWebView(normalized, verifiedName);
                        } else {
                            manualErrorText.setText("No Cadence server responded at " + normalized + ". Make sure Cadence is running on that PC.");
                            manualErrorText.setVisibility(View.VISIBLE);
                            statusText.setText("Ready to scan Wi-Fi");
                        }
                    }
                });
            }
        });
    }

    private void startUdpDiscovery() {
        final int gen = scanGeneration.incrementAndGet();
        discoveredHosts.clear();
        renderDiscoveredHosts();
        statusText.setText("Searching Wi-Fi for Cadence PC…");
        scanSpinner.setVisibility(View.VISIBLE);
        scanAgainButton.setEnabled(false);

        runAsync(new Runnable() {
            @Override
            public void run() {
                WifiManager.MulticastLock multicastLock = null;
                DatagramSocket socket = null;
                try {
                    WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                    if (wifi != null) {
                        multicastLock = wifi.createMulticastLock("cadence_udp_discovery");
                        multicastLock.setReferenceCounted(true);
                        multicastLock.acquire();
                    }

                    socket = new DatagramSocket();
                    socket.setBroadcast(true);
                    socket.setSoTimeout(350);

                    byte[] probeBytes = DISCOVERY_PROBE.getBytes(StandardCharsets.UTF_8);
                    List<InetAddress> targets = collectBroadcastAddresses();

                    long startedAt = System.currentTimeMillis();
                    int wavesSent = 0;
                    byte[] recvBuf = new byte[4096];

                    while (scanGeneration.get() == gen && (System.currentTimeMillis() - startedAt) < 2800) {
                        long elapsed = System.currentTimeMillis() - startedAt;
                        if (wavesSent == 0 || (wavesSent == 1 && elapsed >= 700) || (wavesSent == 2 && elapsed >= 1450)) {
                            for (InetAddress target : targets) {
                                try {
                                    DatagramPacket out = new DatagramPacket(probeBytes, probeBytes.length, target, DISCOVERY_PORT);
                                    socket.send(out);
                                } catch (Exception ignored) {
                                }
                            }
                            wavesSent++;
                        }

                        try {
                            DatagramPacket in = new DatagramPacket(recvBuf, recvBuf.length);
                            socket.receive(in);
                            String payload = new String(in.getData(), in.getOffset(), in.getLength(), StandardCharsets.UTF_8).trim();
                            handleDiscoveryPacket(payload, in.getAddress(), gen);
                        } catch (SocketTimeoutException ignored) {
                            // Normal timeout to check next broadcast wave
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (socket != null) {
                        try {
                            socket.close();
                        } catch (Exception ignored) {
                        }
                    }
                    if (multicastLock != null && multicastLock.isHeld()) {
                        try {
                            multicastLock.release();
                        } catch (Exception ignored) {
                        }
                    }
                    if (scanGeneration.get() == gen) {
                        postUi(new Runnable() {
                            @Override
                            public void run() {
                                scanSpinner.setVisibility(View.GONE);
                                scanAgainButton.setEnabled(true);
                                int count = discoveredHosts.size();
                                if (count == 0) {
                                    statusText.setText("No Cadence PC found automatically");
                                } else if (count == 1) {
                                    statusText.setText("Found 1 Cadence PC on Wi-Fi");
                                } else {
                                    statusText.setText("Found " + count + " Cadence PCs on Wi-Fi");
                                }
                                renderDiscoveredHosts();
                            }
                        });
                    }
                }
            }
        });
    }

    private void handleDiscoveryPacket(String payload, InetAddress sender, final int gen) {
        if (scanGeneration.get() != gen) return;
        try {
            JSONObject obj = new JSONObject(payload);
            if (!"cadence".equalsIgnoreCase(obj.optString("app", ""))) return;

            String hostname = obj.optString("hostname", "Cadence PC");
            int port = obj.optInt("port", DEFAULT_PORT);
            if (port < 1 || port > 65535) return;

            String ip = "";
            if (sender instanceof Inet4Address) {
                ip = sender.getHostAddress();
            }
            if (ip == null || ip.isEmpty() || "0.0.0.0".equals(ip)) {
                JSONArray ips = obj.optJSONArray("ips");
                if (ips != null) {
                    for (int i = 0; i < ips.length(); i++) {
                        String candidate = ips.optString(i, "").trim();
                        if (!candidate.isEmpty() && !candidate.contains(":") && !"0.0.0.0".equals(candidate)) {
                            ip = candidate;
                            break;
                        }
                    }
                }
            }
            if ((ip == null || ip.isEmpty() || "0.0.0.0".equals(ip)) && sender != null) {
                String fallback = sender.getHostAddress();
                if (fallback != null && !fallback.isEmpty() && !"0.0.0.0".equals(fallback)) {
                    int zoneIdx = fallback.indexOf('%');
                    if (zoneIdx > 0) fallback = fallback.substring(0, zoneIdx);
                    ip = fallback;
                }
            }
            if (ip == null || ip.isEmpty()) return;

            String formattedHost = (ip.contains(":") && !ip.startsWith("[")) ? ("[" + ip + "]") : ip;
            String url = normalizeHostUrl("http://" + formattedHost + ":" + port);
            if (url == null) return;

            DiscoveredHost host = new DiscoveredHost(hostname, ip, port, url);
            boolean isNew = !discoveredHosts.containsKey(url);
            discoveredHosts.put(url, host);

            if (isNew) {
                postUi(new Runnable() {
                    @Override
                    public void run() {
                        renderDiscoveredHosts();
                    }
                });
            }
        } catch (Exception ignored) {
        }
    }

    private void renderDiscoveredHosts() {
        if (discoveredListLayout == null) return;
        discoveredListLayout.removeAllViews();

        List<DiscoveredHost> hosts;
        synchronized (discoveredHosts) {
            hosts = new ArrayList<DiscoveredHost>(discoveredHosts.values());
        }

        if (hosts.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setText("Discovered computers will appear here. You can also enter your PC IP below.");
            empty.setTextColor(COLOR_MUTED);
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            empty.setPadding(0, dp(4), 0, dp(6));
            discoveredListLayout.addView(empty);
            return;
        }

        for (final DiscoveredHost host : hosts) {
            Button btn = new Button(this);
            btn.setAllCaps(false);
            btn.setText("Connect to " + host.hostname + " · " + host.ip + ":" + host.port);
            btn.setTextColor(COLOR_TEXT);
            btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            btn.setTypeface(Typeface.DEFAULT_BOLD);
            btn.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            btn.setPadding(dp(16), dp(12), dp(16), dp(12));

            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor("#182234"));
            bg.setCornerRadius(dp(14));
            bg.setStroke(dp(1), COLOR_GREEN);
            btn.setBackground(bg);

            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(52));
            lp.bottomMargin = dp(8);
            btn.setLayoutParams(lp);

            btn.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    openRemoteInWebView(host.url, host.hostname);
                }
            });
            discoveredListLayout.addView(btn);
        }
    }

    private void openRemoteInWebView(String hostUrl, String hostName) {
        String cleanUrl = normalizeHostUrl(hostUrl);
        if (cleanUrl == null) return;
        scanGeneration.incrementAndGet();
        currentHostUrl = cleanUrl;
        currentHostName = (hostName != null && !hostName.isEmpty()) ? hostName : cleanUrl;
        mainFrameFailed = false;

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        prefs.edit()
                .putString(KEY_LAST_URL, cleanUrl)
                .putString(KEY_LAST_NAME, currentHostName)
                .apply();

        if (errorOverlay != null) errorOverlay.setVisibility(View.GONE);
        if (discoveryScroll != null) discoveryScroll.setVisibility(View.GONE);
        if (webView != null) {
            webView.setVisibility(View.VISIBLE);
            webView.loadUrl(cleanUrl + "/?remote=1&android=1");
        }
    }

    private void showDiscoveryScreen(boolean rescan) {
        if (errorOverlay != null) errorOverlay.setVisibility(View.GONE);
        if (webView != null) {
            webView.stopLoading();
            webView.loadUrl("about:blank");
            webView.clearHistory();
            webView.setVisibility(View.GONE);
        }
        if (discoveryScroll != null) {
            discoveryScroll.setVisibility(View.VISIBLE);
        }
        if (rescan) {
            startUdpDiscovery();
        }
    }

    private void showWebErrorOverlay(final String message) {
        postUi(new Runnable() {
            @Override
            public void run() {
                if (webView == null || webView.getVisibility() != View.VISIBLE) return;
                if (errorDetailText != null) {
                    errorDetailText.setText(message);
                }
                if (errorOverlay != null) {
                    errorOverlay.setVisibility(View.VISIBLE);
                }
            }
        });
    }

    private void dispatchNativeVolume(final double delta) {
        if (webView == null) return;
        final String js = "window.dispatchEvent(new CustomEvent('cadence-native-volume', { detail: { delta: " + delta + " } }));";
        postUi(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(js, null);
                }
            }
        });
    }

    private String probeLanInfo(String baseUrl, int timeoutMs) {
        HttpURLConnection conn = null;
        BufferedReader reader = null;
        try {
            URL url = new URL(baseUrl.replaceAll("/+$", "") + "/api/lan/info");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setUseCaches(false);
            if (conn.getResponseCode() != 200) return null;

            reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            char[] buf = new char[1024];
            int total = 0;
            final int maxChars = 16 * 1024;
            int n;
            while ((n = reader.read(buf)) != -1) {
                int toAppend = Math.min(n, maxChars - total);
                if (toAppend > 0) {
                    sb.append(buf, 0, toAppend);
                    total += toAppend;
                }
                if (total >= maxChars) break;
            }

            JSONObject json = new JSONObject(sb.toString());
            if (!"cadence".equalsIgnoreCase(json.optString("app", ""))) return null;
            return json.optString("hostname", "Cadence PC");
        } catch (Exception e) {
            return null;
        } finally {
            if (reader != null) {
                try {
                    reader.close();
                } catch (Exception ignored) {
                }
            }
            if (conn != null) conn.disconnect();
        }
    }

    private List<InetAddress> collectBroadcastAddresses() {
        Set<InetAddress> set = new LinkedHashSet<InetAddress>();
        try {
            set.add(InetAddress.getByName("255.255.255.255"));
        } catch (Exception ignored) {
        }
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (iface.isLoopback() || !iface.isUp()) continue;
                for (InterfaceAddress addr : iface.getInterfaceAddresses()) {
                    InetAddress bcast = addr.getBroadcast();
                    if (bcast instanceof Inet4Address) {
                        set.add(bcast);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return new ArrayList<InetAddress>(set);
    }

    private boolean isSameHostAndPort(Uri uri, String baseUrl) {
        if (uri == null || baseUrl == null || baseUrl.isEmpty()) return false;
        String scheme = uri.getScheme();
        if (!("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))) return false;
        try {
            URL base = new URL(baseUrl);
            String targetHost = uri.getHost();
            String baseHost = base.getHost();
            if (targetHost == null || baseHost == null) return false;
            if (!targetHost.equalsIgnoreCase(baseHost)) return false;

            int targetPort = uri.getPort();
            if (targetPort <= 0) {
                targetPort = "https".equalsIgnoreCase(scheme) ? 443 : 80;
            }
            int basePort = base.getPort();
            if (basePort <= 0) {
                basePort = "https".equalsIgnoreCase(base.getProtocol()) ? 443 : 80;
            }
            return targetPort == basePort && scheme.equalsIgnoreCase(base.getProtocol());
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isAllowedLanHost(String host) {
        if (host == null) return false;
        String lower = host.trim().toLowerCase(Locale.US);
        if (lower.isEmpty()) return false;
        if ("localhost".equals(lower)) return true;
        if (lower.endsWith(".local") && lower.length() > 6 && !lower.contains("..")) {
            return lower.matches("^[a-z0-9-]+(\\.[a-z0-9-]+)*\\.local$");
        }
        if (lower.startsWith("[") && lower.endsWith("]")) {
            String inner = lower.substring(1, lower.length() - 1);
            return "::1".equals(inner)
                    || inner.startsWith("fe80:")
                    || inner.startsWith("fc")
                    || inner.startsWith("fd");
        }
        String[] parts = lower.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] octets = new int[4];
        for (int i = 0; i < 4; i++) {
            if (parts[i].isEmpty() || parts[i].length() > 3) return false;
            try {
                int val = Integer.parseInt(parts[i]);
                if (val < 0 || val > 255) return false;
                octets[i] = val;
            } catch (NumberFormatException e) {
                return false;
            }
        }
        if (octets[0] == 10) return true;
        if (octets[0] == 192 && octets[1] == 168) return true;
        if (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) return true;
        return octets[0] == 127 && octets[1] == 0 && octets[2] == 0 && octets[3] == 1;
    }

    private String normalizeHostUrl(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim().replaceAll("/+$", "");
        if (trimmed.isEmpty() || trimmed.contains(" ")) return null;
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            trimmed = "http://" + trimmed;
        }
        try {
            URL parsed = new URL(trimmed);
            String protocol = parsed.getProtocol();
            if (!("http".equalsIgnoreCase(protocol) || "https".equalsIgnoreCase(protocol))) return null;
            if (parsed.getUserInfo() != null) return null;
            String host = parsed.getHost();
            if (host == null || host.isEmpty() || !isAllowedLanHost(host)) return null;
            int port = parsed.getPort() == -1 ? DEFAULT_PORT : parsed.getPort();
            if (port < 1 || port > 65535) return null;
            return protocol.toLowerCase(Locale.US) + "://" + host + ":" + port;
        } catch (Exception e) {
            return null;
        }
    }

    private LinearLayout createGlassCard() {
        LinearLayout card = new LinearLayout(this);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(COLOR_CARD);
        bg.setCornerRadius(dp(20));
        bg.setStroke(dp(1), COLOR_CARD_BORDER);
        card.setBackground(bg);
        return card;
    }

    private Button createPrimaryButton(String text) {
        Button btn = new Button(this);
        btn.setAllCaps(false);
        btn.setText(text);
        btn.setTextColor(COLOR_BG);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(COLOR_ACCENT);
        bg.setCornerRadius(dp(14));
        btn.setBackground(bg);
        return btn;
    }

    private Button createSecondaryButton(String text) {
        Button btn = new Button(this);
        btn.setAllCaps(false);
        btn.setText(text);
        btn.setTextColor(COLOR_TEXT);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#18FFFFFF"));
        bg.setCornerRadius(dp(14));
        bg.setStroke(dp(1), COLOR_CARD_BORDER);
        btn.setBackground(bg);
        return btn;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private final class CadenceAndroidBridge {
        @JavascriptInterface
        public void openDiscovery() {
            postUi(new Runnable() {
                @Override
                public void run() {
                    showDiscoveryScreen(true);
                }
            });
        }

        @JavascriptInterface
        public String getHostUrl() {
            return currentHostUrl;
        }

        @JavascriptInterface
        public void vibrateLight() {
            try {
                Vibrator vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator == null || !vibrator.hasVibrator()) return;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createOneShot(12, 60));
                } else {
                    vibrator.vibrate(12);
                }
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public String getDiscoveredHosts() {
            JSONArray arr = new JSONArray();
            synchronized (discoveredHosts) {
                for (DiscoveredHost h : discoveredHosts.values()) {
                    try {
                        JSONObject o = new JSONObject();
                        o.put("hostname", h.hostname);
                        o.put("ip", h.ip);
                        o.put("port", h.port);
                        o.put("url", h.url);
                        arr.put(o);
                    } catch (Exception ignored) {
                    }
                }
            }
            return arr.toString();
        }

        @JavascriptInterface
        public void connectToHost(final String url) {
            final String normalized = normalizeHostUrl(url);
            if (normalized == null) return;
            postUi(new Runnable() {
                @Override
                public void run() {
                    DiscoveredHost found = discoveredHosts.get(normalized);
                    String name = found != null ? found.hostname : "Cadence PC";
                    openRemoteInWebView(normalized, name);
                }
            });
        }
    }
}
