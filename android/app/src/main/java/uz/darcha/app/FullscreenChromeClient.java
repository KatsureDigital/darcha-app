package uz.darcha.app;

import android.app.Activity;
import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

/** Capacitor saytdagi "Butun ekran" tugmasini qo‘llamaydi. Videoni butun ekranga shu klass chiqaradi. */
public class FullscreenChromeClient extends BridgeWebChromeClient {

    private final Activity activity;
    private FrameLayout holder;
    private CustomViewCallback callback;

    public FullscreenChromeClient(Activity activity, Bridge bridge) {
        super(bridge);
        this.activity = activity;
    }

    public boolean isFullscreen() {
        return holder != null;
    }

    @Override
    public void onShowCustomView(View view, CustomViewCallback callback) {
        if (isFullscreen()) {
            callback.onCustomViewHidden();
            return;
        }
        this.callback = callback;
        holder = new FrameLayout(activity);
        holder.setBackgroundColor(Color.BLACK);
        FrameLayout.LayoutParams fill = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        holder.addView(view, fill);
        window().addContentView(holder, fill);
        window().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowInsetsControllerCompat bars = bars();
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.systemBars());
    }

    @Override
    public void onHideCustomView() {
        if (!isFullscreen()) return;
        FrameLayout closing = holder;
        CustomViewCallback done = callback;
        holder = null;
        callback = null;
        closing.removeAllViews();
        ((ViewGroup) closing.getParent()).removeView(closing);
        window().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        bars().show(WindowInsetsCompat.Type.systemBars());
        done.onCustomViewHidden();
    }

    private Window window() {
        return activity.getWindow();
    }

    private WindowInsetsControllerCompat bars() {
        return WindowCompat.getInsetsController(window(), window().getDecorView());
    }
}
