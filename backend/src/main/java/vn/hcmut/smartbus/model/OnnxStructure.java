package vn.hcmut.smartbus.model;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Operators of an ONNX graph and the number of trees in its tree ensembles, read straight from the protobuf
 * encoding. Enough to tell a random forest from a single tree, a linear model or an SVM, whatever the metadata
 * of the package claims (F1 of the 13/10 review).
 */
public record OnnxStructure(Map<String, Integer> operators, int trees, boolean hasBaseValues) {

    public OnnxStructure(Map<String, Integer> operators, int trees) {
        this(operators, trees, false);
    }

    private static final int MODEL_GRAPH = 7;
    private static final int GRAPH_NODE = 1;
    private static final int NODE_OP_TYPE = 4;
    private static final int NODE_ATTRIBUTE = 5;
    private static final int ATTRIBUTE_NAME = 1;
    private static final int ATTRIBUTE_INTS = 8;

    private static final int VARINT = 0;
    private static final int FIXED64 = 1;
    private static final int LENGTH_DELIMITED = 2;
    private static final int FIXED32 = 5;

    public boolean has(String operator) {
        return operators.containsKey(operator);
    }

    /** Tree ensembles of ai.onnx.ml up to opset 4 (TreeEnsembleRegressor) and from opset 5 (TreeEnsemble). */
    public boolean isTreeEnsemble() {
        return has("TreeEnsembleRegressor") || has("TreeEnsemble");
    }

    /** @throws IllegalArgumentException when the bytes are not a readable ONNX model */
    public static OnnxStructure parse(byte[] onnx) {
        Map<String, Integer> operators = new TreeMap<>();
        int trees = 0;
        boolean hasBaseValues = false;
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
                String operator = null;
                Set<Long> treeIds = new HashSet<>();
                int treeRoots = 0;
                while (node.next()) {
                    if (node.number == NODE_OP_TYPE && node.wire == LENGTH_DELIMITED) {
                        operator = node.string();
                    } else if (node.number == NODE_ATTRIBUTE && node.wire == LENGTH_DELIMITED) {
                        Attribute attribute = Attribute.read(node.nested());
                        if ("nodes_treeids".equals(attribute.name)) {
                            treeIds.addAll(attribute.ints);
                        } else if ("tree_roots".equals(attribute.name)) {
                            treeRoots = attribute.ints.size();
                        } else if ("base_values".equals(attribute.name)) {
                            hasBaseValues = true;
                        }
                    }
                }
                if (operator != null) {
                    operators.merge(operator, 1, Integer::sum);
                }
                trees += Math.max(treeIds.size(), treeRoots);
            }
        }
        if (operators.isEmpty()) {
            throw new IllegalArgumentException("Không tìm thấy phép tính nào trong đồ thị ONNX");
        }
        return new OnnxStructure(Map.copyOf(operators), trees, hasBaseValues);
    }

    private record Attribute(String name, List<Long> ints) {

        static Attribute read(Reader reader) {
            String name = null;
            List<Long> ints = new ArrayList<>();
            while (reader.next()) {
                if (reader.number == ATTRIBUTE_NAME && reader.wire == LENGTH_DELIMITED) {
                    name = reader.string();
                } else if (reader.number == ATTRIBUTE_INTS && reader.wire == VARINT) {
                    ints.add(reader.value);
                } else if (reader.number == ATTRIBUTE_INTS && reader.wire == LENGTH_DELIMITED) {
                    Reader packed = reader.nested();
                    while (packed.position < packed.end) {
                        ints.add(packed.varint());
                    }
                }
            }
            return new Attribute(name, ints);
        }
    }

    /** Walks the fields of one protobuf message between {@code start} and {@code end}. */
    private static final class Reader {

        private final byte[] bytes;
        private final int end;
        private int position;
        int number;
        int wire;
        long value;
        private int contentStart;
        private int contentEnd;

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
                        throw new IllegalArgumentException("Độ dài trường protobuf vượt quá dữ liệu");
                    }
                    contentStart = position;
                    contentEnd = position + (int) length;
                    position = contentEnd;
                }
                case FIXED32 -> skip(4);
                default -> throw new IllegalArgumentException("Kiểu trường protobuf không hỗ trợ: " + wire);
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
                    throw new IllegalArgumentException("Số varint bị cắt cụt");
                }
                byte b = bytes[position++];
                result |= (long) (b & 0x7f) << shift;
                if ((b & 0x80) == 0) {
                    return result;
                }
            }
            throw new IllegalArgumentException("Số varint quá dài");
        }

        private void skip(int count) {
            if (count > end - position) {
                throw new IllegalArgumentException("Trường protobuf bị cắt cụt");
            }
            position += count;
        }
    }
}
