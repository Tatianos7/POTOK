package com.potok.fitness;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/**
 * No broad storage permission, file path, sharing intent, or persistent URI grant.
 * The only possible destination is the document explicitly chosen in the picker.
 * No document contents are received until after selection.
 */
@CapacitorPlugin(name = "FreeDataDocument")
public class FreeDataDocumentPlugin extends Plugin {
    private static final int MAX_BYTES = 16_000_000;
    private static final long TOKEN_TTL_MS = 120_000L;
    private boolean picking;
    private Uri selectedUri;
    private String selectedToken;
    private long expiresAt;

    private synchronized void clearSelection() {
        selectedUri = null;
        selectedToken = null;
        expiresAt = 0;
    }

    @PluginMethod
    public synchronized void choose(PluginCall call) {
        // The Capacitor logger logs plugin arguments before invoking a method.
        // Fail before requesting any data if this build enables that logger.
        if (getBridge().getConfig().isLoggingEnabled()) {
            call.reject("Private document export is unavailable in this build", "EXPORT_UNAVAILABLE");
            return;
        }
        if (picking) {
            call.reject("Document picker is already open", "PICKER_BUSY");
            return;
        }
        clearSelection();
        picking = true;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, "POTOK-Free.json");
        try {
            // Call options are empty, even if Android restores an interrupted activity.
            startActivityForResult(call, intent, "documentChosen");
        } catch (RuntimeException error) {
            picking = false;
            call.reject("Document picker unavailable", "PICKER_UNAVAILABLE");
        }
    }

    @ActivityCallback
    private synchronized void documentChosen(PluginCall call, ActivityResult result) {
        boolean wasPicking = picking;
        picking = false;
        clearSelection();
        if (call == null) return;
        if (!wasPicking) {
            call.reject("Document selection expired", "PICKER_EXPIRED");
            return;
        }
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            JSObject response = new JSObject();
            response.put("status", "cancelled");
            call.resolve(response);
            return;
        }
        Intent returned = result.getData();
        Uri uri = returned == null ? null : returned.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null ||
            !"content".equals(uri.getScheme()) ||
            !DocumentsContract.isDocumentUri(getContext(), uri) ||
            (returned.getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) {
            call.reject("No writable document was chosen", "PICKER_UNAVAILABLE");
            return;
        }
        selectedUri = uri;
        selectedToken = UUID.randomUUID().toString();
        expiresAt = SystemClock.elapsedRealtime() + TOKEN_TTL_MS;
        JSObject response = new JSObject();
        response.put("status", "chosen");
        response.put("token", selectedToken);
        // Never send the selected URI to JavaScript.
        call.resolve(response);
    }

    private synchronized Uri consume(String token) {
        if (token == null || !token.equals(selectedToken)) return null;
        Uri uri = SystemClock.elapsedRealtime() < expiresAt ? selectedUri : null;
        clearSelection();
        return uri;
    }

    @PluginMethod
    public void write(PluginCall call) {
        Uri uri = consume(call.getString("token"));
        String text = call.getString("text");
        if (uri == null) {
            call.reject("Document selection is no longer valid", "PICKER_EXPIRED");
            return;
        }
        if (text == null || text.isEmpty() || text.length() > MAX_BYTES) {
            call.reject("Document size limit exceeded", "EXPORT_LIMIT");
            return;
        }
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) {
            call.reject("Document size limit exceeded", "EXPORT_LIMIT");
            return;
        }
        try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (stream == null) throw new IllegalStateException("Output unavailable");
            stream.write(bytes);
            stream.flush();
        } catch (Exception error) {
            // Do not leak document paths, content or provider errors into logs.
            // A SAF provider may have created an empty/partial file; never claim success.
            call.reject("Unable to confirm document write", "EXPORT_WRITE_FAILED");
            return;
        }
        // Some providers can return a stream without persisting all bytes. Verify
        // the selected document itself before reporting success. No content/URI
        // is exposed to JS or logs. A provider that cannot read back is unconfirmed.
        try (InputStream input = getContext().getContentResolver().openInputStream(uri)) {
            if (input == null) throw new IllegalStateException("Input unavailable");
            byte[] chunk = new byte[8192];
            int offset = 0;
            while (offset < bytes.length) {
                int count = input.read(chunk, 0, Math.min(chunk.length, bytes.length - offset));
                if (count <= 0) throw new IllegalStateException("Incomplete document");
                for (int i = 0; i < count; i++) {
                    if (chunk[i] != bytes[offset + i]) throw new IllegalStateException("Document mismatch");
                }
                offset += count;
            }
            if (input.read() != -1) throw new IllegalStateException("Document length mismatch");
        } catch (Exception error) {
            call.reject("Unable to verify saved document", "EXPORT_WRITE_UNCONFIRMED");
            return;
        }
        JSObject response = new JSObject();
        response.put("status", "saved");
        response.put("bytes", bytes.length);
        call.resolve(response);
    }

    @PluginMethod
    public synchronized void discard(PluginCall call) {
        String token = call.getString("token");
        if (token != null && token.equals(selectedToken)) clearSelection();
        call.resolve();
    }

    @Override
    protected synchronized void handleOnDestroy() {
        picking = false;
        clearSelection();
        super.handleOnDestroy();
    }
}
