package app.ensemble.agent;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;

final class Recording implements Runnable {

    final Reel reel = new Reel();

    private final AudioRecord record;
    private final Thread thread = new Thread(this, "Ensemble Aufnahme");
    private volatile boolean on = true;

    // Um die Erlaubnis kümmert sich vorher src/platform/voice/android.ts.
    @SuppressLint("MissingPermission")
    Recording() {
        int least = AudioRecord.getMinBufferSize(Reel.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        record = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, Reel.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(least, 2 * Reel.RATE));
        try {
            record.startRecording();
            if (record.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException();
        } catch (RuntimeException e) {
            record.release();
            throw e;
        }
        thread.start();
    }

    @Override
    public void run() {
        short[] part = new short[Reel.RATE / 20];
        while (on) {
            int length = record.read(part, 0, part.length);
            if (length <= 0) break;
            reel.push(part, length);
        }
        record.stop();
        record.release();
    }

    void halt() {
        on = false;
        try {
            thread.join(500);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
