package com.mafralabs.temai;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String IMPORT_URL = "https://temaiapp.vercel.app/importar-video";

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openSharedText(intent);
    }

    private void openSharedText(Intent intent) {
        if (bridge == null || intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        if (!"text/plain".equals(intent.getType())) return;

        String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (sharedText == null || sharedText.trim().isEmpty()) return;

        String target = Uri.parse(IMPORT_URL)
            .buildUpon()
            .appendQueryParameter("source", "android-share")
            .appendQueryParameter("text", sharedText.trim())
            .build()
            .toString();
        bridge.getWebView().post(() -> bridge.getWebView().loadUrl(target));
        intent.removeExtra(Intent.EXTRA_TEXT);
    }
}
