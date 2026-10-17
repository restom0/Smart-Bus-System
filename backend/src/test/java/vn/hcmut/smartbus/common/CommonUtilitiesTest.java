package vn.hcmut.smartbus.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.util.List;

import org.junit.jupiter.api.Test;

import vn.hcmut.smartbus.common.geo.GeoMath;
import vn.hcmut.smartbus.common.geo.LatLng;
import vn.hcmut.smartbus.common.geo.PolylineCodec;
import vn.hcmut.smartbus.common.geo.Shape;
import vn.hcmut.smartbus.evaluation.RegressionMetrics;

class CommonUtilitiesTest {

    @Test
    void searchKeyDropsCaseAndVietnameseDiacritics() {
        assertThat(TextNormalizer.searchKey("Bến Thành")).isEqualTo("ben thanh");
        assertThat(TextNormalizer.searchKey("  ĐẠI   học  ")).isEqualTo("dai hoc");
        assertThat(TextNormalizer.searchKey("CHỢ LỚN")).isEqualTo(TextNormalizer.searchKey("cho lon"));
    }

    @Test
    void polylineRoundTripsAndMatchesTheReferenceEncoding() {
        List<LatLng> points = List.of(new LatLng(38.5, -120.2), new LatLng(40.7, -120.95), new LatLng(43.252, -126.453));
        assertThat(PolylineCodec.encode(points)).isEqualTo("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
        assertThat(PolylineCodec.decode("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).isEqualTo(points);
    }

    @Test
    void projectionGivesDistanceAlongTheShape() {
        Shape shape = new Shape(List.of(new LatLng(10.75, 106.65), new LatLng(10.75, 106.66), new LatLng(10.76, 106.66)));
        double firstLeg = GeoMath.haversineM(10.75, 106.65, 10.75, 106.66);
        Shape.Projection middle = shape.project(10.7501, 106.655);
        assertThat(middle.distanceAlongM()).isCloseTo(firstLeg / 2, within(2.0));
        assertThat(middle.offsetM()).isLessThan(15);
        assertThat(shape.pointAt(firstLeg).lng()).isCloseTo(106.66, within(1e-6));
    }

    @Test
    void regressionMetrics() {
        RegressionMetrics metrics = RegressionMetrics.of(new double[] {1, 2, 3, 4}, new double[] {1, 2, 3, 6});
        assertThat(metrics.mae()).isEqualTo(0.5);
        assertThat(metrics.rmse()).isEqualTo(1.0);
        assertThat(metrics.r2()).isCloseTo(0.2, within(1e-9));
    }
}
