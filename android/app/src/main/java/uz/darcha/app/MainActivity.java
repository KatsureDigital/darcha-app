package uz.darcha.app;

import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/** Saytni o‘z oynasida ochadi. Havolalar, mikrofon va rasm tanlashni Capacitor hal qiladi, qolgani shu yerda. */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge == null) return; // telefonda WebView yo‘q

        WebView web = bridge.getWebView();
        FullscreenChromeClient chrome = new FullscreenChromeClient(this, bridge);
        web.setWebChromeClient(chrome);
        web.addJavascriptInterface(new FileSaver(getContentResolver()), "DarchaAndroid");

        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    if (chrome.isFullscreen()) chrome.onHideCustomView();
                    else if (web.canGoBack() && !isHome(web.getUrl())) web.goBack();
                    else moveTaskToBack(true); // ilova yopilmaydi, qayta ochilganda o‘sha joyida turadi
                }
            }
        );
    }

    /** Bosh ekranlardan orqaga qaytilsa, eski kirish sahifasi emas, telefonning o‘zi ochiladi. */
    private static boolean isHome(String url) {
        String path = url == null ? null : Uri.parse(url).getPath();
        return "/app".equals(path) || "/login".equals(path);
    }

    /**
     * WebView cookie’larni diskka kechikib yozadi. Ilova yopilishidan oldin yozdiramiz:
     * tizim uni butunlay o‘chirsa ham, foydalanuvchi qayta parol termaydi.
     */
    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }
}
