package com.agrogold.sales;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** إضافة أصلية: حفظ الملفات في «التنزيلات» + الطباعة / حفظ PDF. */
@CapacitorPlugin(name = "AgroGold")
public class AgroGoldPlugin extends Plugin {

    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "agrogold-file");
        String mime = call.getString("mime", "application/octet-stream");
        String data = call.getString("data", "");
        if (name == null) name = "agrogold-file";
        name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            Uri uri;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                cv.put(MediaStore.Downloads.MIME_TYPE, mime);
                cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/AgroGold");
                uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) throw new Exception("insert failed");
                try (OutputStream os = getContext().getContentResolver().openOutputStream(uri)) {
                    if (os == null) throw new Exception("stream failed");
                    os.write(bytes);
                }
            } else {
                File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = getContext().getCacheDir();
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, name);
                try (FileOutputStream os = new FileOutputStream(f)) {
                    os.write(bytes);
                }
                uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            }
            final Uri shareUri = uri;
            final String fileName = name;
            final String fileMime = mime;
            getActivity().runOnUiThread(() -> {
                Toast.makeText(getContext(), "تم الحفظ في التنزيلات: " + fileName, Toast.LENGTH_LONG).show();
                Intent share = new Intent(Intent.ACTION_SEND);
                share.setType(fileMime);
                share.putExtra(Intent.EXTRA_STREAM, shareUri);
                share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    getActivity().startActivity(Intent.createChooser(share, "فتح أو مشاركة الملف"));
                } catch (Exception ignored) {
                }
            });
            JSObject ret = new JSObject();
            ret.put("uri", uri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            getActivity().runOnUiThread(() ->
                Toast.makeText(getContext(), "تعذر حفظ الملف", Toast.LENGTH_SHORT).show());
            call.reject("save_failed", e);
        }
    }

    @PluginMethod
    public void print(PluginCall call) {
        final String title = call.getString("title", "أجرو جولد");
        getActivity().runOnUiThread(() -> {
            try {
                WebView webView = getBridge().getWebView();
                PrintManager pm = (PrintManager) getActivity().getSystemService(android.content.Context.PRINT_SERVICE);
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(title);
                pm.print(title, adapter, new PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .build());
                call.resolve();
            } catch (Exception e) {
                call.reject("print_failed", e);
            }
        });
    }
}
