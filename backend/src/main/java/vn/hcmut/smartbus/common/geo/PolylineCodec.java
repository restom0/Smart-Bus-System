package vn.hcmut.smartbus.common.geo;

import java.util.ArrayList;
import java.util.List;

/** Google encoded polyline format, precision 5 (the seed generator and the admin editor write this). */
public final class PolylineCodec {

    private static final double FACTOR = 1e5;

    private PolylineCodec() {
    }

    public static List<LatLng> decode(String encoded) {
        List<LatLng> points = new ArrayList<>();
        if (encoded == null || encoded.isEmpty()) {
            return points;
        }
        int index = 0;
        int lat = 0;
        int lng = 0;
        while (index < encoded.length()) {
            int[] result = next(encoded, index);
            lat += result[0];
            index = result[1];
            result = next(encoded, index);
            lng += result[0];
            index = result[1];
            points.add(new LatLng(lat / FACTOR, lng / FACTOR));
        }
        return points;
    }

    public static String encode(List<LatLng> points) {
        StringBuilder out = new StringBuilder();
        long prevLat = 0;
        long prevLng = 0;
        for (LatLng point : points) {
            long lat = Math.round(point.lat() * FACTOR);
            long lng = Math.round(point.lng() * FACTOR);
            write(out, lat - prevLat);
            write(out, lng - prevLng);
            prevLat = lat;
            prevLng = lng;
        }
        return out.toString();
    }

    private static int[] next(String encoded, int start) {
        int shift = 0;
        int result = 0;
        int index = start;
        int b;
        do {
            b = encoded.charAt(index++) - 63;
            result |= (b & 0x1f) << shift;
            shift += 5;
        } while (b >= 0x20 && index < encoded.length());
        int value = (result & 1) != 0 ? ~(result >> 1) : (result >> 1);
        return new int[] {value, index};
    }

    private static void write(StringBuilder out, long delta) {
        long value = delta < 0 ? ~(delta << 1) : (delta << 1);
        while (value >= 0x20) {
            out.append((char) ((0x20 | (value & 0x1f)) + 63));
            value >>= 5;
        }
        out.append((char) (value + 63));
    }
}
