package app.ensemble.agent;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Iterator;
import java.util.Map;

@CapacitorPlugin(name = "Shell")
public class Shell extends Plugin {

    @PluginMethod
    public void pin(PluginCall call) {
        Context context = getContext();
        Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        ShortcutInfoCompat shortcut = new ShortcutInfoCompat.Builder(context, "home")
            .setShortLabel(context.getString(R.string.app_name))
            .setIcon(IconCompat.createWithResource(context, R.mipmap.ic_home))
            .setIntent(open)
            .build();
        boolean asked = ShortcutManagerCompat.isRequestPinShortcutSupported(context) && ShortcutManagerCompat.requestPinShortcut(context, shortcut, null);
        call.resolve(new JSObject().put("asked", asked));
    }

    // Die Ablage des Hintergrund-Runners. Über ihn selbst ginge es auch, er reißt aber die App mit, wenn man sie mitten im Aufruf verlässt.
    @PluginMethod
    public void shelf(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("app.ensemble.agent.check", Context.MODE_PRIVATE);
        JSObject change = call.getObject("change", new JSObject());
        SharedPreferences.Editor editor = prefs.edit();
        for (Iterator<String> keys = change.keys(); keys.hasNext(); ) {
            String key = keys.next();
            editor.putString(key, change.isNull(key) ? null : change.getString(key));
        }
        editor.apply();
        JSObject held = new JSObject();
        for (Map.Entry<String, ?> entry : prefs.getAll().entrySet()) held.put(entry.getKey(), entry.getValue());
        call.resolve(held);
    }

    // Capacitor färbt den Rand hinter den Systemleisten mit dem Fensterhintergrund des Themas.
    @PluginMethod
    public void paint(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", true));
        getBridge().executeOnMainThread(() -> {
            getActivity().getTheme().applyStyle(dark ? R.style.Paint_Dark : R.style.Paint_Light, true);
            call.resolve();
        });
    }
}
