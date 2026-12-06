package vn.hcmut.smartbus.model;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Lightweight in-memory evaluator for an ONNX {@code TreeEnsembleRegressor} (ai.onnx.ml opset 1..4, as exported by
 * {@code skl2onnx} for {@code RandomForestRegressor}). Computes exact per-tree leaf predictions {@code T_b(x)} in a
 * few microseconds so {@code BR-09} can derive true per-input P10–P90 uncertainty spreads without re-exporting ONNX
 * packages.
 */
public final class OnnxTreeEnsemble {

    private static final int MODEL_GRAPH = 7;
    private static final int GRAPH_NODE = 1;
    private static final int NODE_OP_TYPE = 4;
    private static final int NODE_ATTRIBUTE = 5;
    private static final int ATTRIBUTE_NAME = 1;
    private static final int ATTRIBUTE_S = 4;
    private static final int ATTRIBUTE_FLOATS = 7;
    private static final int ATTRIBUTE_INTS = 8;
    private static final int ATTRIBUTE_STRINGS = 9;

    private static final int VARINT = 0;
    private static final int FIXED64 = 1;
    private static final int LENGTH_DELIMITED = 2;
    private static final int FIXED32 = 5;

    private static final byte MODE_LEAF = 0;
    private static final byte MODE_LEQ = 1;
    private static final byte MODE_LT = 2;
    private static final byte MODE_GTE = 3;
    private static final byte MODE_GT = 4;
    private static final byte MODE_EQ = 5;
    private static final byte MODE_NEQ = 6;

    private final Tree[] trees;
    private final double weightScale;

    private OnnxTreeEnsemble(Tree[] trees, double weightScale) {
        this.trees = trees;
        this.weightScale = weightScale;
    }

    public int treeCount() {
        return trees.length;
    }

    /**
     * Parses the first {@code TreeEnsembleRegressor} node with at least 2 trees. Returns empty for non-forest models
     * or unsupported ONNX opsets so callers can fall back gracefully.
     */
    public static Optional<OnnxTreeEnsemble> parse(byte[] onnx) {
        if (onnx == null || onnx.length == 0) {
            return Optional.empty();
        }
        try {
            Reader model = new Reader(onnx, 0, onnx.length);
            while (model.next()) {
                if (model.number != MODEL_GRAPH || model.wire != LENGTH_DELIMITED) {
                    continue;
                }
                Reader graph = model.nested();
                while (graph.next()) {
                    if (graph.number != GRAPH_NODE || graph.wire != LENGTH_DELIMITED) {
                        continue;
                    }
                    Reader node = graph.nested();
                    String opType = null;
                    String aggregate = null;
                    List<Long> nodesTreeIds = null;
                    List<Long> nodesNodeIds = null;
                    List<Long> nodesFeatureIds = null;
                    List<Float> nodesValues = null;
                    List<String> nodesModes = null;
                    List<Long> nodesTrueIds = null;
                    List<Long> nodesFalseIds = null;
                    List<Long> targetTreeIds = null;
                    List<Long> targetNodeIds = null;
                    List<Float> targetWeights = null;

                    while (node.next()) {
                        if (node.number == NODE_OP_TYPE && node.wire == LENGTH_DELIMITED) {
                            opType = node.string();
                        } else if (node.number == NODE_ATTRIBUTE && node.wire == LENGTH_DELIMITED) {
                            Attr attr = Attr.read(node.nested());
                            if (attr.name == null) {
                                continue;
                            }
                            switch (attr.name) {
                                case "aggregate_function" -> aggregate = attr.stringValue;
                                case "nodes_treeids" -> nodesTreeIds = attr.ints;
                                case "nodes_nodeids" -> nodesNodeIds = attr.ints;
                                case "nodes_featureids" -> nodesFeatureIds = attr.ints;
                                case "nodes_values" -> nodesValues = attr.floats;
                                case "nodes_modes" -> nodesModes = attr.strings;
                                case "nodes_truenodeids" -> nodesTrueIds = attr.ints;
                                case "nodes_falsenodeids" -> nodesFalseIds = attr.ints;
                                case "target_treeids" -> targetTreeIds = attr.ints;
                                case "target_nodeids" -> targetNodeIds = attr.ints;
                                case "target_weights" -> targetWeights = attr.floats;
                                default -> {
                                }
                            }
                        }
                    }

                    if (!"TreeEnsembleRegressor".equals(opType)) {
                        continue;
                    }
                    if (nodesTreeIds == null || nodesNodeIds == null || nodesFeatureIds == null
                            || nodesValues == null || nodesModes == null || nodesTrueIds == null
                            || nodesFalseIds == null || targetTreeIds == null || targetNodeIds == null
                            || targetWeights == null) {
                        return Optional.empty();
                    }
                    return build(nodesTreeIds, nodesNodeIds, nodesFeatureIds, nodesValues, nodesModes,
                            nodesTrueIds, nodesFalseIds, targetTreeIds, targetNodeIds, targetWeights, aggregate);
                }
            }
        } catch (RuntimeException ignored) {
            return Optional.empty();
        }
        return Optional.empty();
    }

