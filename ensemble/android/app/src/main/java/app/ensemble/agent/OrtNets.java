package app.ensemble.agent;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import java.nio.ByteBuffer;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.util.Map;

// Die drei Teile des Modells in der ONNX Runtime. Ohne „spinning“ schlafen die Fäden zwischen zwei Rechnungen, sonst warten sie mit voller Leistung und brauchen doppelt so viel Strom.
final class OrtNets implements Asr.Nets {

    private final OrtEnvironment env = OrtEnvironment.getEnvironment();
    private final OrtSession encoder;
    private final OrtSession decoder;
    private final OrtSession joiner;

    OrtNets(ByteBuffer encoder, ByteBuffer decoder, ByteBuffer joiner) throws OrtException {
        try (OrtSession.SessionOptions options = new OrtSession.SessionOptions()) {
            options.setIntraOpNumThreads(2);
            options.setInterOpNumThreads(1);
            options.setCPUArenaAllocator(false);
            options.addConfigEntry("session.intra_op.allow_spinning", "0");
            this.encoder = env.createSession(encoder, options);
            this.decoder = env.createSession(decoder, options);
            this.joiner = env.createSession(joiner, options);
        }
    }

    private OnnxTensor floats(float[] data, long... shape) throws OrtException {
        return OnnxTensor.createTensor(env, FloatBuffer.wrap(data), shape);
    }

    private OnnxTensor longs(long[] data, long... shape) throws OrtException {
        return OnnxTensor.createTensor(env, LongBuffer.wrap(data), shape);
    }

    private static OnnxTensor tensor(OrtSession.Result result, String name) {
        return (OnnxTensor) result.get(name).get();
    }

    private static float[] values(OnnxTensor tensor) {
        FloatBuffer buffer = tensor.getFloatBuffer();
        float[] out = new float[buffer.remaining()];
        buffer.get(out);
        return out;
    }

    @Override
    public Asr.Sound encode(float[] features, int length) throws OrtException {
        try (OnnxTensor x = floats(features, 1, length, Fbank.BINS); OnnxTensor lens = longs(new long[] { length }, 1); OrtSession.Result result = encoder.run(Map.of("x", x, "x_lens", lens))) {
            OnnxTensor out = tensor(result, "encoder_out");
            long[] shape = out.getInfo().getShape();
            return new Asr.Sound(values(out), (int) shape[1], (int) shape[2]);
        }
    }

    @Override
    public Asr.Said decode(int before, int last, float[] state) throws OrtException {
        try (OnnxTensor y = longs(new long[] { before, last }, 1, 2); OnnxTensor in = floats(state, 1, 2, state.length / 2); OrtSession.Result result = decoder.run(Map.of("y", y, "state", in))) {
            return new Asr.Said(values(tensor(result, "decoder_out")), values(tensor(result, "next_state")));
        }
    }

    @Override
    public float[] join(float[] sound, Asr.Said said) throws OrtException {
        try (OnnxTensor at = floats(sound, 1, sound.length); OnnxTensor so = floats(said.out, 1, said.out.length); OrtSession.Result result = joiner.run(Map.of("encoder_out", at, "decoder_out", so))) {
            return values(tensor(result, "logits"));
        }
    }

    @Override
    public void close() throws OrtException {
        encoder.close();
        decoder.close();
        joiner.close();
    }
}
