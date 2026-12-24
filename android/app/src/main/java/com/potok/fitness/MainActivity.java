package com.potok.fitness;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FreeDataDocumentPlugin.class);
        registerPlugin(NutritionLabelCameraPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