    private static Optional<OnnxTreeEnsemble> build(
            List<Long> nodesTreeIds, List<Long> nodesNodeIds, List<Long> nodesFeatureIds,
            List<Float> nodesValues, List<String> nodesModes, List<Long> nodesTrueIds,
            List<Long> nodesFalseIds, List<Long> targetTreeIds, List<Long> targetNodeIds,
            List<Float> targetWeights, String aggregate) {
        int n = nodesTreeIds.size();
        if (n == 0 || nodesNodeIds.size() != n || nodesFeatureIds.size() != n || nodesValues.size() != n
                || nodesModes.size() != n || nodesTrueIds.size() != n || nodesFalseIds.size() != n) {
            return Optional.empty();
        }
        Map<Long, List<Integer>> byTree = new HashMap<>();
        for (int i = 0; i < n; i++) {
            byTree.computeIfAbsent(nodesTreeIds.get(i), k -> new ArrayList<>()).add(i);
        }
        if (byTree.size() < 2) {
            return Optional.empty();
        }
        Map<Long, Map<Long, Float>> leafWeights = new HashMap<>();
        int m = Math.min(targetTreeIds.size(), Math.min(targetNodeIds.size(), targetWeights.size()));
        for (int i = 0; i < m; i++) {
            leafWeights.computeIfAbsent(targetTreeIds.get(i), k -> new HashMap<>())
                    .merge(targetNodeIds.get(i), targetWeights.get(i), Float::sum);
        }

        List<Long> sortedTreeIds = byTree.keySet().stream().sorted().toList();
        Tree[] trees = new Tree[sortedTreeIds.size()];
        for (int t = 0; t < sortedTreeIds.size(); t++) {
            long treeId = sortedTreeIds.get(t);
            List<Integer> indices = byTree.get(treeId);
            int size = indices.size();
            Map<Long, Integer> nodeToSlot = new HashMap<>(size * 2);
            for (int s = 0; s < size; s++) {
                nodeToSlot.put(nodesNodeIds.get(indices.get(s)), s);
            }
            int rootSlot = nodeToSlot.getOrDefault(0L, 0);
            int[] featureIds = new int[size];
            float[] thresholds = new float[size];
            byte[] modes = new byte[size];
            int[] trueSlot = new int[size];
            int[] falseSlot = new int[size];
            float[] weights = new float[size];
            Map<Long, Float> treeWeights = leafWeights.getOrDefault(treeId, Map.of());
            for (int s = 0; s < size; s++) {
                int idx = indices.get(s);
                long nodeId = nodesNodeIds.get(idx);
                featureIds[s] = nodesFeatureIds.get(idx).intValue();
                thresholds[s] = nodesValues.get(idx);
                modes[s] = parseMode(nodesModes.get(idx));
                trueSlot[s] = nodeToSlot.getOrDefault(nodesTrueIds.get(idx), -1);
                falseSlot[s] = nodeToSlot.getOrDefault(nodesFalseIds.get(idx), -1);
                weights[s] = treeWeights.getOrDefault(nodeId, 0.0f);
            }
            trees[t] = new Tree(rootSlot, featureIds, thresholds, modes, trueSlot, falseSlot, weights);
        }
        // skl2onnx RandomForestRegressor stores target_weights = leaf / n_trees with aggregate_function = SUM (default).
        boolean isAverage = aggregate != null && "AVERAGE".equalsIgnoreCase(aggregate.trim());
        double weightScale = isAverage ? 1.0 : trees.length;
        return Optional.of(new OnnxTreeEnsemble(trees, weightScale));
    }

