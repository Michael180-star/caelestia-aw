package app.ensemble.agent;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;

import java.util.Arrays;
import org.junit.Test;

public class ReelTest {

    private static short[] part(int level) {
        short[] out = new short[800];
        Arrays.fill(out, (short) (level * 1024));
        return out;
    }

    private static float at(float[] sound, int i) {
        return sound[i] * 32;
    }

    @Test
    public void givesBackEverythingFromAPointInTimeAndForgetsWhatCameBefore() {
        Reel reel = new Reel();
        for (int i = 1; i <= 10; i++) reel.push(part(i), 800);
        assertEquals(500, reel.until());
        assertEquals(8000, reel.from(0).length);
        float[] rest = reel.from(125);
        assertEquals(6000, rest.length);
        assertArrayEquals(new float[] { 3, 3, 4, 10 }, new float[] { at(rest, 0), at(rest, 399), at(rest, 400), at(rest, 5999) }, 0);
        reel.push(part(11), 400);
        assertEquals(525, reel.until());
        assertEquals(6400, reel.from(125).length);
        assertEquals(11, at(reel.from(125), 6399), 0);
        assertEquals(0, reel.from(525).length);
        assertEquals(0, reel.from(9000).length);
    }

    @Test
    public void keepsAWholeMinuteWhenNobodyAsks() {
        Reel reel = new Reel();
        for (int i = 0; i < 1200; i++) reel.push(part(i % 30), 800);
        assertEquals(60_000, reel.until());
        float[] all = reel.from(0);
        assertEquals(960_000, all.length);
        assertEquals(29, at(all, 1199 * 800), 0);
    }

    @Test
    public void hasOneLevelForEvery40Ms() {
        float[] sound = new float[1600];
        Arrays.fill(sound, 640, 1600, 0.5f);
        assertArrayEquals(new double[] { 0, 0.5, 0.5 }, Reel.loudness(sound), 1e-6);
        assertEquals(0, Reel.loudness(new float[0]).length);
    }
}
