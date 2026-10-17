package vn.hcmut.smartbus.prediction;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import org.junit.jupiter.api.Test;

import vn.hcmut.smartbus.prediction.ActiveModelProvider.Lease;
import vn.hcmut.smartbus.prediction.ActiveModelProvider.LoadedModel;

/**
 * Model replaced while requests still use it (13/10 review): the previous session must stay open until the last
 * request using it is done, and must be closed after that.
 */
class ModelLeaseTest {

    @Test
    void aReplacedModelStaysUsableUntilItsLastLeaseIsClosed() throws Exception {
        LoadedModel model = load();
        assertThat(model.acquire()).isTrue();
        Lease lease = new Lease(model);

        model.retire();
        assertThat(model.closed()).isFalse();
        assertThat(model.model().predict(sample(model))).hasSize(FeatureCatalog.STANDARD_SAMPLE.size());

        lease.close();
        lease.close();
        assertThat(model.closed()).isTrue();
        assertThat(model.acquire()).isFalse();
    }

    @Test
    void anUnusedModelIsClosedAsSoonAsItIsReplaced() throws Exception {
        LoadedModel model = load();
        model.retire();
        assertThat(model.closed()).isTrue();
        assertThat(model.acquire()).isFalse();
    }

    @Test
    void concurrentRequestsNeverPredictOnAClosedModel() throws Exception {
        LoadedModel model = load();
        int threads = 8;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch started = new CountDownLatch(threads);
        List<Future<Integer>> results = new ArrayList<>();
        try {
            for (int t = 0; t < threads; t++) {
                results.add(pool.submit(() -> {
                    int predictions = 0;
                    started.countDown();
                    for (int i = 0; i < 200; i++) {
                        if (!model.acquire()) {
                            break;
                        }
                        try (Lease lease = new Lease(model)) {
                            model.model().predict(sample(model));
                            predictions++;
                        }
                    }
                    return predictions;
                }));
            }
            assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
            model.retire();
            for (Future<Integer> result : results) {
                result.get(30, TimeUnit.SECONDS); // a prediction on a closed session would throw here
            }
        } finally {
            pool.shutdownNow();
        }
        assertThat(model.closed()).isTrue();
    }

    private static float[][] sample(LoadedModel model) {
        List<String> features = model.model().features();
        return FeatureCatalog.STANDARD_SAMPLE.stream()
                .map((Map<String, Double> values) -> FeatureCatalog.row(values, features))
                .toArray(float[][]::new);
    }

    private static LoadedModel load() throws Exception {
        return new LoadedModel(1, "rf-fixture", OnnxModel.load(onnx(), FeatureCatalog.FEATURES));
    }

    private static byte[] onnx() throws IOException {
        try (InputStream in = ModelLeaseTest.class.getResourceAsStream("/fixtures/rf.zip");
                ZipInputStream zip = new ZipInputStream(in)) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (entry.getName().equals("model.onnx")) {
                    return zip.readAllBytes();
                }
            }
        }
        throw new IllegalStateException("No model.onnx in rf.zip");
    }
}