    private static byte parseMode(String mode) {
        if (mode == null) {
            return MODE_LEAF;
        }
        return switch (mode.toUpperCase(Locale.ROOT)) {
            case "LEAF" -> MODE_LEAF;
            case "BRANCH_LEQ" -> MODE_LEQ;
            case "BRANCH_LT" -> MODE_LT;
            case "BRANCH_GTE" -> MODE_GTE;
            case "BRANCH_GT" -> MODE_GT;
            case "BRANCH_EQ" -> MODE_EQ;
            case "BRANCH_NEQ" -> MODE_NEQ;
            default -> MODE_LEAF;
        };
    }

    /** Evaluates all trees in the ensemble for a single feature vector {@code row}. */
    public double[] treePredictions(float[] row) {
        double[] out = new double[trees.length];
        for (int i = 0; i < trees.length; i++) {
            out[i] = trees[i].predict(row) * weightScale;
        }
        return out;
    }

    /**
     * Exact per-input half-width {@code (P90 - P10) / 2} across all tree predictions {@code {T_b(x)}} (BR-09).
     */
    public double p10p90HalfWidth(float[] row) {
        double[] preds = treePredictions(row);
        Arrays.sort(preds);
        double p10 = percentile(preds, 0.10);
        double p90 = percentile(preds, 0.90);
        return Math.max(0.0, (p90 - p10) * 0.5);
    }

    /** Linear-interpolated quantile matching NumPy's default {@code np.percentile(a, q)}. */
    static double percentile(double[] sorted, double q) {
        if (sorted.length == 0) {
            return Double.NaN;
        }
        if (sorted.length == 1) {
            return sorted[0];
        }
        double pos = q * (sorted.length - 1);
        int lo = (int) Math.floor(pos);
        int hi = Math.min(sorted.length - 1, lo + 1);
        double frac = pos - lo;
        return sorted[lo] + frac * (sorted[hi] - sorted[lo]);
    }

    private record Tree(int root, int[] featureIds, float[] thresholds, byte[] modes, int[] trueSlot,
            int[] falseSlot, float[] weights) {

        float predict(float[] row) {
            int slot = root;
            int guard = 0;
            while (slot >= 0 && slot < modes.length && guard++ < modes.length) {
                byte mode = modes[slot];
                if (mode == MODE_LEAF) {
                    return weights[slot];
                }
                int fIdx = featureIds[slot];
                if (fIdx < 0 || fIdx >= row.length) {
                    return weights[slot];
                }
                float val = row[fIdx];
                float thr = thresholds[slot];
                boolean branch = switch (mode) {
                    case MODE_LEQ -> val <= thr;
                    case MODE_LT -> val < thr;
                    case MODE_GTE -> val >= thr;
                    case MODE_GT -> val > thr;
                    case MODE_EQ -> val == thr;
                    case MODE_NEQ -> val != thr;
                    default -> false;
                };
                int next = branch ? trueSlot[slot] : falseSlot[slot];
                if (next < 0) {
                    return weights[slot];
                }
                slot = next;
            }
            return 0.0f;
        }
    }

