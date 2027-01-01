package app.ensemble.agent;

import java.util.ArrayList;
import java.util.List;

// Gegenstück zu electron/voice/asr.ts mit demselben Modell.
final class Asr implements AutoCloseable {

    private static final int FRAME_MS = 40;
    private static final int SHORTEST = 1600;
    private static final int MOST_PER_FRAME = 10;
    private static final double LOUD = 0.05;
    private static final double MOST_GAIN = 30;
    private static final int STATE = 2 * 512;

    static final class Piece {

        final int at;
        final String text;

        Piece(int at, String text) {
            this.at = at;
            this.text = text;
        }
    }

    static final class Sound {

        final float[] data;
        final int frames;
        final int width;

        Sound(float[] data, int frames, int width) {
            this.data = data;
            this.frames = frames;
            this.width = width;
        }
    }

    static final class Said {

        final float[] out;
        final float[] state;

        Said(float[] out, float[] state) {
            this.out = out;
            this.state = state;
        }
    }

    interface Nets extends AutoCloseable {
        Sound encode(float[] features, int length) throws Exception;

        Said decode(int before, int last, float[] state) throws Exception;

        float[] join(float[] sound, Said said) throws Exception;
    }

    private final Nets nets;
    private final List<String> tokens = new ArrayList<>();

    Asr(Nets nets, String list) {
        this.nets = nets;
        for (String line : list.split("\n")) {
            int cut = line.lastIndexOf(' ');
            if (cut > 0) tokens.add(line.substring(0, cut));
        }
    }

    private static float[] lifted(float[] audio) {
        double sum = 0;
        for (float x : audio) sum += x * x;
        float gain = (float) Math.min(MOST_GAIN, LOUD / Math.sqrt(sum / audio.length));
        if (!(gain > 1)) return audio;
        float[] out = new float[audio.length];
        for (int i = 0; i < out.length; i++) out[i] = audio[i] * gain;
        return out;
    }

    private static int best(float[] values, int from, int to) {
        int top = from;
        for (int i = from + 1; i < to; i++) if (values[i] > values[top]) top = i;
        return top - from;
    }

    List<Piece> hear(float[] audio) throws Exception {
        List<Piece> pieces = new ArrayList<>();
        if (audio.length < SHORTEST) return pieces;
        float[] features = Fbank.of(lifted(audio));
        Sound sound = nets.encode(features, features.length / Fbank.BINS);
        int before = 0;
        int last = 0;
        Said now = nets.decode(before, last, new float[STATE]);
        float[] at = new float[sound.width];
        for (int frame = 0, here = 0; frame < sound.frames; ) {
            System.arraycopy(sound.data, frame * sound.width, at, 0, sound.width);
            float[] logits = nets.join(at, now);
            int token = best(logits, 0, tokens.size());
            int skip = best(logits, tokens.size(), logits.length);
            if (token != 0) {
                String text = tokens.get(token);
                if (!(text.startsWith("<") && text.endsWith(">"))) pieces.add(new Piece(frame * FRAME_MS, text.replace('▁', ' ')));
                before = last;
                last = token;
                now = nets.decode(before, last, now.state);
                here++;
            }
            if (skip == 0 && (token == 0 || here >= MOST_PER_FRAME)) skip = 1;
            if (skip > 0) here = 0;
            frame += skip;
        }
        return pieces;
    }

    @Override
    public void close() throws Exception {
        nets.close();
    }
}
