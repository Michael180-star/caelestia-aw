package app.ensemble.agent;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.IntFunction;
import org.junit.Test;

public class AsrTest {

    private static final String TOKENS = "<blk> 0\n<unk> 1\n▁Hallo 2\n▁du 3\n. 4\n<reserved23> 5\n  6\n";
    private static final int HELLO = 2, YOU = 3, STOP = 4, RESERVED = 5;

    /** Sagt in jedem Takt, was die Probe vorgibt: {Zeichen, Sprungweite}. */
    private static class Fake implements Asr.Nets {

        final int frames;
        final IntFunction<int[]> say;
        final List<String> fed = new ArrayList<>();
        float[] heard;
        int states;

        Fake(int frames, IntFunction<int[]> say) {
            this.frames = frames;
            this.say = say;
        }

        @Override
        public Asr.Sound encode(float[] features, int length) {
            heard = features;
            float[] data = new float[frames * 2];
            for (int i = 0; i < data.length; i++) data[i] = i / 2;
            return new Asr.Sound(data, frames, 2);
        }

        @Override
        public Asr.Said decode(int before, int last, float[] state) {
            fed.add(before + "," + last + ":" + (int) state[0]);
            float[] next = new float[1024];
            next[0] = ++states;
            return new Asr.Said(new float[] { 7, 7 }, next);
        }

        @Override
        public float[] join(float[] sound, Asr.Said said) {
            int[] now = say.apply((int) sound[0]);
            float[] logits = new float[7 + 5];
            Arrays.fill(logits, -3);
            logits[now[0]] = 1;
            logits[7 + now[1]] = 0;
            return logits;
        }

        @Override
        public void close() {}
    }

    private static float[] sound(float level) {
        float[] out = new float[16000];
        for (int i = 0; i < out.length; i++) out[i] = (i / 20 % 2 == 0 ? level : -level);
        return out;
    }

    private static String text(List<Asr.Piece> pieces) {
        StringBuilder out = new StringBuilder();
        for (Asr.Piece p : pieces) out.append(p.at).append('|').append(p.text).append(';');
        return out.toString();
    }

    @Test
    public void writesWhatTheModelSaysWithItsTime() throws Exception {
        Fake net = new Fake(10, (frame) -> frame == 2 ? new int[] { HELLO, 2 } : frame == 4 ? new int[] { RESERVED, 1 } : frame == 5 ? new int[] { YOU, 1 } : frame == 6 ? new int[] { STOP, 1 } : new int[] { 0, 1 });
        assertEquals("80| Hallo;200| du;240|.;", text(new Asr(net, TOKENS).hear(sound(0.2f))));
        assertEquals(Arrays.asList("0,0:0", "0,2:1", "2,5:2", "5,3:3", "3,4:4"), net.fed);
    }

    @Test
    public void neverHangsOnOneSpot() throws Exception {
        assertEquals(20, new Asr(new Fake(2, (frame) -> new int[] { HELLO, 0 }), TOKENS).hear(sound(0.2f)).size());
    }

    @Test
    public void liftsAQuietVoiceAndLeavesALoudOneAlone() throws Exception {
        Fake quiet = new Fake(1, (frame) -> new int[] { 0, 1 });
        new Asr(quiet, TOKENS).hear(sound(0.005f));
        Fake loud = new Fake(1, (frame) -> new int[] { 0, 1 });
        new Asr(loud, TOKENS).hear(sound(0.05f));
        for (int i = 0; i < loud.heard.length; i++) assertEquals(loud.heard[i], quiet.heard[i], 0.01);
    }

    @Test
    public void hearsNothingInHardlyAnySound() throws Exception {
        Fake net = new Fake(5, (frame) -> new int[] { HELLO, 1 });
        assertTrue(new Asr(net, TOKENS).hear(new float[1599]).isEmpty());
        assertEquals(null, net.heard);
    }
}
