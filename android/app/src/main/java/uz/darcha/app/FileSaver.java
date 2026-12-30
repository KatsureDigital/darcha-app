package uz.darcha.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Surat va videoni galereyaga saqlaydi: WebView sahifa ichida yaratilgan faylni (blob:) o‘zi yuklab ola olmaydi.
 * Saytdagi lib/save-file.ts faylni bo‘laklab uzatadi. Android 10 dan boshlab ruxsat so‘ralmaydi.
 */
public class FileSaver {

    private static final class Pending {

        final Uri uri;
        final OutputStream out;

        Pending(Uri uri, OutputStream out) {
            this.uri = uri;
            this.out = out;
        }
    }

    private final ContentResolver resolver;
    private final Map<String, Pending> pending = new HashMap<>();

    FileSaver(ContentResolver resolver) {
        this.resolver = resolver;
    }

    /** Fayl ochadi. Bo‘sh satr: bu telefonda saqlab bo‘lmaydi. */
    @JavascriptInterface
    public synchronized String begin(String name, String mime) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || name == null || mime == null) return "";
        boolean video = mime.startsWith("video/");
        if (!video && !mime.startsWith("image/")) return "";
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name.replaceAll("[^A-Za-z0-9._-]", "_"));
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, video ? "Movies/Darcha" : "Pictures/Darcha");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = null;
        try {
            uri = resolver.insert(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            OutputStream out = uri == null ? null : resolver.openOutputStream(uri);
            if (out == null) return "";
            String id = UUID.randomUUID().toString();
            pending.put(id, new Pending(uri, out));
            return id;
        } catch (IOException | RuntimeException error) {
            if (uri != null) resolver.delete(uri, null, null);
            return "";
        }
    }

    @JavascriptInterface
    public synchronized boolean append(String id, String base64) {
        Pending file = pending.get(id);
        if (file == null) return false;
        try {
            file.out.write(Base64.decode(base64, Base64.DEFAULT));
            return true;
        } catch (IOException | RuntimeException error) {
            cancel(id); // masalan, joy tugagan: yarim fayl qolmasin
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean finish(String id) {
        Pending file = pending.get(id);
        if (file == null) return false;
        try {
            file.out.close();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(file.uri, values, null, null);
            pending.remove(id);
            return true;
        } catch (IOException | RuntimeException error) {
            cancel(id);
            return false;
        }
    }

    private void cancel(String id) {
        Pending file = pending.remove(id);
        if (file == null) return;
        try {
            file.out.close();
        } catch (IOException ignored) {}
        resolver.delete(file.uri, null, null);
    }
}
