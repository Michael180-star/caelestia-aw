package app.ensemble.agent;

import java.util.Arrays;

// Die laufende Aufnahme. Was vor dem zuletzt gefragten Zeitpunkt liegt, braucht niemand mehr.
final class Reel {

    static final int RATE = 16000;

    private static final int PER_MS = RATE / 1000;
    private static final int LEVEL = 40 * PER_MS;

    private short[] sound = new short[30 * RATE];
    private int start;
    private int end;

    synchronized void push(short[] part, int length) {
        int kept = end - start;
        if (kept + length > sound.length) sound = Arrays.copyOf(sound, 2 * sound.length);
        System.arraycopy(part, 0, sound, kept, length);
        end += length;
    }

    synchronized int until() {
        return end / PER_MS;
    }

    synchronized float[] from(int ms) {
        int first = (int) Math.min(end, (long) ms * PER_MS);
        if (first > start) {
            System.arraycopy(sound, first - start, sound, 0, end - first);
            start = first;
        }
        float[] out = new float[end - start];
        for (int i = 0; i < out.length; i++) out[i] = sound[i] / 32768f;
        return out;
    }

    static double[] loudness(float[] sound) {
        double[] levels = new double[(sound.length + LEVEL - 1) / LEVEL];
        for (int i = 0; i < levels.length; i++) {
            int from = i * LEVEL;
            int to = Math.min(sound.length, from + LEVEL);
            double sum = 0;
            for (int j = from; j < to; j++) sum += sound[j] * sound[j];
            levels[i] = Math.sqrt(sum / (to - from));
        }
        return levels;
    }
}
