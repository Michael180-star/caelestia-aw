package app.ensemble.agent;

import java.util.Arrays;

// Dieselbe Rechnung wie in electron/voice/fbank.ts, geprüft an denselben Vergleichszahlen.
final class Fbank {

    static final int BINS = 80;

    private static final int RATE = 16000;
    private static final int WINDOW = 400;
    private static final int SHIFT = 160;
    private static final int SIZE = 512;
    private static final double FLOOR = Math.log(Math.pow(2, -23));

    private static final double[] POVEY = new double[WINDOW];
    private static final double[] COS = new double[SIZE / 2];
    private static final double[] SIN = new double[SIZE / 2];
    private static final int[] FROM = new int[BINS];
    private static final double[][] WEIGHTS = new double[BINS][];

    static {
        for (int i = 0; i < WINDOW; i++) POVEY[i] = Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)), 0.85);
        for (int i = 0; i < SIZE / 2; i++) {
            COS[i] = Math.cos((2 * Math.PI * i) / SIZE);
            SIN[i] = -Math.sin((2 * Math.PI * i) / SIZE);
        }
        double low = mel(20);
        double step = (mel(RATE / 2.0 - 400) - low) / (BINS + 1);
        for (int bin = 0; bin < BINS; bin++) {
            double[] weights = new double[SIZE / 2];
            for (int i = 0; i < weights.length; i++) weights[i] = 1 - Math.abs(mel(((double) i * RATE) / SIZE) - low - (bin + 1) * step) / step;
            int from = 0;
            while (weights[from] <= 0) from++;
            int to = from;
            while (to < weights.length && weights[to] > 0) to++;
            FROM[bin] = from;
            WEIGHTS[bin] = Arrays.copyOfRange(weights, from, to);
        }
    }

    private Fbank() {}

    private static double mel(double hz) {
        return 1127 * Math.log(1 + hz / 700);
    }

    private static void transform(double[] re, double[] im) {
        for (int half = 1; half < SIZE; half *= 2) {
            int stride = SIZE / 2 / half;
            for (int start = 0; start < SIZE; start += 2 * half) {
                for (int k = 0; k < half; k++) {
                    int a = start + k;
                    int b = a + half;
                    double c = COS[k * stride];
                    double s = SIN[k * stride];
                    double x = re[b] * c - im[b] * s;
                    double y = re[b] * s + im[b] * c;
                    re[b] = re[a] - x;
                    im[b] = im[a] - y;
                    re[a] += x;
                    im[a] += y;
                }
            }
        }
    }

    static float[] of(float[] audio) {
        int n = audio.length;
        int frames = (n + SHIFT / 2) / SHIFT;
        float[] out = new float[frames * BINS];
        double[] frame = new double[WINDOW];
        double[] re = new double[SIZE];
        double[] im = new double[SIZE];
        for (int f = 0; f < frames; f++) {
            int start = f * SHIFT + SHIFT / 2 - WINDOW / 2;
            double mean = 0;
            for (int i = 0; i < WINDOW; i++) {
                int at = start + i;
                while (at < 0 || at >= n) at = at < 0 ? -at - 1 : 2 * n - 1 - at;
                frame[i] = audio[at];
                mean += frame[i] / WINDOW;
            }
            Arrays.fill(re, 0);
            Arrays.fill(im, 0);
            for (int i = 0; i < WINDOW; i++) re[Integer.reverse(i) >>> 23] = (frame[i] - mean - 0.97 * (frame[Math.max(0, i - 1)] - mean)) * POVEY[i];
            transform(re, im);
            for (int b = 0; b < BINS; b++) {
                double sum = 0;
                for (int i = 0, at = FROM[b]; i < WEIGHTS[b].length; i++, at++) sum += WEIGHTS[b][i] * (re[at] * re[at] + im[at] * im[at]);
                out[f * BINS + b] = (float) Math.max(FLOOR, Math.log(sum));
            }
        }
        return out;
    }
}
