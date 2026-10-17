package vn.hcmut.smartbus.prediction;

import java.util.List;
import java.util.Map;

import ai.onnxruntime.NodeInfo;
import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OnnxValue;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import ai.onnxruntime.TensorInfo;

/**
 * A regression model exported by the training pipeline (skl2onnx): one float input of shape [N, features] and
 * one output of shape [N, 1] or [N] in minutes.
 */
public final class OnnxModel implements AutoCloseable {

    private final OrtEnvironment environment;
    private final OrtSession session;
    private final String inputName;
    private final List<String> features;

    private OnnxModel(OrtEnvironment environment, OrtSession session, String inputName, List<String> features) {
        this.environment = environment;
        this.session = session;
        this.inputName = inputName;
        this.features = List.copyOf(features);
    }

    public static OnnxModel load(byte[] onnx, List<String> features) throws OrtException {
        OrtEnvironment environment = OrtEnvironment.getEnvironment();
        OrtSession session;
        try (OrtSession.SessionOptions options = new OrtSession.SessionOptions()) {
            options.setIntraOpNumThreads(1);
            session = environment.createSession(onnx, options);
        }
        if (session.getInputNames().size() != 1) {
            session.close();
            throw new IllegalArgumentException("Mô hình phải có đúng một đầu vào");
        }
        String inputName = session.getInputNames().iterator().next();
        NodeInfo input = session.getInputInfo().get(inputName);
        if (input.getInfo() instanceof TensorInfo tensor) {
            long[] shape = tensor.getShape();
            if (shape.length != 2 || (shape[1] > 0 && shape[1] != features.size())) {
                session.close();
                throw new IllegalArgumentException("Đầu vào của mô hình không khớp " + features.size() + " đặc trưng");
            }
        }
        return new OnnxModel(environment, session, inputName, features);
    }

    public List<String> features() {
        return features;
    }

    public float[] predict(float[][] rows) throws OrtException {
        if (rows.length == 0) {
            return new float[0];
        }
        try (OnnxTensor tensor = OnnxTensor.createTensor(environment, rows);
                OrtSession.Result result = session.run(Map.of(inputName, tensor))) {
            OnnxValue output = result.get(0);
            Object value = output.getValue();
            if (value instanceof float[][] matrix) {
                float[] out = new float[matrix.length];
                for (int i = 0; i < matrix.length; i++) {
                    out[i] = matrix[i].length == 0 ? Float.NaN : matrix[i][0];
                }
                return out;
            }
            if (value instanceof float[] vector) {
                return vector;
            }
            if (value instanceof double[][] matrix) {
                float[] out = new float[matrix.length];
                for (int i = 0; i < matrix.length; i++) {
                    out[i] = matrix[i].length == 0 ? Float.NaN : (float) matrix[i][0];
                }
                return out;
            }
            if (value instanceof double[] vector) {
                float[] out = new float[vector.length];
                for (int i = 0; i < vector.length; i++) {
                    out[i] = (float) vector[i];
                }
                return out;
            }
            throw new IllegalStateException("Đầu ra của mô hình không phải số thực");
        }
    }

    @Override
    public void close() {
        try {
            session.close();
        } catch (OrtException ignored) {
            // nothing to release beyond the native session
        }
    }
}