    private record Attr(String name, String stringValue, List<Long> ints, List<Float> floats, List<String> strings) {

        static Attr read(Reader reader) {
            String name = null;
            String stringValue = null;
            List<Long> ints = new ArrayList<>();
            List<Float> floats = new ArrayList<>();
            List<String> strings = new ArrayList<>();
            while (reader.next()) {
                if (reader.number == ATTRIBUTE_NAME && reader.wire == LENGTH_DELIMITED) {
                    name = reader.string();
                } else if (reader.number == ATTRIBUTE_S && reader.wire == LENGTH_DELIMITED) {
                    stringValue = reader.string();
                } else if (reader.number == ATTRIBUTE_INTS && reader.wire == VARINT) {
                    ints.add(reader.value);
                } else if (reader.number == ATTRIBUTE_INTS && reader.wire == LENGTH_DELIMITED) {
                    Reader packed = reader.nested();
                    while (packed.position < packed.end) {
                        ints.add(packed.varint());
                    }
                } else if (reader.number == ATTRIBUTE_FLOATS && reader.wire == FIXED32) {
                    floats.add(Float.intBitsToFloat(reader.fixed32));
                } else if (reader.number == ATTRIBUTE_FLOATS && reader.wire == LENGTH_DELIMITED) {
                    ByteBuffer buf = ByteBuffer.wrap(reader.bytes, reader.contentStart,
                            reader.contentEnd - reader.contentStart).order(ByteOrder.LITTLE_ENDIAN);
                    while (buf.remaining() >= 4) {
                        floats.add(buf.getFloat());
                    }
                } else if (reader.number == ATTRIBUTE_STRINGS && reader.wire == LENGTH_DELIMITED) {
                    strings.add(reader.string());
                }
            }
            return new Attr(name, stringValue, ints, floats, strings);
        }
    }

    private static final class Reader {
        final byte[] bytes;
        final int end;
        int position;
        int number;
        int wire;
        long value;
        int fixed32;
        int contentStart;
        int contentEnd;

        Reader(byte[] bytes, int start, int end) {
            this.bytes = bytes;
            this.position = start;
            this.end = end;
        }

        boolean next() {
            if (position >= end) {
                return false;
            }
            long key = varint();
            number = (int) (key >>> 3);
            wire = (int) (key & 7);
            switch (wire) {
                case VARINT -> value = varint();
                case FIXED64 -> skip(8);
                case LENGTH_DELIMITED -> {
                    long length = varint();
                    if (length < 0 || length > end - position) {
                        throw new IllegalArgumentException("Protobuf length overflow");
                    }
                    contentStart = position;
                    contentEnd = position + (int) length;
                    position = contentEnd;
                }
                case FIXED32 -> {
                    if (4 > end - position) {
                        throw new IllegalArgumentException("Protobuf fixed32 truncated");
                    }
                    fixed32 = (bytes[position] & 0xff)
                            | ((bytes[position + 1] & 0xff) << 8)
                            | ((bytes[position + 2] & 0xff) << 16)
                            | ((bytes[position + 3] & 0xff) << 24);
                    position += 4;
                }
                default -> throw new IllegalArgumentException("Unsupported wire type: " + wire);
            }
            return true;
        }

        Reader nested() {
            return new Reader(bytes, contentStart, contentEnd);
        }

        String string() {
            return new String(bytes, contentStart, contentEnd - contentStart, StandardCharsets.UTF_8);
        }

        long varint() {
            long result = 0;
            for (int shift = 0; shift < 64; shift += 7) {
                if (position >= end) {
                    throw new IllegalArgumentException("Truncated varint");
                }
                byte b = bytes[position++];
                result |= (long) (b & 0x7f) << shift;
                if ((b & 0x80) == 0) {
                    return result;
                }
            }
            throw new IllegalArgumentException("Varint too long");
        }

        private void skip(int count) {
            if (count > end - position) {
                throw new IllegalArgumentException("Truncated field");
            }
            position += count;
        }
    }
}
