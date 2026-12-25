package app.ensemble.agent;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(Shell.class);
        registerPlugin(Ear.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
