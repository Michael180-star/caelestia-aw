package app.ensemble.agent;

import android.Manifest;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.io.DataInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "Ear", permissions = @Permission(alias = "microphone", strings = Manifest.permission.RECORD_AUDIO))
public class Ear extends Plugin {

    private static final String MODEL = "ear/de";
    private static final int REST_MINUTES = 3;

    private SpeechRecognizer recognizer;
    private Sentence now;

    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    private final AudioFocusRequest quiet = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
        .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        .build();
    private volatile Recording recording;
    private Future<?> rest;
    private Asr asr;

    @PluginMethod
    public void available(PluginCall call) {
        call.resolve(new JSObject().put("available", SpeechRecognizer.isRecognitionAvailable(getContext())).put("own", own()));
    }

    private boolean own() {
        try {
            return Arrays.asList(getContext().getAssets().list(MODEL)).contains("encoder.onnx");
        } catch (IOException e) {
            return false;
        }
    }

    // Die Aufnahme läuft sofort, das Modell lädt daneben. So geht kein Wort verloren, auch wenn das Laden ein paar Sekunden dauert.
    @PluginMethod
    public synchronized void open(PluginCall call) {
        finish();
        getContext().getSystemService(AudioManager.class).requestAudioFocus(quiet);
        try {
            recording = new Recording();
        } catch (RuntimeException e) {
            getContext().getSystemService(AudioManager.class).abandonAudioFocusRequest(quiet);
            call.reject("microphone");
            return;
        }
        if (rest != null) rest.cancel(false);
        worker.execute(() -> {
            try {
                model();
            } catch (Throwable e) {
                // Der nächste Aufruf von read meldet es.
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void read(PluginCall call) {
        Recording from = recording;
        if (from == null) {
            call.reject("closed");
            return;
        }
        int since = call.getInt("from", 0);
        boolean last = call.getBoolean("last", false);
        worker.execute(() -> {
            try {
                Asr ear = model();
                float[] sound;
                int until;
                synchronized (from.reel) {
                    sound = from.reel.from(since);
                    until = from.reel.until();
                }
                JSArray loud = new JSArray();
                for (double level : Reel.loudness(sound)) loud.put(Math.round(level * 1e5) / 1e5);
                JSArray pieces = new JSArray();
                for (Asr.Piece piece : ear.hear(last ? Arrays.copyOf(sound, sound.length + Reel.RATE / 2) : sound)) pieces.put(new JSObject().put("at", piece.at).put("text", piece.text));
                call.resolve(new JSObject().put("until", until).put("loud", loud).put("pieces", pieces));
            } catch (Throwable e) {
                call.reject(e.toString());
            }
        });
    }

    @PluginMethod
    public void halt(PluginCall call) {
        Recording from = recording;
        if (from != null) from.halt();
        call.resolve();
    }

    @PluginMethod
    public synchronized void close(PluginCall call) {
        finish();
        call.resolve();
    }

    private void finish() {
        if (recording == null) return;
        recording.halt();
        recording = null;
        getContext().getSystemService(AudioManager.class).abandonAudioFocusRequest(quiet);
        rest = worker.schedule(this::forget, REST_MINUTES, TimeUnit.MINUTES);
    }

    private Asr model() throws Exception {
        if (asr == null) asr = new Asr(new OrtNets(asset("encoder.onnx"), asset("decoder.onnx"), asset("joiner.onnx"), Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() / 2))), tokens());
        return asr;
    }

    private ByteBuffer asset(String name) throws IOException {
        try (AssetFileDescriptor file = getContext().getAssets().openFd(MODEL + "/" + name); FileInputStream in = new FileInputStream(file.getFileDescriptor())) {
            return in.getChannel().map(FileChannel.MapMode.READ_ONLY, file.getStartOffset(), file.getDeclaredLength());
        }
    }

    private String tokens() throws IOException {
        try (InputStream in = getContext().getAssets().open(MODEL + "/tokens.txt")) {
            byte[] text = new byte[in.available()];
            new DataInputStream(in).readFully(text);
            return new String(text, StandardCharsets.UTF_8);
        }
    }

    private void forget() {
        Asr old = asr;
        asr = null;
        try {
            if (old != null) old.close();
        } catch (Exception e) {
            // Mehr als loslassen geht nicht.
        }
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
    protected synchronized void handleOnDestroy() {
        now = null;
        drop();
        finish();
        worker.execute(this::forget);
        worker.shutdown();
    }

    private void drop() {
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
            if (code != SpeechRecognizer.ERROR_NO_MATCH && code != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) drop();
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
