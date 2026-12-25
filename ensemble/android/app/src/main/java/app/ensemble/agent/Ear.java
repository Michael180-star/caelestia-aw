package app.ensemble.agent;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;

@CapacitorPlugin(name = "Ear", permissions = @Permission(alias = "microphone", strings = Manifest.permission.RECORD_AUDIO))
public class Ear extends Plugin {

    private SpeechRecognizer recognizer;
    private Sentence now;

    @PluginMethod
    public void available(PluginCall call) {
        call.resolve(new JSObject().put("available", SpeechRecognizer.isRecognitionAvailable(getContext())));
    }

    // Der Aufruf bleibt offen, bis der Satz zu Ende ist: Vermutungen, Ergebnis und Fehlercode kommen alle über ihn zurück.
    @PluginMethod(returnType = PluginMethod.RETURN_CALLBACK)
    public void listen(PluginCall call) {
        call.setKeepAlive(true);
        getBridge().executeOnMainThread(() -> {
            if (now != null) {
                recognizer.cancel();
                now.end(new JSObject());
            }
            if (recognizer == null) recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            now = new Sentence(call);
            recognizer.setRecognitionListener(now);
            recognizer.startListening(
                new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, call.getString("language"))
                    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    .putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_LATENCY)
                    .putExtra("android.speech.extra.DICTATION_MODE", true)
            );
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (now != null) recognizer.stopListening();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        now = null;
        close();
    }

    private void close() {
        if (recognizer != null) recognizer.destroy();
        recognizer = null;
    }

    private class Sentence implements RecognitionListener {

        private final PluginCall call;

        Sentence(PluginCall call) {
            this.call = call;
        }

        void end(JSObject last) {
            if (now != this) return;
            now = null;
            call.setKeepAlive(false);
            call.resolve(last.put("over", true));
        }

        private JSObject text(Bundle results) {
            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            return new JSObject().put("text", matches == null || matches.isEmpty() ? "" : matches.get(0));
        }

        @Override
        public void onPartialResults(Bundle results) {
            if (now == this) call.resolve(text(results));
        }

        @Override
        public void onResults(Bundle results) {
            end(text(results));
        }

        @Override
        public void onError(int code) {
            if (now != this) return;
            if (code != SpeechRecognizer.ERROR_NO_MATCH && code != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) close();
            end(new JSObject().put("error", code));
        }

        @Override
        public void onReadyForSpeech(Bundle params) {}

        @Override
        public void onBeginningOfSpeech() {}

        @Override
        public void onRmsChanged(float level) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {}

        @Override
        public void onEvent(int type, Bundle params) {}
    }
}
