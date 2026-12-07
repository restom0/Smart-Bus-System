package vn.hcmut.smartbus.model;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Optional;

import org.junit.jupiter.api.Test;

/** Unit tests for per-tree P10–P90 spread evaluation in {@link OnnxTreeEnsemble} (BR-09, P0-1). */
class OnnxTreeEnsembleTest {

    @Test
    void computesExactPerInputP10P90HalfWidthForTwoTrees() {
        // Two single-split trees on feature 0 (<= 5.0):
        // Tree 0: x <= 5 -> 10.0, x > 5 -> 20.0 (stored as weight / 2 since aggregate=SUM)
        // Tree 1: x <= 5 -> 14.0, x > 5 -> 30.0
        byte[] onnx = buildTwoTreeOnnx();
        Optional<OnnxTreeEnsemble> parsed = OnnxTreeEnsemble.parse(onnx);
        assertThat(parsed).isPresent();
        OnnxTreeEnsemble ensemble = parsed.get();
        assertThat(ensemble.treeCount()).isEqualTo(2);

        double[] low = ensemble.treePredictions(new float[] {3.0f});
        assertThat(low[0]).isCloseTo(10.0, org.assertj.core.data.Offset.offset(1e-4));
        assertThat(low[1]).isCloseTo(14.0, org.assertj.core.data.Offset.offset(1e-4));
        // P10 of [10, 14] = 10.4, P90 = 13.6 -> half-width = 1.6
        assertThat(ensemble.p10p90HalfWidth(new float[] {3.0f}))
                .isCloseTo(1.6, org.assertj.core.data.Offset.offset(1e-4));

        // For x = 8.0 -> [20.0, 30.0]: P10 = 21.0, P90 = 29.0 -> half-width = 4.0 (differs per input!)
        assertThat(ensemble.p10p90HalfWidth(new float[] {8.0f}))
                .isCloseTo(4.0, org.assertj.core.data.Offset.offset(1e-4));
    }

    private static byte[] buildTwoTreeOnnx() {
        ByteArrayOutputStream node = new ByteArrayOutputStream();
        writeString(node, 4, "TreeEnsembleRegressor");
        writeIntsAttr(node, "nodes_treeids", new long[] {0, 0, 0, 1, 1, 1});
        writeIntsAttr(node, "nodes_nodeids", new long[] {0, 1, 2, 0, 1, 2});
        writeIntsAttr(node, "nodes_featureids", new long[] {0, 0, 0, 0, 0, 0});
        writeFloatsAttr(node, "nodes_values", new float[] {5.0f, 0.0f, 0.0f, 5.0f, 0.0f, 0.0f});
        writeStringsAttr(node, "nodes_modes", new String[] {"BRANCH_LEQ", "LEAF", "LEAF", "BRANCH_LEQ", "LEAF", "LEAF"});
        writeIntsAttr(node, "nodes_truenodeids", new long[] {1, 0, 0, 1, 0, 0});
        writeIntsAttr(node, "nodes_falsenodeids", new long[] {2, 0, 0, 2, 0, 0});
        writeIntsAttr(node, "target_treeids", new long[] {0, 0, 1, 1});
        writeIntsAttr(node, "target_nodeids", new long[] {1, 2, 1, 2});
        writeFloatsAttr(node, "target_weights", new float[] {5.0f, 10.0f, 7.0f, 15.0f});

        ByteArrayOutputStream graph = new ByteArrayOutputStream();
        writeBytes(graph, 1, node.toByteArray());
        ByteArrayOutputStream model = new ByteArrayOutputStream();
        writeBytes(model, 7, graph.toByteArray());
        return model.toByteArray();
    }

    private static void writeIntsAttr(ByteArrayOutputStream out, String name, long[] values) {
        ByteArrayOutputStream attr = new ByteArrayOutputStream();
        writeString(attr, 1, name);
        for (long v : values) {
            writeVarint(attr, (8L << 3));
            writeVarint(attr, v);
        }
        writeBytes(out, 5, attr.toByteArray());
    }

    private static void writeFloatsAttr(ByteArrayOutputStream out, String name, float[] values) {
        ByteArrayOutputStream attr = new ByteArrayOutputStream();
        writeString(attr, 1, name);
        ByteBuffer buf = ByteBuffer.allocate(values.length * 4).order(ByteOrder.LITTLE_ENDIAN);
        for (float v : values) {
            buf.putFloat(v);
        }
        writeBytes(attr, 7, buf.array());
        writeBytes(out, 5, attr.toByteArray());
    }

    private static void writeStringsAttr(ByteArrayOutputStream out, String name, String[] values) {
        ByteArrayOutputStream attr = new ByteArrayOutputStream();
        writeString(attr, 1, name);
        for (String v : values) {
            writeString(attr, 9, v);
        }
        writeBytes(out, 5, attr.toByteArray());
    }

    private static void writeString(ByteArrayOutputStream out, int field, String value) {
        writeBytes(out, field, value.getBytes(StandardCharsets.UTF_8));
    }

    private static void writeBytes(ByteArrayOutputStream out, int field, byte[] payload) {
        writeVarint(out, ((long) field << 3) | 2);
        writeVarint(out, payload.length);
        out.write(payload, 0, payload.length);
    }

    private static void writeVarint(ByteArrayOutputStream out, long value) {
        long v = value;
        while ((v & ~0x7FL) != 0) {
            out.write((int) ((v & 0x7F) | 0x80));
            v >>>= 7;
        }
        out.write((int) v);
    }
}
