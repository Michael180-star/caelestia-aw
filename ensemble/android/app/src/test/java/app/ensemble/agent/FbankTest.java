package app.ensemble.agent;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.List;
import org.junit.Test;

public class FbankTest {

    // Dasselbe Signal und dieselben Vergleichszahlen wie in electron/voice/fbank.test.ts.
    private static float[] chirp(int n) {
        float[] out = new float[n];
        int x = 1;
        for (int i = 0; i < n; i++) {
            x = (x * 1103515245 + 12345) & 0x7fffffff;
            double t = i / 16000.0;
            out[i] = (float) (Math.floor(32768 * (0.3 * Math.sin(2 * Math.PI * (200 + 2000 * t) * t) + 0.05 * (x / 2147483647.0 - 0.5))) / 32768);
        }
        return out;
    }

    @Test
    public void matchesTheFeaturesTheModelWasTrainedWith() throws Exception {
        List<String> lines = Files.readAllLines(Paths.get("../../electron/voice/fbank.fixture.txt"));
        String[] head = lines.get(0).split(" ");
        float[] features = Fbank.of(chirp(Integer.parseInt(head[0])));
        assertEquals(Integer.parseInt(head[1]) * Fbank.BINS, features.length);
        assertTrue(lines.size() > 5);
        for (String line : lines.subList(1, lines.size())) {
            String[] row = line.split(" ");
            int frame = Integer.parseInt(row[0]);
            for (int b = 0; b < Fbank.BINS; b++) assertEquals("frame " + frame + " bin " + b, Float.parseFloat(row[b + 1]), features[frame * Fbank.BINS + b], 0.02);
        }
    }

    @Test
    public void staysFiniteForSilenceAndForHardlyAnySound() {
        assertEquals(-15.9424, Fbank.of(new float[800])[0], 0.001);
        assertEquals(0, Fbank.of(new float[79]).length);
        for (float value : Fbank.of(new float[100])) assertTrue(Float.isFinite(value));
    }
}
