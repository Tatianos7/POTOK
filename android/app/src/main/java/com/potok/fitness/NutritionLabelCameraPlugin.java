package com.potok.fitness;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

@CapacitorPlugin(name = "NutritionLabelCamera", permissions = {
    @Permission(alias = "camera", strings = { Manifest.permission.CAMERA })
})
public class NutritionLabelCameraPlugin extends Plugin {
    private static final String PREFIX = "label-ocr-";
    private static final int MAX_BYTES = 15 * 1024 * 1024;
    private static final int GRANTS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private boolean capturing;
    private File photoFile;
    private Uri photoUri;

    @Override
    public void load() {
        // Remove a private temporary photo left by process death before its callback.
        File[] leftovers = getContext().getCacheDir().listFiles((dir, name) ->
            name.startsWith(PREFIX) && name.endsWith(".jpg"));
        if (leftovers != null) for (File file : leftovers) file.delete();
    }

    @PluginMethod
    public void capture(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (getBridge().getConfig().isLoggingEnabled()) {
                call.reject("Private camera unavailable", "CAMERA_UNAVAILABLE");
                return;
            }
            if (capturing) { call.reject("Camera already open", "CAMERA_BUSY"); return; }
            capturing = true;
            if (getPermissionState("camera") != PermissionState.GRANTED) {
                try {
                    requestPermissionForAlias("camera", call, "cameraPermission");
                } catch (RuntimeException error) {
                    cleanup();
                    call.reject("Camera permission unavailable", "CAMERA_UNAVAILABLE");
                }
            } else {
                openCamera(call);
            }
        });
    }

    @PermissionCallback
    private void cameraPermission(PluginCall call) {
        if (call == null) { cleanup(); return; }
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            cleanup();
            call.reject("Camera permission not granted", "CAMERA_DENIED");
            return;
        }
        openCamera(call);
    }

    private void openCamera(PluginCall call) {
        try {
            photoFile = File.createTempFile(PREFIX, ".jpg", getContext().getCacheDir());
            photoUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", photoFile);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, photoUri);
            intent.setClipData(ClipData.newRawUri("label photo", photoUri));
            intent.addFlags(GRANTS);
            // Launch the camera directly. Neither a gallery fallback nor a chooser is appropriate.
            startActivityForResult(call, intent, "cameraReturned");
        } catch (IOException | RuntimeException error) {
            cleanup();
            call.reject("Camera unavailable", "CAMERA_UNAVAILABLE");
        }
    }

    @ActivityCallback
    private void cameraReturned(PluginCall call, ActivityResult result) {
        if (call == null) { cleanup(); return; }
        try {
            JSObject response = new JSObject();
            if (result.getResultCode() == Activity.RESULT_CANCELED) {
                response.put("status", "cancelled");
            } else if (result.getResultCode() == Activity.RESULT_OK && photoFile != null) {
                // The only bytes read are from our private output, never a returned arbitrary URI.
                getContext().revokeUriPermission(photoUri, GRANTS);
                long size = photoFile.length();
                if (size > MAX_BYTES) { call.reject("Photo exceeds size limit", "CAMERA_SIZE"); return; }
                if (size < 3) throw new IOException("Empty output");
                byte[] bytes = new byte[(int) size];
                try (FileInputStream input = new FileInputStream(photoFile)) {
                    int offset = 0;
                    while (offset < bytes.length) {
                        int read = input.read(bytes, offset, bytes.length - offset);
                        if (read < 0) throw new IOException("Incomplete output");
                        offset += read;
                    }
                    if (input.read() != -1) throw new IOException("Output changed");
                }
                if ((bytes[0] & 255) != 255 || (bytes[1] & 255) != 216 || (bytes[2] & 255) != 255) {
                    throw new IOException("Non-JPEG output");
                }
                response.put("status", "captured");
                response.put("jpegBase64", Base64.encodeToString(bytes, Base64.NO_WRAP));
            } else {
                throw new IOException("Capture incomplete");
            }
            call.resolve(response);
        } catch (IOException | RuntimeException error) {
            call.reject("Photo unavailable", "CAMERA_IMAGE");
        } finally {
            cleanup();
        }
    }

    private void cleanup() {
        if (photoUri != null) getContext().revokeUriPermission(photoUri, GRANTS);
        if (photoFile != null) photoFile.delete();
        photoUri = null;
        photoFile = null;
        capturing = false;
    }

    @Override
    protected void handleOnDestroy() {
        cleanup();
        super.handleOnDestroy();
    }
}
